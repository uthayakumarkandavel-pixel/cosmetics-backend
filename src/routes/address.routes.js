const express = require('express');
const { body, param } = require('express-validator');
const validate = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const address = require('../services/addressService');
const router = express.Router();

const addressValidation = [
  body('fullName').isString().trim().isLength({ min: 2, max: 120 }),
  body('phone').matches(/^[6-9]\d{9}$/),
  body('email').optional({ checkFalsy: true }).isEmail().isLength({ max: 180 }),
  body('address').isString().trim().isLength({ min: 8, max: 1000 }),
  body('city').isString().trim().isLength({ min: 1, max: 100 }),
  body('state').isString().trim().isLength({ min: 1, max: 100 }),
  body('pinCode').matches(/^\d{6}$/),
  body('isDefault').optional().isBoolean().toBoolean(),
  validate,
];
router.use(authenticate);
router.get('/', async (req, res) => {
  res.json({ success: true, data: await address.list(req.user.sub) });
});
router.post('/', addressValidation, async (req, res) => {
  res.status(201).json({ success: true, data: await address.create(req.user.sub, req.body) });
});
router.put('/:id', [param('id').isInt({ min: 1 }), ...addressValidation], async (req, res) => {
  res.json({
    success: true,
    data: await address.update(req.user.sub, req.params.id, req.body),
  });
});
router.delete('/:id', [param('id').isInt({ min: 1 }), validate], async (req, res) => {
  await address.remove(req.user.sub, req.params.id);
  res.status(204).send();
});
module.exports = router;
