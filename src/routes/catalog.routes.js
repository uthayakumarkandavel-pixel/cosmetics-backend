const express = require('express');
const { authenticate, authorize, restrictProductApproval } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { body, query, param } = require('express-validator');
const { url } = require('../validators/admin');
const catalog = require('../services/catalogService');
const admin = require('../services/adminCatalogService');
const router = express.Router();
const { readSettings } = require('../services/settingsService');
const productValidation = require('../validators/product');

router.get('/categories', async (req, res) => {
  res.json({ success: true, data: await catalog.getCategories() });
});
router.get('/concerns', async (req, res) => {
  res.json({ success: true, data: await catalog.getConcerns() });
});
router.get(
  '/products',
  [
    query('category').optional().isString(),
    query('subcategory').optional().isString(),
    query('concern').optional().isString(),
    query('search').optional().isString().trim().isLength({ max: 180 }),
    query('limit').optional().isInt({ min: 1, max: 100 }),
    query('page').optional().isInt({ min: 1, max: 100000 }),
    query('inStock').optional().isBoolean(),
    query('minPrice').optional().isFloat({ min: 0 }),
    query('maxPrice').optional().isFloat({ min: 0 }),
    query('sort').optional().isIn(['featured', 'bestseller', 'new', 'price-low', 'price-high']),
    validate,
  ],
  async (req, res) => {
    res.json({ success: true, data: await catalog.getProducts(req.query) });
  },
);
router.get('/banners', async (req, res) => {
  res.json({ success: true, data: await catalog.getBanners() });
});
router.get('/external-catalogues', async (req, res) => {
  res.json({
    success: true,
    data: (await readSettings()).externalCataloguesEnabled
      ? await admin.listExternalCatalogues()
      : [],
  });
});
router.get('/products/:identifier', async (req, res) => {
  const product = await catalog.getProduct(req.params.identifier);
  if (!product) return res.status(404).json({ success: false, message: 'Product not found' });
  res.json({ success: true, data: product });
});

router.post(
  '/admin/products',
  [
    authenticate,
    authorize('admin', 'staff'),
    restrictProductApproval,
    ...productValidation,
    validate,
  ],
  async (req, res) => {
    res.status(201).json({ success: true, data: await admin.createProduct(req.body) });
  },
);
router.put(
  '/admin/products/:id',
  [
    authenticate,
    authorize('admin', 'staff'),
    param('id').isInt({ min: 1 }),
    restrictProductApproval,
    ...productValidation,
    validate,
  ],
  async (req, res) => {
    const data = req.user.role === 'admin' ? req.body : { ...req.body, isApproved: false };
    res.json({ success: true, data: await admin.updateProduct(req.params.id, data) });
  },
);
router.delete(
  '/admin/products/:id',
  [authenticate, authorize('admin'), param('id').isInt({ min: 1 }), validate],
  async (req, res) => {
    await admin.deleteProduct(req.params.id);
    res.status(204).send();
  },
);
router.post(
  '/admin/categories',
  [
    authenticate,
    authorize('admin', 'staff'),
    body('name').trim().isLength({ min: 2, max: 80 }),
    body('slug').trim().isSlug().isLength({ max: 100 }),
    body('image')
      .optional({ values: 'null' })
      .isLength({ max: 500 })
      .custom((value) => value === '' || url(value)),
    body('sortOrder').optional().isInt().toInt(),
    body('isActive').optional().isBoolean().toBoolean(),
    body('subcategories').optional().isArray({ max: 50 }),
    require('../validators/admin').subcategories,
    validate,
  ],
  async (req, res) => {
    res.status(201).json({ success: true, data: await admin.createCategory(req.body) });
  },
);
router.post(
  '/admin/banners',
  [
    authenticate,
    authorize('admin', 'staff'),
    ...require('../validators/admin').bannerFields(),
    validate,
  ],
  async (req, res) => {
    res.status(201).json({ success: true, data: await admin.setBanner(req.body) });
  },
);
router.get(
  '/admin/external-catalogues',
  [authenticate, authorize('admin', 'staff')],
  async (req, res) => {
    res.json({ success: true, data: await admin.listExternalCatalogues(false) });
  },
);
router.post(
  '/admin/external-catalogues',
  [
    authenticate,
    authorize('admin', 'staff'),
    body('name').trim().isLength({ min: 2, max: 120 }),
    body('url')
      .isLength({ max: 1000 })
      .isURL({ protocols: ['http', 'https'], require_protocol: true }),
    body('sortOrder').optional().isInt({ min: 0 }).toInt(),
    body('isActive').optional().isBoolean().toBoolean(),
    validate,
  ],
  async (req, res) => {
    res.status(201).json({ success: true, data: await admin.createExternalCatalogue(req.body) });
  },
);
router.put(
  '/admin/external-catalogues/:id',
  [
    authenticate,
    authorize('admin', 'staff'),
    param('id').isInt({ min: 1 }),
    body('name').trim().isLength({ min: 2, max: 120 }),
    body('url').isURL({ protocols: ['http', 'https'], require_protocol: true }),
    body('sortOrder').optional().isInt({ min: 0 }).toInt(),
    body('isActive').optional().isBoolean().toBoolean(),
    validate,
  ],
  async (req, res) => {
    res.json({
      success: true,
      data: await admin.updateExternalCatalogue(req.params.id, req.body),
    });
  },
);
router.delete(
  '/admin/external-catalogues/:id',
  [authenticate, authorize('admin'), param('id').isInt({ min: 1 }), validate],
  async (req, res) => {
    await admin.deleteExternalCatalogue(req.params.id);
    res.status(204).send();
  },
);
module.exports = router;
