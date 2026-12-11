const { pool } = require('../config/database');
const { transaction, fail } = require('./transaction');
const { hydrateProducts } = require('./catalogService');
const { findAsset, managedFilename } = require('./imageStorage');

async function validateCategory(connection, categoryId, subcategoryId) {
  const [categories] = await connection.execute('SELECT id FROM categories WHERE id=? LIMIT 1', [
    categoryId,
  ]);
  if (!categories[0]) throw Object.assign(new Error('Category not found'), { statusCode: 404 });
  if (subcategoryId) {
    const [subcategories] = await connection.execute(
      'SELECT id FROM subcategories WHERE id=? AND category_id=? LIMIT 1',
      [subcategoryId, categoryId],
    );
    if (!subcategories[0])
      throw Object.assign(new Error('Subcategory does not belong to the selected category'), {
        statusCode: 422,
      });
  }
}

const productFields = {
  categoryId: 'category_id',
  subcategoryId: 'subcategory_id',
  name: 'name',
  slug: 'slug',
  description: 'description',
  ingredients: 'ingredients',
  usage: 'usage',
  price: 'price',
  originalPrice: 'original_price',
  stock: 'stock',
  rating: 'rating',
  reviewCount: 'review_count',
  badge: 'badge',
  isFeatured: 'is_featured',
  isNew: 'is_new',
  isActive: 'is_active',
  isApproved: 'is_approved',
  isBestseller: 'is_bestseller',
};
const categoryFields = {
  name: 'name',
  slug: 'slug',
  image: 'image',
  isActive: 'is_active',
  sortOrder: 'sort_order',
};
const subcategoryFields = {
  name: 'name',
  slug: 'slug',
  isActive: 'is_active',
  sortOrder: 'sort_order',
};
const bannerFields = {
  title: 'title',
  subtitle: 'subtitle',
  image: 'image',
  linkUrl: 'link_url',
  isActive: 'is_active',
  sortOrder: 'sort_order',
};

async function save(connection, table, fields, data, id, parentId) {
  const entries = Object.entries(fields).filter(([key]) => Object.hasOwn(data, key));
  const values = entries.map(([key]) => (key === 'subcategoryId' && !data[key] ? null : data[key]));
  if (!id) {
    if (parentId) {
      entries.push(['categoryId', 'category_id']);
      values.push(parentId);
    }
    const [result] = await connection.execute(
      `INSERT INTO ${table} (${entries.map(([, column]) => '`' + column + '`').join(',')}) VALUES (${entries.map(() => '?').join(',')})`,
      values,
    );
    return result.insertId;
  }
  if (!entries.length) fail(422, 'Provide at least one field to update');
  values.push(id);
  if (parentId) values.push(parentId);
  const [result] = await connection.execute(
    `UPDATE ${table} SET ${entries.map(([, column]) => '`' + column + '`=?').join(',')} WHERE id=?${parentId ? ' AND category_id=?' : ''}`,
    values,
  );
  if (!result.affectedRows) fail(404, 'Resource not found');
  return Number(id);
}

async function saveImages(connection, id, images) {
  const requested = [];
  for (const input of images) {
    const image = typeof input === 'string' ? { url: input } : input;
    const filename = managedFilename(image.url);
    if (filename === null) {
      requested.push({ ...image, assetId: null });
    } else {
      const asset = await findAsset(connection, filename);
      if (!asset) fail(422, 'Product image must reference an existing upload');
      requested.push({ ...image, url: `/uploads/${filename}`, assetId: asset.id });
    }
  }
  const urls = new Set(requested.map((image) => image.url));
  if (urls.size !== requested.length) fail(422, 'Product image URLs must be unique');

  const [existing] = await connection.execute(
    'SELECT id,url,alt_text FROM product_images WHERE product_id=? ORDER BY sort_order,id',
    [id],
  );
  const remaining = new Set(existing);
  const identities = new Map(
    existing.map((entry) => {
      const filename = entry.url ? managedFilename(entry.url) : null;
      return [entry, filename ? '/uploads/' + filename : entry.url];
    }),
  );
  for (const [index, image] of requested.entries()) {
    urls.delete(image.url);
    const matching = [...remaining].find((entry) => identities.get(entry) === image.url);
    const row = matching ?? [...remaining].find((entry) => !urls.has(identities.get(entry)));
    const altText = Object.hasOwn(image, 'altText')
      ? image.altText || null
      : (matching?.alt_text ?? null);
    if (row) {
      await connection.execute(
        'UPDATE product_images SET url=?,alt_text=?,sort_order=?,asset_id=? WHERE id=?',
        [image.url, altText, index, image.assetId, row.id],
      );
      remaining.delete(row);
    } else {
      await connection.execute(
        'INSERT INTO product_images(product_id,url,alt_text,sort_order,asset_id) VALUES (?,?,?,?,?)',
        [id, image.url, altText, index, image.assetId],
      );
    }
  }
  for (const row of remaining) {
    if (row.url !== null) {
      await connection.execute('UPDATE product_images SET url=NULL,asset_id=NULL WHERE id=?', [
        row.id,
      ]);
    }
  }
}

async function saveVariants(connection, id, variants) {
  await connection.execute('UPDATE product_variants SET available=FALSE WHERE product_id=?', [id]);
  for (const [index, variant] of variants.entries()) {
    const fields = [
      variant.name,
      variant.label,
      variant.priceDelta ?? 0,
      variant.available !== false,
      index,
    ];
    await connection.execute(
      `INSERT INTO product_variants(product_id,code,name,label,price_delta,available,sort_order)
      VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=?,label=?,price_delta=?,available=?,sort_order=?`,
      [id, variant.id, ...fields, ...fields],
    );
  }
}

async function saveProduct(data, id) {
  return transaction(async (connection) => {
    let productId = id;
    if (id) {
      const [[existing]] = await connection.execute(
        'SELECT category_id,subcategory_id FROM products WHERE id=? FOR UPDATE',
        [id],
      );
      if (!existing) fail(404, 'Product not found');
      const category = data.categoryId ?? existing.category_id;
      const subcategory = Object.hasOwn(data, 'subcategoryId')
        ? data.subcategoryId
        : existing.subcategory_id;
      await validateCategory(connection, category, subcategory);
      if (Object.keys(productFields).some((key) => Object.hasOwn(data, key)))
        await save(connection, 'products', productFields, data, id);
      else if (!data.images && !data.variants) fail(422, 'Provide at least one product field');
    } else {
      await validateCategory(connection, data.categoryId, data.subcategoryId);
      productId = await save(connection, 'products', productFields, data);
    }
    if (data.images) await saveImages(connection, productId, data.images);
    if (data.variants) await saveVariants(connection, productId, data.variants);
    return {
      ...Object.fromEntries(
        Object.entries(data).filter(
          ([key]) => Object.hasOwn(productFields, key) || key === 'images' || key === 'variants',
        ),
      ),
      id: Number(productId),
    };
  });
}

const createProduct = (data) => saveProduct(data);
const updateProduct = (id, data) => saveProduct(data, id);
const deleteProduct = (id) => save(pool, 'products', productFields, { isActive: false }, id);

async function listProducts({ page = 1, limit = 24, search } = {}) {
  const params = search ? [`%${search}%`, `%${search}%`] : [];
  const [rows] = await pool.execute(
    `SELECT p.*,c.name AS category,s.name AS subcategory
    FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
    ${search ? 'WHERE p.name LIKE ? OR p.slug LIKE ?' : ''} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, Number(limit), (Number(page) - 1) * Number(limit)],
  );
  return hydrateProducts(rows, true);
}

async function createCategory(data) {
  return transaction(async (connection) => {
    const id = await save(connection, 'categories', categoryFields, data);
    for (const sub of data.subcategories || []) {
      const name = (typeof sub === 'string' ? sub : sub.name).trim();
      const slug =
        sub.slug ||
        name
          .toLowerCase()
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
      if (!slug) fail(422, 'A subcategory slug is required');
      await save(
        connection,
        'subcategories',
        subcategoryFields,
        { ...(typeof sub === 'object' && sub), name, slug },
        null,
        id,
      );
    }
    return { ...data, id };
  });
}

async function listCategories() {
  const [categories] = await pool.execute(
    'SELECT id,name,slug,image,is_active AS isActive,sort_order AS sortOrder FROM categories ORDER BY sort_order,id',
  );
  const [subcategories] = await pool.execute(
    'SELECT id,category_id AS categoryId,name,slug,is_active AS isActive,sort_order AS sortOrder FROM subcategories ORDER BY sort_order,id',
  );
  const grouped = new Map(
    categories.map((category) => [
      category.id,
      { ...category, isActive: Boolean(category.isActive), subcategories: [] },
    ]),
  );
  for (const item of subcategories)
    grouped.get(item.categoryId).subcategories.push({ ...item, isActive: Boolean(item.isActive) });
  return [...grouped.values()];
}

async function updateCategory(id, data) {
  return { ...data, id: await save(pool, 'categories', categoryFields, data, id) };
}

async function updateConcernImage(id, image) {
  const [result] = await pool.execute('UPDATE concerns SET image=? WHERE id=?', [image, id]);
  if (!result.affectedRows) fail(404, 'Concern not found');
  return { id: Number(id), image };
}

async function saveSubcategory(categoryId, id, data) {
  return {
    ...data,
    id: await save(pool, 'subcategories', subcategoryFields, data, id, categoryId),
    categoryId: Number(categoryId),
  };
}

async function setBanner(data, id) {
  return { ...data, id: await save(pool, 'homepage_banners', bannerFields, data, id) };
}

async function listBanners() {
  const [rows] = await pool.execute(
    'SELECT id,title,subtitle,image,link_url AS linkUrl,sort_order AS sortOrder,is_active AS isActive FROM homepage_banners ORDER BY sort_order,id',
  );
  return rows.map((row) => ({ ...row, isActive: Boolean(row.isActive) }));
}

async function deleteBanner(id) {
  const [result] = await pool.execute('DELETE FROM homepage_banners WHERE id=?', [id]);
  if (!result.affectedRows) fail(404, 'Banner not found');
}

async function listExternalCatalogues(activeOnly = true) {
  const [rows] = await pool.execute(
    `SELECT id,name,url,is_active AS isActive,sort_order AS sortOrder FROM external_catalogues ${activeOnly ? 'WHERE is_active=TRUE' : ''} ORDER BY sort_order,id`,
  );
  return rows.map((row) => ({ ...row, isActive: Boolean(row.isActive) }));
}
async function createExternalCatalogue(data) {
  const [result] = await pool.execute(
    'INSERT INTO external_catalogues(name,url,is_active,sort_order) VALUES (?,?,?,?)',
    [data.name, data.url, data.isActive !== false, data.sortOrder || 0],
  );
  return { id: result.insertId, ...data, isActive: data.isActive !== false };
}
async function updateExternalCatalogue(id, data) {
  const [result] = await pool.execute(
    'UPDATE external_catalogues SET name=?,url=?,is_active=?,sort_order=? WHERE id=?',
    [data.name, data.url, data.isActive !== false, data.sortOrder || 0, id],
  );
  if (!result.affectedRows)
    throw Object.assign(new Error('External catalogue not found'), { statusCode: 404 });
  return { id: Number(id), ...data, isActive: data.isActive !== false };
}
async function deleteExternalCatalogue(id) {
  const [result] = await pool.execute('DELETE FROM external_catalogues WHERE id=?', [id]);
  if (!result.affectedRows)
    throw Object.assign(new Error('External catalogue not found'), { statusCode: 404 });
}

module.exports = {
  createProduct,
  updateProduct,
  deleteProduct,
  createCategory,
  setBanner,
  listExternalCatalogues,
  createExternalCatalogue,
  updateExternalCatalogue,
  deleteExternalCatalogue,
  listProducts,
  listCategories,
  updateCategory,
  updateConcernImage,
  saveSubcategory,
  listBanners,
  deleteBanner,
};
