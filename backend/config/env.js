import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(backendDir, '..');

// Load backend/.env first if present, otherwise fall back to workspace root .env
const candidateEnvPaths = [
  path.join(backendDir, '.env'),
  path.join(rootDir, '.env')
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

const PLACEHOLDER_SECRETS = new Set([
  '',
  'replace_with_a_long_random_jwt_secret_minimum_32_chars',
  'replace_with_flagsmith_organisation_api_key'
]);

export function validateHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, normalizedUrl: null, reason: 'URL is not configured.' };
  }

  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalizedUrl: null,
        reason: 'Flagsmith URL must use http or https protocol.'
      };
    }
    const normalizedUrl = parsed.origin + parsed.pathname.replace(/\/+$/, '');
    return { valid: true, normalizedUrl, reason: null };
  } catch {
    return { valid: false, normalizedUrl: null, reason: 'Flagsmith URL format is invalid.' };
  }
}

export function buildConfig(envSource = process.env) {
  const nodeEnv = envSource.NODE_ENV || 'development';
  const port = Number.parseInt(envSource.PORT || '5000', 10);
  const timeoutMs = Number.parseInt(envSource.FLAGSMITH_TIMEOUT_MS || '8000', 10);

  const flagsmithUrlCheck = validateHttpUrl(envSource.FLAGSMITH_BASE_URL || '');
  const rawFlagsmithKey = (envSource.FLAGSMITH_API_KEY || '').trim();
  const hasFlagsmithKey = !PLACEHOLDER_SECRETS.has(rawFlagsmithKey);

  const rawJwtSecret = (envSource.JWT_SECRET || '').trim();
  const hasValidJwtSecret =
    !PLACEHOLDER_SECRETS.has(rawJwtSecret) && rawJwtSecret.length >= 16;

  const sameSite = ['lax', 'strict', 'none'].includes((envSource.COOKIE_SAME_SITE || '').toLowerCase())
    ? envSource.COOKIE_SAME_SITE.toLowerCase()
    : 'lax';

  const cookieSecure =
    envSource.COOKIE_SECURE !== undefined
      ? envSource.COOKIE_SECURE === 'true'
      : nodeEnv === 'production';

  return {
    nodeEnv,
    port: Number.isNaN(port) ? 5000 : port,
    frontendOrigin: (envSource.FRONTEND_ORIGIN || 'http://localhost:5173').trim(),
    mongodbUri: (envSource.MONGODB_URI || 'mongodb://127.0.0.1:27017/flagguard').trim(),
    jwtSecret: rawJwtSecret,
    hasValidJwtSecret,
    jwtExpiresIn: (envSource.JWT_EXPIRES_IN || '8h').trim(),
    cookieSameSite: sameSite,
    cookieSecure,
    flagsmithBaseUrl: flagsmithUrlCheck.normalizedUrl,
    flagsmithUrlValid: flagsmithUrlCheck.valid,
    flagsmithUrlError: flagsmithUrlCheck.reason,
    flagsmithApiKey: rawFlagsmithKey,
    hasFlagsmithKey,
    flagsmithTimeoutMs: Number.isNaN(timeoutMs) || timeoutMs < 50 ? 8000 : timeoutMs
  };
}

export const config = buildConfig(process.env);
