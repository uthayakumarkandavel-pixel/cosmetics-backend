const express = require('express');
const { body, param, query, header } = require('express-validator');
const validate = require('../middleware/validate');
const { authenticate, optionalAuthenticate, authorize } = require('../middleware/auth');
const orders = require('../services/orderService');
const router = express.Router();

const checkoutValidation = [
  body('fullName').isString().trim().isLength({ min: 2, max: 120 }),
  body('phone').matches(/^[6-9]\d{9}$/),
  body('email').optional({ checkFalsy: true }).isEmail().isLength({ max: 180 }),
  body('address').isString().trim().isLength({ min: 8, max: 1000 }),
  body('city').isString().trim().isLength({ min: 1, max: 100 }),
  body('state').isString().trim().isLength({ min: 1, max: 100 }),
  body('pinCode').matches(/^\d{6}$/),
  body('items').isArray({ min: 1, max: 50 }),
  body('items.*.productId').isInt({ min: 1 }),
  body('items.*.variantId').isString().trim().isLength({ min: 1, max: 100 }),
  body('items.*.quantity').isInt({ min: 1, max: 4294967295 }),
  header('x-session-key').optional().isLength({ min: 1, max: 100 }),
  header('idempotency-key')
    .optional()
    .matches(/^[A-Za-z0-9_-]{16,100}$/),
  validate,
];
router.post('/', optionalAuthenticate, checkoutValidation, async (req, res, next) => {
  try {
    res.status(201).json({
      success: true,
      data: await orders.createOrder(req.user?.sub || null, req.body, {
        sessionKey: req.get('x-session-key'),
        idempotencyKey: req.get('idempotency-key'),
      }),
    });
  } catch (error) {
    next(error);
  }
});
router.get('/history', authenticate, async (req, res, next) => {
  try {
    res.json({ success: true, data: await orders.history(req.user.sub) });
  } catch (error) {
    next(error);
  }
});
router.get(
  '/admin/all',
  [
    authenticate,
    authorize('admin', 'staff'),
    ...require('../validators/admin').page(),
    query('status').optional().isIn(orders.statuses),
    validate,
  ],
  async (req, res, next) => {
    try {
      res.json({ success: true, data: await orders.listAll(req.query) });
    } catch (error) {
      next(error);
    }
  },
);
router.get(
  '/:id',
  authenticate,
  param('id').isInt({ min: 1 }),
  validate,
  async (req, res, next) => {
    try {
      const order = await orders.getOrder(
        req.params.id,
        req.user.role === 'admin' || req.user.role === 'staff' ? null : req.user.sub,
      );
      if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
      res.json({ success: true, data: order });
    } catch (error) {
      next(error);
    }
  },
);
module.exports = router;
