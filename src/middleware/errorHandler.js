function notFound(req, res) {
  res.status(404).json({ success: false, message: 'API route not found' });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  const conflictCodes = new Set(['ER_DUP_ENTRY', 'ER_ROW_IS_REFERENCED_2', 'ER_NO_REFERENCED_ROW_2']);
  const status = error.statusCode || error.status || (conflictCodes.has(error.code) ? 409 : 500);
  const message = status >= 500
    ? 'Internal server error'
    : conflictCodes.has(error.code)
      ? 'The request conflicts with existing data'
      : error.message;

  if (process.env.NODE_ENV !== 'test') console.error(error);
  res.status(status).json({ success: false, message });
}

module.exports = { notFound, errorHandler };
