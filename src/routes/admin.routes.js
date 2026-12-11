const express = require('express');
const { body, query } = require('express-validator');
const { authenticate, authorize, restrictProductApproval } = require('../middleware/auth');
const validate = require('../middleware/validate');
const catalog = require('../services/catalogService');
const management = require('../services/adminCatalogService');
const admin = require('../services/adminService');
const orders = require('../services/orderService');
const settings = require('../services/settingsService');
const { fail } = require('../services/transaction');
const rules = require('../validators/admin');

const router = express.Router();
const adminOnly = authorize('admin');
const ok =
  (handler, status = 200) =>
  async (req, res) => {
    const data = await handler(req);
    if (status === 204) return res.status(204).send();
    res.status(status).json({ success: true, data });
  };

router.use(authenticate, authorize('admin', 'staff'));
router.get('/dashboard', ok(admin.dashboard));
router.get(
  '/products',
  rules.page(),
  validate,
  ok((req) => management.listProducts(req.query)),
);
router.get(
  '/products/:id',
  rules.id(),
  validate,
  ok(async (req) => {
    const product = await catalog.getProduct(req.params.id, true);
    if (!product) fail(404, 'Product not found');
    return product;
  }),
);
const productValidation = require('../validators/product');
const productFlags = ['isActive', 'isApproved', 'isFeatured', 'isNew', 'isBestseller'];
router.post(
  '/products',
  restrictProductApproval,
  productValidation,
  validate,
  ok((req) => management.createProduct(req.body), 201),
);
router.put(
  '/products/:id',
  rules.id(),
  restrictProductApproval,
  productValidation,
  validate,
  ok((req) =>
    management.updateProduct(
      req.params.id,
      req.user.role === 'admin' ? req.body : { ...req.body, isApproved: false },
    ),
  ),
);
router.patch(
  '/products/:id',
  rules.id(),
  restrictProductApproval,
  [
    body('stock').optional().isInt({ min: 0, max: 4294967295 }).toInt(),
    ...productFlags.map((key) => body(key).optional().isBoolean(true).toBoolean()),
  ],
  validate,
  ok((req) =>
    management.updateProduct(
      req.params.id,
      Object.fromEntries(
        ['stock', ...productFlags]
          .filter((key) => Object.hasOwn(req.body || {}, key))
          .map((key) => [key, req.body[key]]),
      ),
    ),
  ),
);
router.delete(
  '/products/:id',
  adminOnly,
  rules.id(),
  validate,
  ok((req) => management.deleteProduct(req.params.id), 204),
);

router.get('/categories', ok(management.listCategories));
router.post(
  '/categories',
  rules.categoryFields(),
  body('subcategories').optional().isArray({ max: 50 }),
  rules.subcategories,
  validate,
  ok((req) => management.createCategory(req.body), 201),
);
router.patch(
  '/categories/:id',
  rules.id(),
  rules.categoryFields(true),
  validate,
  ok((req) => management.updateCategory(req.params.id, req.body)),
);
router.delete(
  '/categories/:id',
  adminOnly,
  rules.id(),
  validate,
  ok((req) => management.updateCategory(req.params.id, { isActive: false }), 204),
);
router.post(
  '/categories/:categoryId/subcategories',
  rules.id('categoryId'),
  rules.categoryFields(false, true),
  validate,
  ok((req) => management.saveSubcategory(req.params.categoryId, null, req.body), 201),
);
router.patch(
  '/categories/:categoryId/subcategories/:id',
  rules.id('categoryId'),
  rules.id(),
  rules.categoryFields(true, true),
  validate,
  ok((req) => management.saveSubcategory(req.params.categoryId, req.params.id, req.body)),
);
router.delete(
  '/categories/:categoryId/subcategories/:id',
  adminOnly,
  rules.id('categoryId'),
  rules.id(),
  validate,
  ok(
    (req) => management.saveSubcategory(req.params.categoryId, req.params.id, { isActive: false }),
    204,
  ),
);

router.patch(
  '/concerns/:id/image',
  rules.id(),
  body('image').custom((value) => value === null || (rules.url(value) && value.length <= 500)),
  validate,
  ok((req) => management.updateConcernImage(req.params.id, req.body.image)),
);

router.get('/banners', ok(management.listBanners));
router.post(
  '/banners',
  rules.bannerFields(),
  validate,
  ok((req) => management.setBanner(req.body), 201),
);
router.patch(
  '/banners/:id',
  rules.id(),
  rules.bannerFields(true),
  validate,
  ok((req) => management.setBanner(req.body, req.params.id)),
);
router.delete(
  '/banners/:id',
  adminOnly,
  rules.id(),
  validate,
  ok((req) => management.deleteBanner(req.params.id), 204),
);

router.get(
  '/customers',
  rules.page(),
  validate,
  ok((req) => admin.customers(req.query)),
);
router.get(
  '/customers/:id',
  rules.id(),
  validate,
  ok((req) => admin.customer(req.params.id)),
);
router.patch(
  '/customers/:id',
  adminOnly,
  rules.id(),
  body('isActive').isBoolean(true).toBoolean(),
  validate,
  ok((req) => admin.setCustomerActive(req.params.id, req.body.isActive)),
);
router.get(
  '/customers/:id/orders',
  rules.id(),
  rules.page(),
  validate,
  ok(async (req) => {
    await admin.customer(req.params.id);
    return orders.listAll({ ...req.query, userId: req.params.id, limit: req.query.limit || 24 });
  }),
);

router.get(
  '/orders',
  rules.page(),
  query('status').optional().isIn(orders.statuses),
  validate,
  ok((req) => orders.listAll({ ...req.query, limit: req.query.limit || 24 })),
);
router.get(
  '/orders/:id',
  rules.id(),
  validate,
  ok(async (req) => {
    const order = await orders.getOrder(req.params.id);
    if (!order) fail(404, 'Order not found');
    return order;
  }),
);
router.patch(
  '/orders/:id/status',
  rules.id(),
  body('status').isIn(orders.statuses),
  validate,
  ok((req) => orders.updateStatus(req.params.id, req.body.status)),
);

router.get(
  '/settings',
  ok(() => settings.readSettings()),
);
router.patch(
  '/settings',
  adminOnly,
  rules.settings(),
  validate,
  ok((req) => settings.updateSettings(req.body || {})),
);
router.use('/images', require('./image.routes').router);

module.exports = router;
