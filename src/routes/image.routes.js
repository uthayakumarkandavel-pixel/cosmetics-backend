const express = require('express');
const { pool } = require('../config/database');
const { authorize } = require('../middleware/auth');
const { fail } = require('../services/transaction');
const { filenamePattern, optimizeImage, storeImage } = require('../services/imageStorage');

const router = express.Router();
const maxBytes = 5 * 1024 * 1024;

function mountImages(app) {
  app.get('/uploads/:filename', async (req, res, next) => {
    if (!filenamePattern.test(req.params.filename)) return next();
    const [[asset]] = await pool.execute(
      'SELECT mime_type,image_data FROM image_assets WHERE filename=?',
      [req.params.filename],
    );
    if (!asset) return next();
    res.type(asset.mime_type).set('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(asset.image_data);
  });
}

router.post(
  '/',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: maxBytes, inflate: false }),
  async (req, res) => {
    if (!Buffer.isBuffer(req.body)) fail(415, 'Send raw JPEG, PNG or WebP image bytes');
    const format = req.get('content-type').split(';')[0].trim().toLowerCase().slice(6);
    let image;
    try {
      image = await optimizeImage(req.body, format);
    } catch {
      fail(422, 'Invalid, oversized or unsupported image');
    }
    const { filename, url } = await storeImage(pool, image);
    res.status(201).json({ success: true, data: { filename, url } });
  },
);

router.delete('/:filename', authorize('admin'), async (req, res) => {
  const { filename } = req.params;
  if (!filenamePattern.test(filename)) fail(404, 'Image not found');
  const suffix = `%/${filename}`;
  const [[row]] = await pool.execute(
    `SELECT EXISTS(SELECT 1 FROM product_images WHERE url LIKE ?)
    OR EXISTS(SELECT 1 FROM homepage_banners WHERE image LIKE ?)
    OR EXISTS(SELECT 1 FROM categories WHERE image LIKE ?)
    OR EXISTS(SELECT 1 FROM concerns WHERE image LIKE ?)
    OR EXISTS(SELECT 1 FROM store_settings
      WHERE setting_key IN ('logo_url','demo_homepage_promo_image') AND setting_value LIKE ?) AS used`,
    [suffix, suffix, suffix, suffix, suffix],
  );
  if (row.used) fail(409, 'Remove image references before deleting the image');
  let result;
  try {
    [result] = await pool.execute('DELETE FROM image_assets WHERE filename=?', [filename]);
  } catch (error) {
    if (error.code === 'ER_ROW_IS_REFERENCED_2')
      fail(409, 'Remove image references before deleting the image');
    throw error;
  }
  if (!result.affectedRows) fail(404, 'Image not found');
  res.status(204).send();
});

module.exports = { router, mountImages };
