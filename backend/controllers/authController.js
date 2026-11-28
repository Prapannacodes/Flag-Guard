import { config } from '../config/env.js';
import { generateCsrfToken } from '../middleware/csrfMiddleware.js';
import { loginWithEmailAndPassword, recordLogout } from '../services/authService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  CSRF_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  getCsrfCookieOptions,
  getSessionCookieOptions,
  parseCookies
} from '../utils/cookies.js';
import { sendSuccess } from '../views/jsonResponse.js';

export function createAuthController(appConfig = config) {
  return {
    login: asyncHandler(async (req, res) => {
      const { user, token } = await loginWithEmailAndPassword(req.body, appConfig);
      const csrfToken = generateCsrfToken();

      res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(appConfig));
      res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions(appConfig));

      return sendSuccess(res, {
        user,
        csrfToken
      });
    }),

    logout: asyncHandler(async (req, res) => {
      await recordLogout(req.user);

      const sessionOpts = getSessionCookieOptions(appConfig);
      const csrfOpts = getCsrfCookieOptions(appConfig);

      res.clearCookie(SESSION_COOKIE_NAME, {
        httpOnly: sessionOpts.httpOnly,
        sameSite: sessionOpts.sameSite,
        secure: sessionOpts.secure,
        path: sessionOpts.path
      });
      res.clearCookie(CSRF_COOKIE_NAME, {
        httpOnly: csrfOpts.httpOnly,
        sameSite: csrfOpts.sameSite,
        secure: csrfOpts.secure,
        path: csrfOpts.path
      });

      return sendSuccess(res, { loggedOut: true });
    }),

    getCurrentUser: asyncHandler(async (req, res) => {
      const cookies = req.cookies || parseCookies(req.headers.cookie);
      let csrfToken = cookies[CSRF_COOKIE_NAME];

      if (!csrfToken) {
        csrfToken = generateCsrfToken();
        res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions(appConfig));
      }

      return sendSuccess(res, {
        user: req.user,
        csrfToken
      });
    }),

    issueCsrfToken: asyncHandler(async (_req, res) => {
      const csrfToken = generateCsrfToken();
      res.cookie(CSRF_COOKIE_NAME, csrfToken, getCsrfCookieOptions(appConfig));

      return sendSuccess(res, { csrfToken });
    })
  };
}

export const authController = createAuthController();
