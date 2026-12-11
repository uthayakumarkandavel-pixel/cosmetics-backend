const { body } = require('express-validator');
const { url } = require('./admin');

module.exports = [
  body('name').isString().trim().isLength({ min: 2, max: 180 }),
  body('slug').isString().trim().isSlug().isLength({ max: 220 }),
  body('categoryId').isInt({ min: 1 }),
  body('subcategoryId')
    .optional({ values: 'null' })
    .custom((value) => value === '' || /^[1-9]\d*$/.test(String(value))),
  body('description').isString().trim().isLength({ min: 1, max: 12000 }),
  body('price').isFloat({ min: 0, max: 99999999.99 }),
  body('originalPrice').optional({ nullable: true }).isFloat({ min: 0, max: 99999999.99 }),
  body('stock').optional().isInt({ min: 0, max: 4294967295 }),
  body('rating').optional().isFloat({ min: 0, max: 5 }),
  body('reviewCount').optional().isInt({ min: 0, max: 4294967295 }),
  body('isBestseller').optional().isBoolean(true).toBoolean(),
  body('ingredients').optional({ values: 'null' }).isString().isLength({ max: 10000 }),
  body('usage').optional({ values: 'null' }).isString().isLength({ max: 10000 }),
  body('badge').optional({ values: 'null' }).isString().isLength({ max: 60 }),
  body('isFeatured').optional().isBoolean(true).toBoolean(),
  body('isNew').optional().isBoolean(true).toBoolean(),
  body('isActive').optional().isBoolean(true).toBoolean(),
  body('isApproved').optional().isBoolean(true).toBoolean(),
  body('images').optional().isArray({ max: 12 }),
  body('images.*').custom((image) => {
    if (typeof image === 'string') return image.length > 0 && image.length <= 500 && url(image);
    return (
      image &&
      typeof image === 'object' &&
      typeof image.url === 'string' &&
      image.url.length > 0 &&
      image.url.length <= 500 &&
      url(image.url) &&
      (image.altText == null || (typeof image.altText === 'string' && image.altText.length <= 180))
    );
  }),
  body('variants').optional().isArray({ max: 100 }),
  body('variants.*').custom(
    (variant) =>
      variant &&
      typeof variant === 'object' &&
      !Array.isArray(variant) &&
      typeof variant.id === 'string' &&
      variant.id.length > 0 &&
      variant.id.length <= 100 &&
      typeof variant.name === 'string' &&
      variant.name.length > 0 &&
      variant.name.length <= 120 &&
      typeof variant.label === 'string' &&
      variant.label.length > 0 &&
      variant.label.length <= 120 &&
      (variant.priceDelta === undefined ||
        (Number.isFinite(Number(variant.priceDelta)) &&
          Number(variant.priceDelta) >= 0 &&
          Number(variant.priceDelta) <= 99999999.99)) &&
      (variant.available === undefined || typeof variant.available === 'boolean'),
  ),
];
