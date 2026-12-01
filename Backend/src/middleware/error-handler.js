export function errorHandler(error, _req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  console.error(error);
  const statusCode =
    Number.isInteger(error.status) && error.status >= 400 && error.status < 500
      ? error.status
      : 500;
  const message = statusCode < 500 ? 'Invalid request.' : 'Internal server error.';

  return res.status(statusCode).json({ message });
}
