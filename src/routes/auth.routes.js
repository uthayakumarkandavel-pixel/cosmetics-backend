const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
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
const refreshRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many session requests. Try again later.' },
});
const cookie = '__Secure-velora-refresh';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/api' };
const name = () => body('name').isString().trim().isLength({ min: 2, max: 120 });

function refreshCookie(req) {
  const cookies = req.headers.cookie?.split(';') ?? [];
  const value = cookies.find((part) => part.trimStart().startsWith(cookie + '='))?.trim().slice(cookie.length + 1);
  return /^[\w-]{43}$/.test(value || '') ? value : null;
}

function trustedBrowser(req, res, next) {
  const origin = req.get('origin');
  const cors = (process.env.CORS_ORIGIN || 'http://localhost:4200,http://127.0.0.1:4200')
    .split(',').map((entry) => entry.trim());
  const sameOrigin = origin === req.protocol + '://' + req.get('host');
  if (req.get('sec-fetch-site') === 'cross-site' || (origin && !sameOrigin && !cors.includes(origin)))
    return res.status(403).json({ success: false, message: 'Untrusted authentication origin' });
  res.set('Cache-Control', 'no-store');
  next();
}

function sendSession(res, { refreshToken, refreshMaxAge, ...data }, status = 200) {
  if (refreshToken) res.cookie(cookie, refreshToken, { ...cookieOptions, maxAge: refreshMaxAge });
  res.status(status).json({ success: true, data });
}

router.post(
  '/register',
  trustedBrowser,
  authRateLimit,
  [
    name(),
    body('email').isString().trim().isEmail().isLength({ max: 180 }),
    body('phone').isString().trim().matches(/^[6-9]\d{9}$/),
    body('password')
      .isString()
      .isLength({ min: 8 })
      .custom((value) => Buffer.byteLength(value) <= 72),
    validate,
  ],
  async (req, res) => {
    sendSession(res, await auth.register(req.body, refreshCookie(req)), 201);
  },
);
router.post(
  '/login',
  trustedBrowser,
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
    sendSession(res, await auth.login(req.body, refreshCookie(req)));
  },
);
router.post('/refresh', trustedBrowser, refreshRateLimit, async (req, res) => {
  sendSession(res, await auth.refresh(refreshCookie(req)));
});
router.post('/logout', trustedBrowser, async (req, res) => {
  await auth.logout(refreshCookie(req), req.get('authorization'));
  res.clearCookie(cookie, cookieOptions).status(204).end();
});
router.get('/profile', authenticate, authorize('customer'), async (req, res) => {
  res.set('Cache-Control', 'no-store').json({ success: true, data: await auth.getProfile(req.user.sub) });
});
router.patch(
  '/profile',
  trustedBrowser,
  authenticate,
  authorize('customer'),
  authRateLimit,
  [
    name(),
    body('email').optional().isString().trim().isEmail().isLength({ max: 180 }),
    body('phone').optional().isString().trim().matches(/^[6-9]\d{9}$/),
    body('currentPassword').optional().isString().custom((value) => Buffer.byteLength(value) <= 72),
    validate,
  ],
  async (req, res) => {
    res.json({ success: true, data: await auth.updateProfile(req.user.sub, req.body) });
  },
);

module.exports = router;
