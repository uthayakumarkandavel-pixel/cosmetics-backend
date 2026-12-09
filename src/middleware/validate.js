const { validationResult } = require('express-validator');

function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  res.status(422).json({
    success: false,
    message: 'Request validation failed',
    errors: result.array().map((error) => ({ field: error.path, message: error.msg })),
  });
}

module.exports = validate;
