export const SESSION_COOKIE_NAME = 'fg_session';
export const CSRF_COOKIE_NAME = 'fg_csrf';

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return cookies;
  }

  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const separatorIndex = pair.indexOf('=');
    if (separatorIndex === -1) continue;

    const key = pair.slice(0, separatorIndex).trim();
    const rawValue = pair.slice(separatorIndex + 1).trim();
    if (!key) continue;

    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }

  return cookies;
}

export function parseDurationToMs(expiresIn) {
  if (typeof expiresIn === 'number' && Number.isFinite(expiresIn)) {
    return expiresIn * 1000;
  }
  const match = String(expiresIn || '8h').trim().match(/^(\d+)([smhd])$/i);
  if (!match) {
    return 8 * 60 * 60 * 1000;
  }

  const amount = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000
  };
  return amount * multipliers[unit];
}

export function getSessionCookieOptions(appConfig) {
  return {
    httpOnly: true,
    sameSite: appConfig.cookieSameSite,
    secure: appConfig.cookieSecure,
    path: '/',
    maxAge: parseDurationToMs(appConfig.jwtExpiresIn)
  };
}

export function getCsrfCookieOptions(appConfig) {
  return {
    httpOnly: false,
    sameSite: appConfig.cookieSameSite,
    secure: appConfig.cookieSecure,
    path: '/',
    maxAge: parseDurationToMs(appConfig.jwtExpiresIn)
  };
}
