const express = require('express');
const { body, param } = require('express-validator');
const validate = require('../middleware/validate');
const { optionalAuthenticate } = require('../middleware/auth');
const cart = require('../services/cartService');
const router = express.Router();

function identity(req) {
  return { userId: req.user?.sub || null, sessionKey: req.headers['x-session-key'] || null };
}
router.use(optionalAuthenticate);
router.get('/', async (req, res) => {
  const id = identity(req);
  res.json({ success: true, data: await cart.getCart(id.userId, id.sessionKey) });
});
router.post(
  '/items',
  [
    body('productId').isInt({ min: 1 }),
    body('variantId').isString().trim().isLength({ min: 1, max: 100 }),
    body('quantity').isInt({ min: 1, max: 4294967295 }),
    validate,
  ],
  async (req, res) => {
    const id = identity(req);
    res.json({ success: true, data: await cart.addItem(id.userId, id.sessionKey, req.body) });
  },
);
router.post('/merge', async (req, res) => {
  if (!req.user?.sub)
    return res.status(401).json({ success: false, message: 'Authentication required' });
  const id = identity(req);
  res.json({ success: true, data: await cart.mergeGuestCart(id.userId, id.sessionKey) });
});
router.put(
  '/items/:productId/:variantId',
  [
    param('productId').isInt({ min: 1 }),
    param('variantId').isString().isLength({ min: 1, max: 100 }),
    body('quantity').isInt({ min: 0, max: 4294967295 }),
    validate,
  ],
  async (req, res) => {
    const id = identity(req);
    res.json({
      success: true,
      data: await cart.changeItem(id.userId, id.sessionKey, {
        productId: req.params.productId,
        variantId: req.params.variantId,
        quantity: req.body.quantity,
      }),
    });
  },
);
router.delete(
  '/items/:productId/:variantId',
  [
    param('productId').isInt({ min: 1 }),
    param('variantId').isString().isLength({ min: 1, max: 100 }),
    validate,
  ],
  async (req, res) => {
    const id = identity(req);
    res.json({
      success: true,
      data: await cart.removeItem(id.userId, id.sessionKey, {
        productId: req.params.productId,
        variantId: req.params.variantId,
      }),
    });
  },
);
router.delete('/', async (req, res) => {
  const id = identity(req);
  await cart.clear(id.userId, id.sessionKey);
  res.status(204).send();
});
module.exports = router;
