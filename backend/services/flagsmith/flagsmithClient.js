import { config } from '../../config/env.js';
import { FlagsmithApiError } from '../../utils/errors.js';
import { redactSecrets } from '../../utils/validators.js';

const MAX_PAGINATION_PAGES = 100;
const RETRYABLE_RATE_LIMIT_RETRIES = 1;

function extractErrorDetail(parsedBody) {
  if (!parsedBody) return null;
  if (Array.isArray(parsedBody)) {
    const strings = parsedBody.filter((item) => typeof item === 'string');
    return strings.length > 0 ? strings.join(' ') : null;
  }
  if (typeof parsedBody !== 'object') return null;
  if (typeof parsedBody.detail === 'string') return parsedBody.detail;
  if (typeof parsedBody.message === 'string') return parsedBody.message;
  return null;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createFlagsmithClient(appConfig = config, fetchImpl = fetch) {
  function assertConfigured() {
    if (!appConfig.flagsmithUrlValid || !appConfig.flagsmithBaseUrl) {
      throw new FlagsmithApiError(
        503,
        'FLAGSMITH_INVALID_URL',
        appConfig.flagsmithUrlError || 'Flagsmith API URL is invalid or not configured.'
      );
    }

    if (!appConfig.hasFlagsmithKey || !appConfig.flagsmithApiKey) {
      throw new FlagsmithApiError(
        503,
        'FLAGSMITH_NOT_CONFIGURED',
        'Flagsmith Management API credentials are not configured on the server.'
      );
    }
  }

  function resolveSafeTargetUrl(pathOrRelativeUrl) {
    const baseUrl = new URL(appConfig.flagsmithBaseUrl);
    const normalizedPath = pathOrRelativeUrl.startsWith('/')
      ? pathOrRelativeUrl
      : `/${pathOrRelativeUrl}`;

    const targetUrl = new URL(`${appConfig.flagsmithBaseUrl}${normalizedPath}`);
    if (targetUrl.origin !== baseUrl.origin) {
      throw new FlagsmithApiError(
        502,
        'FLAGSMITH_UNSAFE_REDIRECT',
        'Refused Flagsmith pagination link pointing outside configured origin.'
      );
    }

    return targetUrl.toString();
  }

  async function request(pathOrRelativeUrl, { method = 'GET', body = undefined } = {}, attempt = 0) {
    assertConfigured();

    const targetUrl = resolveSafeTargetUrl(pathOrRelativeUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), appConfig.flagsmithTimeoutMs);

    let response;
    try {
      response = await fetchImpl(targetUrl, {
        method,
        headers: {
          Authorization: `Api-Key ${appConfig.flagsmithApiKey}`,
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new FlagsmithApiError(
          504,
          'FLAGSMITH_TIMEOUT',
          `Flagsmith request timed out after ${appConfig.flagsmithTimeoutMs}ms.`
        );
      }

      throw new FlagsmithApiError(
        502,
        'FLAGSMITH_UNREACHABLE',
        'Unable to connect to the configured Flagsmith instance.'
      );
    } finally {
      clearTimeout(timer);
    }

    const rawText = await response.text();
    let parsedBody = null;

    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        throw new FlagsmithApiError(
          502,
          'FLAGSMITH_INVALID_RESPONSE',
          'Flagsmith returned an invalid non-JSON response.',
          response.status
        );
      }
    }

    if (response.status === 429 && attempt < RETRYABLE_RATE_LIMIT_RETRIES) {
      const retryAfterSec = Number.parseInt(response.headers?.get?.('retry-after') || '1', 10);
      const waitMs = Math.min(Math.max((Number.isNaN(retryAfterSec) ? 1 : retryAfterSec) * 1000, 250), 3000);
      await sleep(waitMs);
      return request(pathOrRelativeUrl, { method, body }, attempt + 1);
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new FlagsmithApiError(
          502,
          'FLAGSMITH_AUTH_FAILED',
          'Flagsmith rejected the server Management API credentials.',
          response.status
        );
      }

      if (response.status === 404) {
        throw new FlagsmithApiError(
          404,
          'FLAGSMITH_RESOURCE_NOT_FOUND',
          'Requested Flagsmith resource was not found.',
          404
        );
      }

      if (response.status === 429) {
        throw new FlagsmithApiError(
          429,
          'FLAGSMITH_RATE_LIMITED',
          'Flagsmith Management API rate limit exceeded. Please retry shortly.',
          429
        );
      }

      const detail = redactSecrets(extractErrorDetail(parsedBody) || '', [appConfig.flagsmithApiKey]);

      if (response.status >= 400 && response.status < 500) {
        throw new FlagsmithApiError(
          400,
          'FLAGSMITH_BAD_REQUEST',
          detail || `Flagsmith rejected the request with status ${response.status}.`,
          response.status
        );
      }

      throw new FlagsmithApiError(
        502,
        'FLAGSMITH_UPSTREAM_ERROR',
        `Flagsmith returned an upstream server error (HTTP ${response.status}).`,
        response.status
      );
    }

    return parsedBody;
  }

  async function fetchAllPages(initialPath) {
    const separator = initialPath.includes('?') ? '&' : '?';
    let currentPath = initialPath.includes('page_size=')
      ? initialPath
      : `${initialPath}${separator}page_size=100`;

    const allItems = [];

    for (let pageIndex = 0; pageIndex < MAX_PAGINATION_PAGES; pageIndex += 1) {
      const payload = await request(currentPath);

      if (Array.isArray(payload)) {
        allItems.push(...payload);
        break;
      }

      if (!payload || !Array.isArray(payload.results)) {
        throw new FlagsmithApiError(
          502,
          'FLAGSMITH_INVALID_RESPONSE',
          'Flagsmith paginated response did not contain a results array.'
        );
      }

      allItems.push(...payload.results);

      if (!payload.next) {
        break;
      }

      const nextUrl = new URL(payload.next, appConfig.flagsmithBaseUrl);
      const configuredBase = new URL(appConfig.flagsmithBaseUrl);
      if (nextUrl.origin !== configuredBase.origin) {
        throw new FlagsmithApiError(
          502,
          'FLAGSMITH_UNSAFE_REDIRECT',
          'Flagsmith pagination next URL pointed to an unexpected origin.'
        );
      }

      currentPath = `${nextUrl.pathname}${nextUrl.search}`;
    }

    return allItems;
  }

  async function checkConnectivity() {
    if (!appConfig.flagsmithUrlValid || !appConfig.flagsmithBaseUrl) {
      return {
        configured: false,
        reachable: false,
        status: 'invalid_url',
        message: appConfig.flagsmithUrlError || 'Flagsmith URL is invalid.'
      };
    }

    if (!appConfig.hasFlagsmithKey) {
      return {
        configured: false,
        reachable: false,
        status: 'not_configured',
        message: 'Flagsmith Management API key is not configured.'
      };
    }

    try {
      const data = await request('/api/v1/organisations/?page_size=1');
      const count = Array.isArray(data) ? data.length : data?.count ?? data?.results?.length ?? 0;
      return {
        configured: true,
        reachable: true,
        status: 'connected',
        organisationCount: count
      };
    } catch (err) {
      return {
        configured: true,
        reachable: false,
        status: err.code || 'unreachable',
        message: err.message
      };
    }
  }

  return {
    request,
    fetchAllPages,
    checkConnectivity
  };
}

export const flagsmithClient = createFlagsmithClient();
