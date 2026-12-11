const { body, query, param } = require('express-validator');

const url = (value) =>
  typeof value === 'string' &&
  (/^\/(?![\/\\])/.test(value) ||
    (URL.canParse(value) && ['https:', 'http:'].includes(new URL(value).protocol)));
const id = (name = 'id') => param(name).isInt({ min: 1 });
const page = () => [
  query('page').optional().isInt({ min: 1, max: 100000 }),
  query('limit').optional().isInt({ min: 1, max: 100 }),
  query('search').optional().isString().trim().isLength({ max: 180 }),
];
const optionalText = (key, max) =>
  body(key).optional({ values: 'null' }).isString().trim().isLength({ max });
const optionalUrl = (key) => optionalText(key, 500).custom((value) => value === '' || url(value));
const flags = () => [
  body('sortOrder').optional().isInt({ min: -2147483648, max: 2147483647 }).toInt(),
  body('isActive').optional().isBoolean(true).toBoolean(),
];

function bannerFields(partial = false) {
  const title = body('title').isString().trim().isLength({ min: 1, max: 180 });
  return [
    partial ? title.optional() : title,
    optionalText('subtitle', 500),
    optionalUrl('image'),
    optionalUrl('linkUrl'),
    ...flags(),
  ];
}

function categoryFields(partial = false, subcategory = false) {
  const name = body('name').isString().trim().isLength({ min: 2, max: 80 });
  const slug = body('slug').isString().trim().isSlug().isLength({ max: 100 });
  return [
    partial ? name.optional() : name,
    partial ? slug.optional() : slug,
    ...(subcategory ? [] : [optionalUrl('image')]),
    ...flags(),
  ];
}

const subcategories = body('subcategories.*').custom((value) => {
  if (typeof value === 'string') return value.trim().length > 0 && value.length <= 80;
  return (
    value &&
    typeof value.name === 'string' &&
    value.name.trim().length > 0 &&
    value.name.length <= 80 &&
    (value.slug === undefined ||
      (typeof value.slug === 'string' &&
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.slug) &&
        value.slug.length <= 100)) &&
    (value.sortOrder === undefined ||
      (Number.isInteger(value.sortOrder) && Math.abs(value.sortOrder) <= 2147483647)) &&
    (value.isActive === undefined || typeof value.isActive === 'boolean')
  );
});

const settings = () => [
  optionalText('storeName', 180),
  optionalText('announcement', 500),
  optionalText('contactAddress', 500),
  optionalUrl('logoUrl'),
  body('contactEmail')
    .optional()
    .custom(
      (value) =>
        value === '' ||
        (typeof value === 'string' &&
          value.length <= 180 &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)),
    ),
  body('contactPhone')
    .optional()
    .isString()
    .matches(/^\+?[\d ()-]{0,30}$/),
  body('whatsappNumber')
    .optional()
    .isString()
    .matches(/^\d{8,15}$/),
  body('deliveryCharge').optional().isFloat({ min: 0, max: 99999999.99 }).toFloat(),
  body('freeDeliveryMinimum').optional().isFloat({ min: 0, max: 99999999.99 }).toFloat(),
  body('externalCataloguesEnabled').optional().isBoolean(true).toBoolean(),
];

module.exports = { url, id, page, bannerFields, categoryFields, subcategories, settings };
