const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let inMemoryCsrfToken = null;
let unauthorizedHandler = null;

export function setInMemoryCsrfToken(token) {
  inMemoryCsrfToken = token || null;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

function readCookie(name) {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const pairs = document.cookie.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;
    const key = pair.slice(0, eqIndex).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(eqIndex + 1).trim());
    }
  }
  return null;
}

export class ApiClientError extends Error {
  constructor(message, { status = 0, code = 'NETWORK_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = {
    Accept: 'application/json',
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };

  if (STATE_CHANGING_METHODS.has(method)) {
    const csrfToken = readCookie('fg_csrf') || inMemoryCsrfToken;
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ApiClientError('Request was cancelled or timed out.', {
        status: 0,
        code: 'REQUEST_ABORTED'
      });
    }
    throw new ApiClientError('Unable to reach FlagGuard backend server.', {
      status: 0,
      code: 'NETWORK_ERROR'
    });
  }

  const rawText = await response.text();
  let parsed = null;
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new ApiClientError(`Server returned invalid JSON (HTTP ${response.status}).`, {
        status: response.status,
        code: 'INVALID_RESPONSE'
      });
    }
  }

  if (!response.ok || (parsed && parsed.success === false)) {
    const errObj = parsed?.error || {};
    const apiErr = new ApiClientError(
      errObj.message || `Request failed with status ${response.status}.`,
      {
        status: response.status,
        code: errObj.code || 'API_ERROR',
        details: errObj.details || null
      }
    );

    if (
      response.status === 401 &&
      typeof unauthorizedHandler === 'function' &&
      !path.startsWith('/api/auth/login') &&
      !path.startsWith('/api/auth/me')
    ) {
      unauthorizedHandler(apiErr);
    }

    throw apiErr;
  }

  return parsed;
}
