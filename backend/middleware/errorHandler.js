import { config } from '../config/env.js';
import { NotFoundError } from '../utils/errors.js';
import { redactSecrets } from '../utils/validators.js';
import { sendError } from '../views/jsonResponse.js';

export function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Endpoint ${req.method} ${req.originalUrl} was not found.`, 'ROUTE_NOT_FOUND'));
}

export function createErrorHandler(appConfig = config) {
  const secretsToRedact = [appConfig.flagsmithApiKey, appConfig.jwtSecret].filter(Boolean);

  return function errorHandler(err, _req, res, _next) {
    let statusCode = err.statusCode || 500;
    let code = err.code || 'INTERNAL_ERROR';
    let message = err.message || 'An unexpected server error occurred.';
    let details = err.details || null;

    if (err.type === 'entity.parse.failed') {
      statusCode = 400;
      code = 'INVALID_JSON';
      message = 'Request body contains malformed JSON.';
      details = null;
    } else if (err.name === 'ValidationError' && err.errors) {
      statusCode = 400;
      code = 'DATABASE_VALIDATION_ERROR';
      message = 'Database validation failed.';
      details = Object.values(err.errors).map((item) => ({
        field: item.path,
        message: item.message
      }));
    } else if (err.name === 'CastError') {
      statusCode = 400;
      code = 'INVALID_IDENTIFIER';
      message = `Invalid identifier format for field '${err.path}'.`;
      details = null;
    } else if (err.code === 11000) {
      statusCode = 409;
      code = 'DUPLICATE_RESOURCE';
      const duplicateFields = err.keyPattern ? Object.keys(err.keyPattern).join(', ') : 'resource';
      message = `A record with that ${duplicateFields} already exists.`;
      details = null;
    } else if (
      err.name === 'MongooseServerSelectionError' ||
      err.name === 'MongoNetworkError' ||
      err.name === 'MongoNotConnectedError' ||
      (err.name === 'MongooseError' && /buffering timed out|Client must be connected/i.test(err.message || ''))
    ) {
      statusCode = 503;
      code = 'DATABASE_UNAVAILABLE';
      message = 'MongoDB connection is currently unavailable.';
      details = null;
    } else if (!err.isOperational && statusCode >= 500) {
      message = 'Internal server error.';
      details = null;
    }

    const safeMessage = redactSecrets(message, secretsToRedact);
    const safeLogMessage = redactSecrets(err.message || safeMessage, secretsToRedact);

    if (statusCode >= 500) {
      console.error(`[Error ${statusCode}] ${code}: ${safeLogMessage}`);
    }

    return sendError(res, {
      statusCode,
      code,
      message: safeMessage,
      details
    });
  };
}
