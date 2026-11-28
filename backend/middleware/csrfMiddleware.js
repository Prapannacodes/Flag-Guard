import crypto from 'node:crypto';
import { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, parseCookies } from '../utils/cookies.js';
import { AuthorizationError } from '../utils/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function generateCsrfToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function verifyCsrf(req, _res, next) {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  // Login authenticates via submitted credentials rather than an existing session cookie
  if (req.originalUrl === '/api/auth/login' || req.path === '/auth/login') {
    return next();
  }

  const cookies = req.cookies || parseCookies(req.headers.cookie);
  const hasSessionCookie = Boolean(cookies[SESSION_COOKIE_NAME]);

  // Enforce CSRF verification on all state-changing cookie-authenticated requests
  if (!hasSessionCookie) {
    return next();
  }

  const cookieToken = cookies[CSRF_COOKIE_NAME];
  const headerToken = req.get('x-csrf-token');

  if (!cookieToken || !headerToken || typeof headerToken !== 'string') {
    return next(new AuthorizationError('Missing CSRF token.', 'CSRF_TOKEN_INVALID'));
  }

  const cookieBuffer = Buffer.from(cookieToken, 'utf8');
  const headerBuffer = Buffer.from(headerToken.trim(), 'utf8');

  if (
    cookieBuffer.length !== headerBuffer.length ||
    !crypto.timingSafeEqual(cookieBuffer, headerBuffer)
  ) {
    return next(new AuthorizationError('Invalid CSRF token.', 'CSRF_TOKEN_INVALID'));
  }

  return next();
}
