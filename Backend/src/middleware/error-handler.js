function databaseErrorCode(error) {
  if (
    ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND']
      .includes(error.code)
  ) {
    return 'DATABASE_UNAVAILABLE';
  }
  if (!/^[0-9A-Z]{5}$/.test(error.code ?? '')) return null;
  if (error.code.startsWith('08')) return 'DATABASE_UNAVAILABLE';
  if (['42P01', '42703', '42883'].includes(error.code)) {
    return 'DATABASE_SCHEMA_MISMATCH';
  }
  return 'DATABASE_QUERY_FAILED';
}

export function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const databaseCode = databaseErrorCode(error);
  const statusCode =
    databaseCode === 'DATABASE_UNAVAILABLE'
      ? 503
      : Number.isInteger(error.status) && error.status >= 400 && error.status < 500
        ? error.status
        : 500;
  const code = databaseCode
    ?? (statusCode < 500 ? 'INVALID_REQUEST' : 'INTERNAL_SERVER_ERROR');
  const message = databaseCode === 'DATABASE_UNAVAILABLE'
    ? 'The database is currently unavailable.'
    : databaseCode === 'DATABASE_SCHEMA_MISMATCH'
      ? 'The database schema is incompatible with this API version.'
      : databaseCode === 'DATABASE_QUERY_FAILED'
        ? 'The backend could not complete a database operation.'
        : statusCode < 500
          ? 'Invalid request.'
          : 'Internal server error.';

  console.error('API request failed', {
    code,
    method: _req.method,
    path: _req.path,
    errorCode: error.code ?? null,
  });

  return res.status(statusCode).json({ code, message });
}
