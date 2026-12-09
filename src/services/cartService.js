const { pool } = require('../config/database');

async function getCartIdentity(userId, sessionKey) {
  if (userId) {
    const [result] = await pool.execute('INSERT INTO carts(user_id) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', [userId]);
    return result.insertId;
  }
  if (!sessionKey) throw Object.assign(new Error('Session key is required'), { statusCode: 400 });
  if (typeof sessionKey !== 'string' || sessionKey.length > 100) throw Object.assign(new Error('Invalid session key'), { statusCode: 400 });
  const [result] = await pool.execute('INSERT INTO carts(session_key) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)', [sessionKey]);
  return result.insertId;
}

async function getCart(userId, sessionKey) {
  const cartId = await getCartIdentity(userId, sessionKey);
  const [items] = await pool.execute(`SELECT ci.quantity,p.id AS productId,p.name AS productName,p.slug,p.description,p.price,p.original_price AS originalPrice,p.stock,p.rating,p.review_count AS reviewCount,p.badge,p.is_featured AS isFeatured,p.is_new AS isNew,c.name AS category,s.name AS subcategory,
    pv.id AS variantId,pv.code AS variantCode,pv.name AS variantName,pv.label AS variantLabel,pv.price_delta AS variantPriceDelta,pv.available AS variantAvailable,
    (SELECT url FROM product_images pi WHERE pi.product_id=p.id ORDER BY pi.sort_order,pi.id LIMIT 1) AS image
    FROM cart_items ci JOIN products p ON p.id=ci.product_id JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id JOIN product_variants pv ON pv.id=ci.variant_id
    WHERE ci.cart_id=?`, [cartId]);
  const mappedItems = items.map(mapCartItem);
  return {
    cartId,
    items: mappedItems,
    itemCount: mappedItems.reduce((total, item) => total + item.quantity, 0),
    subtotal: mappedItems.reduce((total, item) => total + item.lineTotal, 0),
  };
}

function mapCartItem(row) {
  const productPrice = Number(row.price);
  const variantDelta = Number(row.variantPriceDelta || 0);
  return { product:{id:row.productId,slug:row.slug,name:row.productName,category:row.category,subcategory:row.subcategory||'',price:productPrice,originalPrice:row.originalPrice||undefined,description:row.description,image:row.image,gallery:row.image?[row.image]:[],rating:row.rating,reviewCount:row.reviewCount,stock:row.stock,variants:[],concerns:[],badge:row.badge||undefined,isFeatured:Boolean(row.isFeatured),isNew:Boolean(row.isNew)}, variant:{id:row.variantCode,name:row.variantName,label:row.variantLabel,priceDelta:variantDelta||undefined,available:Boolean(row.variantAvailable)}, quantity:Number(row.quantity), lineTotal:(productPrice+variantDelta)*Number(row.quantity) };
}

async function writeItem(userId, sessionKey, data, increment) {
  const cartId = await getCartIdentity(userId, sessionKey);
  const [variants] = await pool.execute('SELECT pv.id,pv.available,p.stock FROM product_variants pv JOIN products p ON p.id=pv.product_id WHERE pv.code=? AND pv.product_id=? AND p.is_active=TRUE LIMIT 1',[data.variantId,data.productId]);
  const variant = variants[0];
  if (!variant || !variant.available) throw Object.assign(new Error('Variant is unavailable'), { statusCode: 422 });
  if (Number(data.quantity) > variant.stock) throw Object.assign(new Error('Requested quantity exceeds available stock'), { statusCode: 409 });
  if (variant.stock < 1) throw Object.assign(new Error('Product is out of stock'), { statusCode: 409 });
  if (increment) {
    await pool.execute(`INSERT INTO cart_items(cart_id,product_id,variant_id,quantity) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE quantity=LEAST(quantity + ?, ?)`, [cartId,data.productId,variant.id,Number(data.quantity),Number(data.quantity),Number(variant.stock)]);
  } else {
    await pool.execute(`INSERT INTO cart_items(cart_id,product_id,variant_id,quantity) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE quantity=VALUES(quantity)`, [cartId,data.productId,variant.id,Number(data.quantity)]);
  }
  return getCart(userId,sessionKey);
}

async function addItem(userId, sessionKey, data) { return writeItem(userId, sessionKey, data, true); }
async function setItem(userId, sessionKey, data) { return writeItem(userId, sessionKey, data, false); }

async function changeItem(userId, sessionKey, data) {
  if (Number(data.quantity) <= 0) return removeItem(userId,sessionKey,data);
  return setItem(userId,sessionKey,data);
}

async function removeItem(userId, sessionKey, data) {
  const cartId = await getCartIdentity(userId,sessionKey);
  await pool.execute('DELETE ci FROM cart_items ci JOIN product_variants pv ON pv.id=ci.variant_id WHERE ci.cart_id=? AND ci.product_id=? AND pv.code=?',[cartId,data.productId,data.variantId]);
  return getCart(userId,sessionKey);
}

async function clear(userId,sessionKey) {
  const cartId=await getCartIdentity(userId,sessionKey);
  await pool.execute('DELETE FROM cart_items WHERE cart_id=?',[cartId]);
}

async function mergeGuestCart(userId,sessionKey) {
  if (!userId) throw Object.assign(new Error('Authentication required'), { statusCode:401 });
  if (!sessionKey || typeof sessionKey !== 'string' || sessionKey.length > 100) {
    throw Object.assign(new Error('A valid guest session key is required'), { statusCode:400 });
  }
  const connection=await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [userCarts]=await connection.execute('SELECT id FROM carts WHERE user_id=? FOR UPDATE',[userId]);
    let userCartId=userCarts[0]?.id;
    if (!userCartId) {
      const [created]=await connection.execute('INSERT INTO carts(user_id) VALUES (?)',[userId]);
      userCartId=created.insertId;
    }
    const [guestCarts]=await connection.execute('SELECT id FROM carts WHERE session_key=? FOR UPDATE',[sessionKey]);
    const guestCartId=guestCarts[0]?.id;
    if (guestCartId) {
      const [items]=await connection.execute(`SELECT ci.product_id AS productId,ci.variant_id AS variantId,ci.quantity,p.stock
        FROM cart_items ci JOIN products p ON p.id=ci.product_id JOIN product_variants pv ON pv.id=ci.variant_id
        WHERE ci.cart_id=? AND p.is_active=TRUE AND pv.available=TRUE FOR UPDATE`,[guestCartId]);
      for (const item of items) {
        const quantity=Math.min(Number(item.quantity),Number(item.stock));
        if (quantity < 1) continue;
        await connection.execute(`INSERT INTO cart_items(cart_id,product_id,variant_id,quantity) VALUES (?,?,?,?)
          ON DUPLICATE KEY UPDATE quantity=LEAST(quantity+VALUES(quantity),?)`,[userCartId,item.productId,item.variantId,quantity,Number(item.stock)]);
      }
      await connection.execute('DELETE FROM carts WHERE id=?',[guestCartId]);
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getCart(userId,null);
}

module.exports={getCart,addItem,setItem,changeItem,removeItem,clear,mergeGuestCart};
