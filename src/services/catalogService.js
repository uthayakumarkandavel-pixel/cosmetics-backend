const { pool } = require('../config/database');
const { availableImage } = require('./imageStorage');
const { customerProductFilter } = require('../config/catalogMode');

async function getConcerns() {
  const [rows] = await pool.execute(
    `SELECT co.id,co.name,co.slug,NULLIF(TRIM(co.image),'') AS image,co.description,mapped.productCount
    FROM concerns co
    JOIN (
      SELECT pc.concern_id,COUNT(*) AS productCount
      FROM product_concerns pc
      JOIN products p ON p.id=pc.product_id AND p.is_active=TRUE AND ${customerProductFilter()}
      JOIN categories c ON c.id=p.category_id AND c.is_active=TRUE
      LEFT JOIN subcategories s ON s.id=p.subcategory_id
      WHERE s.id IS NULL OR s.is_active=TRUE
      GROUP BY pc.concern_id
    ) mapped ON mapped.concern_id=co.id
    ORDER BY co.name,co.id`,
  );
  return Promise.all(rows.map(async (row) => ({ ...row, image: await availableImage(row.image) })));
}

async function getCategories() {
  const [categories] = await pool.execute(
    'SELECT c.id,c.name,c.slug,c.image FROM categories c WHERE c.is_active=TRUE ORDER BY c.sort_order,c.id',
  );
  const [subcategories] = await pool.execute(
    'SELECT category_id,name FROM subcategories WHERE is_active=TRUE ORDER BY sort_order,id',
  );
  return Promise.all(
    categories.map(async (category) => ({
      name: category.name,
      slug: category.slug,
      image: await availableImage(category.image),
      subcategories: subcategories
        .filter((item) => item.category_id === category.id)
        .map((item) => item.name),
    })),
  );
}

async function getProducts(filters = {}) {
  const conditions = [
    'p.is_active=TRUE',
    customerProductFilter(),
    'c.is_active=TRUE',
    '(s.id IS NULL OR s.is_active=TRUE)',
  ];
  const params = [];
  if (filters.category) {
    conditions.push('(c.name=? OR c.slug=?)');
    params.push(filters.category, filters.category);
  }
  if (filters.subcategory) {
    conditions.push('(s.name=? OR s.slug=?)');
    params.push(filters.subcategory, filters.subcategory);
  }
  if (filters.concern) {
    conditions.push(
      `EXISTS (
        SELECT 1 FROM product_concerns pc JOIN concerns co ON co.id=pc.concern_id
        WHERE pc.product_id=p.id AND (
          co.slug=? OR (co.name=? AND NOT EXISTS (SELECT 1 FROM concerns WHERE slug=?))
        )
      )`,
    );
    params.push(filters.concern, filters.concern, filters.concern);
  }
  if (filters.search) {
    conditions.push('(p.name LIKE ? OR p.description LIKE ? OR c.name LIKE ?)');
    const term = `%${filters.search}%`;
    params.push(term, term, term);
  }
  if (filters.maxPrice !== undefined) {
    conditions.push('p.price<=?');
    params.push(Number(filters.maxPrice));
  }

  if (filters.minPrice !== undefined) {
    conditions.push('p.price>=?');
    params.push(Number(filters.minPrice));
  }
  if (filters.inStock === 'true' || filters.inStock === '1')
    conditions.push(
      'p.stock>0 AND EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id=p.id AND v.available=TRUE)',
    );
  let order = 'p.is_featured DESC,p.id ASC';
  if (filters.sort === 'price-low') order = 'p.price ASC,p.id ASC';
  if (filters.sort === 'price-high') order = 'p.price DESC,p.id ASC';
  if (filters.sort === 'new') order = 'p.is_new DESC,p.id DESC';
  if (filters.sort === 'bestseller') order = 'p.is_bestseller DESC,p.id ASC';

  const pagination = filters.limit || filters.page ? ' LIMIT ? OFFSET ?' : '';
  if (pagination)
    params.push(
      Number(filters.limit || 24),
      (Number(filters.page || 1) - 1) * Number(filters.limit || 24),
    );
  const [rows] = await pool.execute(
    `SELECT p.*,c.name AS category,c.slug AS category_slug,
    s.name AS subcategory,s.slug AS subcategory_slug
    FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
    WHERE ${conditions.join(' AND ')} ORDER BY ${order}${pagination}`,
    params,
  );

  return hydrateProducts(rows);
}

async function getProduct(identifier, admin = false) {
  const [rows] = await pool.execute(
    `SELECT p.*,c.name AS category,c.slug AS category_slug,
    s.name AS subcategory,s.slug AS subcategory_slug
    FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
    WHERE ${admin ? 'p.id=?' : `p.is_active=TRUE AND ${customerProductFilter()} AND c.is_active=TRUE AND (s.id IS NULL OR s.is_active=TRUE) AND (p.slug=? OR p.id=?)`} LIMIT 1`,
    admin ? [identifier] : [identifier, /^\d+$/.test(identifier) ? identifier : 0],
  );
  return (await hydrateProducts(rows, admin))[0] || null;
}

async function hydrateProducts(rows, admin = false) {
  if (!rows.length) return [];
  const products = new Map(rows.map((row) => [row.id, { images: [], variants: [], concerns: [] }]));
  const ids = [...products.keys()];
  const placeholders = ids.map(() => '?').join(',');
  const queries = [
    [
      'images',
      `SELECT product_id,url,alt_text FROM product_images WHERE product_id IN (${placeholders}) AND NULLIF(TRIM(url),'') IS NOT NULL ORDER BY sort_order,id`,
    ],
    [
      'variants',
      `SELECT product_id,code AS id,name,label,price_delta,available FROM product_variants WHERE product_id IN (${placeholders}) ORDER BY sort_order,id`,
    ],
    [
      'concerns',
      `SELECT pc.product_id,co.name FROM product_concerns pc JOIN concerns co ON co.id=pc.concern_id WHERE pc.product_id IN (${placeholders}) ORDER BY co.id`,
    ],
  ];
  await Promise.all(
    queries.map(async ([key, sql]) => {
      const [children] = await pool.execute(sql, ids);
      for (const child of children) products.get(child.product_id)[key].push(child);
    }),
  );
  return Promise.all(
    rows.map(async (row) => {
      const children = products.get(row.id);
      const images = await Promise.all(
        children.images.map(async (image) => ({
          ...image,
          url: await availableImage(image.url),
        })),
      );
      return mapProduct(
        row,
        children,
        images.filter((image) => image.url),
        admin,
      );
    }),
  );
}

function mapProduct(row, { images, variants, concerns }, availableImages, admin) {
  return {
    ...(admin && {
      categoryId: row.category_id,
      subcategoryId: row.subcategory_id,
      isActive: Boolean(row.is_active),
      isApproved: Boolean(row.is_approved),
      isDemo: Boolean(row.is_demo),
      isBestseller: Boolean(row.is_bestseller),
      images: images.map(({ url, alt_text }) => ({ url, altText: alt_text })),
    }),
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    subcategory: row.subcategory,
    price: row.price,
    originalPrice: row.original_price ?? undefined,
    description: row.description,
    ingredients: row.ingredients || undefined,
    usage: row.usage || undefined,
    image: availableImages[0]?.url ?? null,
    gallery: availableImages.map((image) => image.url),
    badge: row.badge || undefined,
    rating: row.rating,
    reviewCount: row.review_count,
    stock: row.stock,
    variants: variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      label: variant.label,
      priceDelta: variant.price_delta || undefined,
      available: Boolean(variant.available && (admin || row.stock > 0)),
    })),
    concerns: concerns.map((concern) => concern.name),
    isFeatured: Boolean(row.is_featured),
    isNew: Boolean(row.is_new),
  };
}

async function getBanners() {
  const [rows] = await pool.execute(
    "SELECT id,title,subtitle,NULLIF(TRIM(image),'') AS image,link_url AS linkUrl,sort_order AS sortOrder FROM homepage_banners WHERE is_active=TRUE ORDER BY sort_order,id",
  );
  return Promise.all(rows.map(async (row) => ({ ...row, image: await availableImage(row.image) })));
}

module.exports = {
  getCategories,
  getConcerns,
  getProducts,
  getProduct,
  getBanners,
  hydrateProducts,
};
