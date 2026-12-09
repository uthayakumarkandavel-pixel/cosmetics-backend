const { pool } = require('../config/database');

async function getCategories() {
  const [categories] = await pool.execute('SELECT c.id,c.name,c.slug,c.image FROM categories c WHERE c.is_active=TRUE ORDER BY c.sort_order,c.id');
  const [subcategories] = await pool.execute('SELECT category_id,name FROM subcategories ORDER BY sort_order,id');
  return categories.map((category) => ({
    name: category.name,
    slug: category.slug,
    image: category.image,
    subcategories: subcategories.filter((item) => item.category_id === category.id).map((item) => item.name),
  }));
}

async function getProducts(filters = {}) {
  const conditions = ['p.is_active=TRUE'];
  const params = [];
  if (filters.category) { conditions.push('c.name=?'); params.push(filters.category); }
  if (filters.subcategory) { conditions.push('s.name=?'); params.push(filters.subcategory); }
  if (filters.concern) { conditions.push('EXISTS (SELECT 1 FROM product_concerns pc JOIN concerns co ON co.id=pc.concern_id WHERE pc.product_id=p.id AND co.name=?)'); params.push(filters.concern); }
  if (filters.search) { conditions.push('(p.name LIKE ? OR p.description LIKE ? OR c.name LIKE ?)'); const term = `%${filters.search}%`; params.push(term, term, term); }
  if (filters.maxPrice) { conditions.push('p.price<=?'); params.push(Number(filters.maxPrice)); }

  let order = 'p.is_featured DESC,p.id ASC';
  if (filters.sort === 'price-low') order = 'p.price ASC';
  if (filters.sort === 'price-high') order = 'p.price DESC';
  if (filters.sort === 'new') order = 'p.is_new DESC,p.id DESC';
  if (filters.sort === 'bestseller') order = 'p.review_count DESC,p.id ASC';

  const [rows] = await pool.execute(`SELECT p.*,c.name AS category,c.slug AS category_slug,
    s.name AS subcategory,s.slug AS subcategory_slug
    FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
    WHERE ${conditions.join(' AND ')} ORDER BY ${order}`, params);

  return Promise.all(rows.map((row) => mapProduct(row)));
}

async function getProduct(identifier) {
  const [rows] = await pool.execute(`SELECT p.*,c.name AS category,c.slug AS category_slug,
    s.name AS subcategory,s.slug AS subcategory_slug
    FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
    WHERE p.is_active=TRUE AND (p.slug=? OR p.id=?) LIMIT 1`, [identifier, /^\d+$/.test(identifier) ? Number(identifier) : 0]);
  return rows[0] ? mapProduct(rows[0]) : null;
}

async function mapProduct(row) {
  const [images] = await pool.execute('SELECT url,alt_text FROM product_images WHERE product_id=? ORDER BY sort_order,id', [row.id]);
  const [variants] = await pool.execute('SELECT code AS id,name,label,price_delta,available FROM product_variants WHERE product_id=? ORDER BY sort_order,id', [row.id]);
  const [concerns] = await pool.execute('SELECT co.name FROM concerns co JOIN product_concerns pc ON pc.concern_id=co.id WHERE pc.product_id=?', [row.id]);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    subcategory: row.subcategory,
    price: row.price,
    originalPrice: row.original_price || undefined,
    description: row.description,
    ingredients: row.ingredients || undefined,
    usage: row.usage || undefined,
    image: images[0]?.url || '',
    gallery: images.map((image) => image.url),
    badge: row.badge || undefined,
    rating: row.rating,
    reviewCount: row.review_count,
    stock: row.stock,
    variants: variants.map((variant) => ({ id: variant.id, name: variant.name, label: variant.label, priceDelta: variant.price_delta || undefined, available: Boolean(variant.available) })),
    concerns: concerns.map((concern) => concern.name),
    isFeatured: Boolean(row.is_featured),
    isNew: Boolean(row.is_new),
  };
}

async function getBanners() {
  const [rows] = await pool.execute('SELECT id,title,subtitle,image,link_url AS linkUrl,sort_order AS sortOrder FROM homepage_banners WHERE is_active=TRUE ORDER BY sort_order,id');
  return rows;
}

module.exports = { getCategories, getProducts, getProduct, getBanners };
