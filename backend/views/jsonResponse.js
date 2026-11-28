export function sendSuccess(res, data = null, statusCode = 200, meta = null) {
  const body = {
    success: true,
    data
  };

  if (meta !== null && meta !== undefined) {
    body.meta = meta;
  }

  return res.status(statusCode).json(body);
}

export function sendError(res, { statusCode = 500, code = 'INTERNAL_ERROR', message = 'An unexpected error occurred.', details = null }) {
  const errorPayload = {
    code,
    message
  };

  if (details !== null && details !== undefined) {
    errorPayload.details = details;
  }

  return res.status(statusCode).json({
    success: false,
    error: errorPayload
  });
}
