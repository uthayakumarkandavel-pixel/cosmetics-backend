const crypto = require('crypto');
const { pool } = require('../config/database');
const { customerProductFilter } = require('../config/catalogMode');

const { readSettings } = require('./settingsService');
const { getCartIdentity } = require('./cartService');
const { transaction, fail } = require('./transaction');

const transitions = {
  received: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};
const statuses = Object.keys(transitions);

function buildWhatsAppMessage(order, items) {
  const lines = items.map(
    (item) => `- ${item.name} (${item.variantName}) x ${item.quantity}: INR ${item.lineTotal}`,
  );
  return [
    `Order request ${order.orderNumber}`,
    ...lines,
    `Subtotal: INR ${order.subtotal}`,
    `Delivery: ${order.deliveryCharge === 0 ? 'Free' : `INR ${order.deliveryCharge}`}`,
    `Total: INR ${order.total}`,
    `Name: ${order.fullName}`,
    `Phone: ${order.phone}`,
    `Email: ${order.email || 'Not provided'}`,
    `Address: ${order.address}, ${order.city}, ${order.state} - ${order.pinCode}`,
    'Please share payment instructions. This order request is not paid or confirmed.',
  ].join('\n');
}

async function createOrder(userId, data, { sessionKey, idempotencyKey } = {}) {
  const requestKey = idempotencyKey
    ? crypto
        .createHash('sha256')
        .update(
          JSON.stringify([userId || null, userId ? null : sessionKey || null, idempotencyKey]),
        )
        .digest('hex')
    : null;
  const orderNumber = `VB-${Date.now().toString().slice(-8)}-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
  const requested = new Map();
  for (const item of data.items || []) {
    const quantity = Number(item.quantity);
    if (!Number.isSafeInteger(quantity) || quantity < 1)
      fail(422, 'Quantity must be a positive integer');
    const key = `${Number(item.productId)}:${item.variantId.toLowerCase()}`;
    requested.set(key, { ...item, quantity: quantity + (requested.get(key)?.quantity || 0) });
  }
  if (!requested.size) fail(422, 'At least one order item is required');
  try {
    return await transaction(async (connection) => {
      const settings = await readSettings(connection);
      const number = settings.whatsappNumber.replace(/^\+/, '');
      if (!/^[1-9]\d{7,14}$/.test(number))
        fail(
          503,
          'Checkout is unavailable because the store WhatsApp number is not configured correctly.',
        );

      const cartId =
        userId || sessionKey ? await getCartIdentity(userId, sessionKey, connection) : null;
      const [order] = await connection.execute(
        `INSERT INTO orders(order_number,user_id,full_name,phone,email,address_line,city,state,pin_code,subtotal,total,request_key)
        VALUES (?,?,?,?,?,?,?,?,?,0,0,?)`,
        [
          orderNumber,
          userId || null,
          data.fullName,
          data.phone,
          data.email || null,
          data.address,
          data.city,
          data.state,
          data.pinCode,
          requestKey,
        ],
      );
      const items = [];
      const remaining = new Map();
      const sorted = [...requested.values()].sort(
        (a, b) => Number(a.productId) - Number(b.productId),
      );
      for (const item of sorted) {
        const [[row]] = await connection.execute(
          `SELECT p.id AS productId,p.name,p.price,p.stock,pv.id AS variantId,pv.label,pv.price_delta AS priceDelta,pv.available
          FROM products p JOIN product_variants pv ON pv.product_id=p.id JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id
          WHERE p.id=? AND pv.code=? AND p.is_active=TRUE AND ${customerProductFilter()} AND c.is_active=TRUE AND (s.id IS NULL OR s.is_active=TRUE) FOR UPDATE`,
          [item.productId, item.variantId],
        );
        if (!row?.available) fail(422, 'An order item is unavailable');
        const stock = (remaining.get(row.productId) ?? row.stock) - item.quantity;
        if (stock < 0) fail(409, 'Requested quantity exceeds available stock');
        remaining.set(row.productId, stock);
        const cents = Math.round(row.price * 100) + Math.round(row.priceDelta * 100);
        items.push({
          productId: row.productId,
          variantId: row.variantId,
          name: row.name,
          variantName: row.label,
          unitPrice: cents / 100,
          quantity: item.quantity,
          lineTotal: (cents * item.quantity) / 100,
        });
      }

      const subtotalCents = items.reduce((sum, item) => sum + Math.round(item.lineTotal * 100), 0);
      const deliveryCents =
        subtotalCents >= Math.round(settings.freeDeliveryMinimum * 100)
          ? 0
          : Math.round(settings.deliveryCharge * 100);
      const totalCents = subtotalCents + deliveryCents;
      if (!Number.isSafeInteger(totalCents) || totalCents > 9999999999 || totalCents < 0)
        fail(422, 'Order total is outside the supported range');
      const subtotal = subtotalCents / 100;
      const deliveryCharge = deliveryCents / 100;
      const total = totalCents / 100;
      const message = buildWhatsAppMessage(
        { ...data, orderNumber, subtotal, deliveryCharge, total },
        items,
      );
      const whatsappUrl = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
      await connection.execute(
        'UPDATE orders SET subtotal=?,delivery_charge=?,total=?,whatsapp_url=? WHERE id=?',
        [subtotal, deliveryCharge, total, whatsappUrl, order.insertId],
      );

      for (const item of items) {
        await connection.execute(
          'INSERT INTO order_items(order_id,product_id,variant_id,product_name,variant_name,unit_price,quantity,line_total) VALUES (?,?,?,?,?,?,?,?)',
          [
            order.insertId,
            item.productId,
            item.variantId,
            item.name,
            item.variantName,
            item.unitPrice,
            item.quantity,
            item.lineTotal,
          ],
        );
        if (cartId) {
          await connection.execute(
            'DELETE FROM cart_items WHERE cart_id=? AND product_id=? AND variant_id=? AND quantity<=?',
            [cartId, item.productId, item.variantId, item.quantity],
          );
          await connection.execute(
            'UPDATE cart_items SET quantity=quantity-? WHERE cart_id=? AND product_id=? AND variant_id=?',
            [item.quantity, cartId, item.productId, item.variantId],
          );
        }
      }
      for (const [productId, stock] of remaining) {
        await connection.execute('UPDATE products SET stock=? WHERE id=?', [stock, productId]);
      }
      return getOrder(order.insertId, userId, connection);
    });
  } catch (error) {
    if (requestKey && error.code === 'ER_DUP_ENTRY') {
      const [[existing]] = await pool.execute('SELECT id FROM orders WHERE request_key=?', [
        requestKey,
      ]);
      if (existing) return getOrder(existing.id, userId);
    }
    throw error;
  }
}

async function getOrder(orderId, userId, connection = pool) {
  let sql = 'SELECT * FROM orders WHERE id=?';
  const params = [orderId];
  if (userId) {
    sql += ' AND user_id=?';
    params.push(userId);
  }
  const [orders] = await connection.execute(sql, params);
  if (!orders[0]) return null;
  const [items] = await connection.execute(
    'SELECT product_id AS productId,variant_id AS variantId,product_name AS productName,variant_name AS variantName,unit_price AS unitPrice,quantity,line_total AS lineTotal FROM order_items WHERE order_id=?',
    [orderId],
  );
  const row = orders[0];
  return {
    id: row.id,
    orderNumber: row.order_number,
    status: row.status,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    address: row.address_line,
    city: row.city,
    state: row.state,
    pinCode: row.pin_code,
    subtotal: Number(row.subtotal),
    deliveryCharge: Number(row.delivery_charge),
    total: Number(row.total),
    whatsappUrl: row.whatsapp_url,
    createdAt: row.created_at,
    items: items.map((item) => ({
      ...item,
      unitPrice: Number(item.unitPrice),
      lineTotal: Number(item.lineTotal),
      quantity: Number(item.quantity),
    })),
  };
}

async function history(userId) {
  const [orders] = await pool.execute(
    'SELECT id,order_number AS orderNumber,status,subtotal,delivery_charge AS deliveryCharge,total,created_at AS createdAt FROM orders WHERE user_id=? ORDER BY created_at DESC,id DESC',
    [userId],
  );
  const [items] = await pool.execute(
    `SELECT oi.order_id,oi.product_name AS productName,oi.variant_name AS variantName,oi.unit_price AS unitPrice,oi.quantity,oi.line_total AS lineTotal
    FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.user_id=? ORDER BY oi.id`,
    [userId],
  );
  const indexed = new Map(orders.map((order) => [order.id, { ...order, items: [] }]));
  for (const { order_id, ...item } of items) indexed.get(order_id)?.items.push(item);
  return [...indexed.values()];
}

async function listAll({ search, status, userId, page = 1, limit = 500 } = {}) {
  const conditions = [];
  const values = [];
  if (status) {
    conditions.push('status=?');
    values.push(status);
  }
  if (userId) {
    conditions.push('user_id=?');
    values.push(userId);
  }
  if (search) {
    const term = `%${search}%`;
    conditions.push('(order_number LIKE ? OR full_name LIKE ? OR phone LIKE ?)');
    values.push(term, term, term);
  }
  values.push(Number(limit), (Number(page) - 1) * Number(limit));
  const [orders] = await pool.execute(
    `SELECT id,order_number AS orderNumber,user_id AS userId,status,full_name AS fullName,phone,total,created_at AS createdAt
    FROM orders ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
    values,
  );
  return orders;
}

async function updateStatus(id, status) {
  return transaction(async (connection) => {
    const [[order]] = await connection.execute('SELECT status FROM orders WHERE id=? FOR UPDATE', [
      id,
    ]);
    if (!order) fail(404, 'Order not found');
    if (order.status === status) return getOrder(id, null, connection);
    if (!transitions[order.status].includes(status)) fail(409, 'Invalid order status transition');
    if (status === 'cancelled') {
      const [items] = await connection.execute(
        'SELECT product_id,SUM(quantity) AS quantity FROM order_items WHERE order_id=? AND product_id IS NOT NULL GROUP BY product_id ORDER BY product_id',
        [id],
      );
      for (const item of items)
        await connection.execute('UPDATE products SET stock=stock+? WHERE id=?', [
          item.quantity,
          item.product_id,
        ]);
    }
    await connection.execute('UPDATE orders SET status=? WHERE id=?', [status, id]);
    return getOrder(id, null, connection);
  });
}

module.exports = {
  createOrder,
  getOrder,
  history,
  listAll,
  updateStatus,
  statuses,
  buildWhatsAppMessage,
};
