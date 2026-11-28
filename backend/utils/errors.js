export class AppError extends Error {
  constructor(statusCode, code, message, details = null) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message = 'Invalid request data.', details = null) {
    super(400, 'VALIDATION_ERROR', message, details);
  }
}

export class AuthenticationError extends AppError {
  constructor(message = 'Authentication required.', code = 'AUTH_REQUIRED') {
    super(401, code, message);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = 'You do not have permission to perform this action.', code = 'FORBIDDEN') {
    super(403, code, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found.', code = 'NOT_FOUND') {
    super(404, code, message);
  }
}

export class NotImplementedError extends AppError {
  constructor(message = 'This endpoint is not implemented yet.') {
    super(501, 'NOT_IMPLEMENTED', message);
  }
}

export class FlagsmithApiError extends AppError {
  constructor(statusCode, code, message, upstreamStatus = null) {
    super(statusCode, code, message);
    this.upstreamStatus = upstreamStatus;
  }
}
