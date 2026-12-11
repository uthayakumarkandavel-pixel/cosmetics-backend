const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const auth = require('../services/authService');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many authentication attempts. Try again later.' },
});

router.post(
  '/register',
  authRateLimit,
  [
    body('name').isString().trim().isLength({ min: 2, max: 120 }),
    body('email').optional({ checkFalsy: true }).isEmail().isLength({ max: 180 }),
    body('phone')
      .optional({ checkFalsy: true })
      .matches(/^[6-9]\d{9}$/),
    body('password')
      .isString()
      .isLength({ min: 8 })
      .custom((value) => Buffer.byteLength(value) <= 72),
    validate,
  ],
  async (req, res) => {
    res.status(201).json({ success: true, data: await auth.register(req.body) });
  },
);
router.post(
  '/login',
  authRateLimit,
  [
    body('identifier').isString().trim().isLength({ min: 1, max: 180 }),
    body('password')
      .isString()
      .notEmpty()
      .custom((value) => Buffer.byteLength(value) <= 72),
    validate,
  ],
  async (req, res) => {
    res.json({ success: true, data: await auth.login(req.body) });
  },
);
module.exports = router;
