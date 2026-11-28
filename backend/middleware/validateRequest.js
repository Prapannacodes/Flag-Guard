import { ValidationError } from '../utils/errors.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function containsUnsafeKeys(value) {
  if (!value || typeof value !== 'object') {
    return false;
  }

  if (Array.isArray(value)) {
    return value.some((item) => containsUnsafeKeys(item));
  }

  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key) || key.startsWith('$')) {
      return true;
    }
    if (containsUnsafeKeys(value[key])) {
      return true;
    }
  }
  return false;
}

export function validateRequest(schema, property = 'body') {
  return (req, _res, next) => {
    if (containsUnsafeKeys(req[property])) {
      return next(new ValidationError('Request contains forbidden operator or prototype keys.'));
    }

    const { error, value } = schema.validate(req[property], {
      abortEarly: false,
      stripUnknown: true,
      convert: true
    });

    if (error) {
      const details = error.details.map((item) => ({
        field: item.path.join('.'),
        message: item.message.replace(/"/g, '')
      }));
      return next(new ValidationError('Request validation failed.', details));
    }

    req[property] = value;
    return next();
  };
}
