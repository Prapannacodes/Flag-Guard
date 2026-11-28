import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import { SESSION_COOKIE_NAME, parseCookies } from '../utils/cookies.js';
import { AppError, AuthenticationError, AuthorizationError } from '../utils/errors.js';

export function createRequireAuth(appConfig = config, userModel = User) {
  return async function requireAuth(req, _res, next) {
    try {
      if (!appConfig.hasValidJwtSecret) {
        return next(
          new AppError(
            500,
            'AUTH_CONFIG_ERROR',
            'Server authentication secret is not properly configured.'
          )
        );
      }

      const cookies = parseCookies(req.headers.cookie);
      req.cookies = cookies;
      const token = cookies[SESSION_COOKIE_NAME];

      if (!token) {
        return next(new AuthenticationError('Authentication cookie is missing.', 'AUTH_REQUIRED'));
      }

      let payload;
      try {
        payload = jwt.verify(token, appConfig.jwtSecret);
      } catch (err) {
        if (err.name === 'TokenExpiredError') {
          return next(new AuthenticationError('Session has expired. Please sign in again.', 'SESSION_EXPIRED'));
        }
        return next(new AuthenticationError('Invalid session token.', 'INVALID_SESSION'));
      }

      const user = await userModel.findById(payload.sub).lean();
      if (!user || !user.isActive) {
        return next(new AuthenticationError('User account is inactive or no longer exists.', 'ACCOUNT_INACTIVE'));
      }

      req.user = {
        id: String(user._id),
        email: user.email,
        displayName: user.displayName,
        role: user.role
      };

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const requireAuth = createRequireAuth();

export function requireRole(...allowedRoles) {
  return function roleGuard(req, _res, next) {
    if (!req.user) {
      return next(new AuthenticationError('Authentication required.', 'AUTH_REQUIRED'));
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AuthorizationError(
          `Role '${req.user.role}' is not authorized to perform this action.`,
          'INSUFFICIENT_ROLE'
        )
      );
    }

    return next();
  };
}
