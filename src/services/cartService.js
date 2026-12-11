const { pool } = require('../config/database');
const { transaction, fail } = require('./transaction');
const { availableImage } = require('./imageStorage');
const { customerProductFilter } = require('../config/catalogMode');

async function getCartIdentity(userId, sessionKey, connection = pool) {
  if (userId) {
    const [result] = await connection.execute(
      'INSERT INTO carts(user_id) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
      [userId],
    );
    return result.insertId;
  }
  if (!sessionKey) throw Object.assign(new Error('Session key is required'), { statusCode: 400 });
  if (typeof sessionKey !== 'string' || sessionKey.length > 100)
    throw Object.assign(new Error('Invalid session key'), { statusCode: 400 });
  const [result] = await connection.execute(
    'INSERT INTO carts(session_key) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
    [sessionKey],
  );
  return result.insertId;
}

async function getCart(userId, sessionKey) {
  const cartId = await getCartIdentity(userId, sessionKey);
  const [items] = await pool.execute(
    `SELECT ci.quantity,p.id AS productId,p.name AS productName,p.slug,p.description,p.price,p.original_price AS originalPrice,p.stock,p.rating,p.review_count AS reviewCount,p.badge,p.is_featured AS isFeatured,p.is_new AS isNew,c.name AS category,s.name AS subcategory,
    pv.id AS variantId,pv.code AS variantCode,pv.name AS variantName,pv.label AS variantLabel,pv.price_delta AS variantPriceDelta,(pv.available AND p.is_active AND c.is_active AND (s.id IS NULL OR s.is_active) AND p.stock>0) AS variantAvailable,
    (SELECT url FROM product_images pi WHERE pi.product_id=p.id AND NULLIF(TRIM(pi.url),'') IS NOT NULL ORDER BY pi.sort_order,pi.id LIMIT 1) AS image
    FROM cart_items ci JOIN products p ON p.id=ci.product_id JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id JOIN product_variants pv ON pv.id=ci.variant_id
    WHERE ci.cart_id=? AND p.is_active=TRUE AND ${customerProductFilter()}`,
    [cartId],
  );
  const mappedItems = await Promise.all(
    items.map(async (row) => mapCartItem({ ...row, image: await availableImage(row.image) })),
  );
  return {
    cartId,
    items: mappedItems,
    itemCount: mappedItems.reduce((total, item) => total + item.quantity, 0),
    subtotal:
      mappedItems.reduce((total, item) => total + Math.round(item.lineTotal * 100), 0) / 100,
  };
}

function mapCartItem(row) {
  const productPrice = Number(row.price);
  const variantDelta = Number(row.variantPriceDelta || 0);
  return {
    product: {
      id: row.productId,
      slug: row.slug,
      name: row.productName,
      category: row.category,
      subcategory: row.subcategory || '',
      price: productPrice,
      originalPrice: row.originalPrice || undefined,
      description: row.description,
      image: row.image,
      gallery: row.image ? [row.image] : [],
      rating: row.rating,
      reviewCount: row.reviewCount,
      stock: row.stock,
      variants: [],
      concerns: [],
      badge: row.badge || undefined,
      isFeatured: Boolean(row.isFeatured),
      isNew: Boolean(row.isNew),
    },
    variant: {
      id: row.variantCode,
      name: row.variantName,
      label: row.variantLabel,
      priceDelta: variantDelta || undefined,
      available: Boolean(row.variantAvailable),
    },
    quantity: Number(row.quantity),
    lineTotal: (Math.round((productPrice + variantDelta) * 100) * Number(row.quantity)) / 100,
  };
}

async function writeItem(userId, sessionKey, data, increment) {
  await transaction(async (connection) => {
    const cartId = await getCartIdentity(userId, sessionKey, connection);
    const [[variant]] = await connection.execute(
      `SELECT pv.id,pv.available,p.stock FROM product_variants pv
      JOIN products p ON p.id=pv.product_id JOIN categories c ON c.id=p.category_id
      LEFT JOIN subcategories s ON s.id=p.subcategory_id
      WHERE pv.code=? AND pv.product_id=? AND p.is_active=TRUE AND ${customerProductFilter()} AND c.is_active=TRUE AND (s.id IS NULL OR s.is_active=TRUE) FOR UPDATE`,
      [data.variantId, data.productId],
    );
    if (!variant?.available) fail(422, 'Variant is unavailable');
    await setQuantity(
      connection,
      cartId,
      data.productId,
      variant.id,
      Number(data.quantity),
      variant.stock,
      increment,
    );
  });
  return getCart(userId, sessionKey);
}

async function setQuantity(connection, cartId, productId, variantId, quantity, stock, increment) {
  if (!Number.isSafeInteger(quantity) || quantity < 1)
    fail(422, 'Quantity must be a positive integer');
  const [existing] = await connection.execute(
    'SELECT variant_id,quantity FROM cart_items WHERE cart_id=? AND product_id=? FOR UPDATE',
    [cartId, productId],
  );
  const current = existing.find((item) => item.variant_id === variantId)?.quantity || 0;
  const requested = increment ? current + quantity : quantity;
  const total = existing.reduce((sum, item) => sum + item.quantity, 0) - current + requested;
  if (total > stock) fail(409, 'Requested quantity exceeds available stock across variants');
  await connection.execute(
    `INSERT INTO cart_items(cart_id,product_id,variant_id,quantity)
    VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE quantity=?`,
    [cartId, productId, variantId, requested, requested],
  );
}

const addItem = (userId, sessionKey, data) => writeItem(userId, sessionKey, data, true);
const setItem = (userId, sessionKey, data) => writeItem(userId, sessionKey, data, false);

async function changeItem(userId, sessionKey, data) {
  if (Number(data.quantity) === 0) return removeItem(userId, sessionKey, data);
  return setItem(userId, sessionKey, data);
}

async function removeItem(userId, sessionKey, data) {
  await transaction(async (connection) => {
    const cartId = await getCartIdentity(userId, sessionKey, connection);
    await connection.execute(
      'DELETE ci FROM cart_items ci JOIN product_variants pv ON pv.id=ci.variant_id WHERE ci.cart_id=? AND ci.product_id=? AND pv.code=?',
      [cartId, data.productId, data.variantId],
    );
  });
  return getCart(userId, sessionKey);
}

async function clear(userId, sessionKey) {
  await transaction(async (connection) => {
    const cartId = await getCartIdentity(userId, sessionKey, connection);
    await connection.execute('DELETE FROM cart_items WHERE cart_id=?', [cartId]);
  });
}

async function mergeGuestCart(userId, sessionKey) {
  if (!userId) fail(401, 'Authentication required');
  if (!sessionKey || typeof sessionKey !== 'string' || sessionKey.length > 100)
    fail(400, 'A valid guest session key is required');
  await transaction(async (connection) => {
    const userCartId = await getCartIdentity(userId, null, connection);
    const [[guest]] = await connection.execute(
      'SELECT id FROM carts WHERE session_key=? AND user_id IS NULL FOR UPDATE',
      [sessionKey],
    );
    if (!guest) return;
    const [items] = await connection.execute(
      `SELECT ci.product_id AS productId,ci.variant_id AS variantId,ci.quantity,p.stock,
      (p.is_active AND c.is_active AND (s.id IS NULL OR s.is_active) AND pv.available) AS available
      FROM cart_items ci JOIN products p ON p.id=ci.product_id JOIN product_variants pv ON pv.id=ci.variant_id
      JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
      WHERE ci.cart_id=? AND ${customerProductFilter()} ORDER BY ci.product_id,ci.variant_id FOR UPDATE`,
      [guest.id],
    );
    for (const item of items) {
      if (!item.available)
        fail(409, 'Guest cart includes an unavailable item; update the guest cart before merging');
      await setQuantity(
        connection,
        userCartId,
        item.productId,
        item.variantId,
        item.quantity,
        item.stock,
        true,
      );
    }
    await connection.execute(
      `DELETE ci FROM cart_items ci JOIN products p ON p.id=ci.product_id WHERE ci.cart_id=? AND ${customerProductFilter()}`,
      [guest.id],
    );
    await connection.execute(
      'DELETE FROM carts WHERE id=? AND NOT EXISTS (SELECT 1 FROM cart_items WHERE cart_id=?)',
      [guest.id, guest.id],
    );
  });
  return getCart(userId, null);
}

module.exports = {
  getCart,
  addItem,
  setItem,
  changeItem,
  removeItem,
  clear,
  mergeGuestCart,
  getCartIdentity,
};
