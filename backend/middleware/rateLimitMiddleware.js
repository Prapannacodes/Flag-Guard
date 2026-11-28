import { AppError } from '../utils/errors.js';

const MAX_BUCKETS = 5000;

export function createRateLimiter({
  windowMs = 60_000,
  maxRequests = 60,
  message = 'Too many requests. Please try again later.'
} = {}) {
  const buckets = new Map();

  function pruneExpired(now) {
    if (buckets.size <= MAX_BUCKETS) return;
    for (const [key, entry] of buckets.entries()) {
      if (now > entry.resetAt) {
        buckets.delete(key);
      }
    }
    if (buckets.size > MAX_BUCKETS) {
      buckets.clear();
    }
  }

  return function rateLimiter(req, _res, next) {
    const now = Date.now();
    pruneExpired(now);

    const key = `${req.ip || 'unknown'}:${req.baseUrl || req.path}`;
    const current = buckets.get(key);

    if (!current || now > current.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (current.count >= maxRequests) {
      return next(new AppError(429, 'RATE_LIMIT_EXCEEDED', message));
    }

    current.count += 1;
    return next();
  };
}
