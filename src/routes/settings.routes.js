const express = require('express');
const { body } = require('express-validator');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const {
  readSettings,
  updateSettings,
  readFeaturedPromotion,
} = require('../services/settingsService');

const router = express.Router();
router.get('/public', async (req, res) => {
  const [settings, featuredPromotion] = await Promise.all([
    readSettings(),
    readFeaturedPromotion(),
  ]);
  res.json({ success: true, data: { ...settings, featuredPromotion } });
});
router.get('/whatsapp', async (req, res) => {
  const { whatsappNumber } = await readSettings();
  res.json({ success: true, data: { whatsappNumber, configurable: true } });
});
router.put(
  '/whatsapp',
  authenticate,
  authorize('admin'),
  body('whatsappNumber')
    .isString()
    .trim()
    .matches(/^\d{8,15}$/),
  validate,
  async (req, res) => {
    const { whatsappNumber } = await updateSettings({ whatsappNumber: req.body.whatsappNumber });
    res.json({ success: true, data: { whatsappNumber } });
  },
);
module.exports = router;
