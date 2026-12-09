const crypto = require('crypto');
const { pool } = require('../config/database');

async function getSetting(key, fallback) {
  const [rows] = await pool.execute('SELECT setting_value FROM store_settings WHERE setting_key=? LIMIT 1',[key]);
  return rows[0]?.setting_value || fallback;
}

function buildWhatsAppMessage(order, items) {
  const lines = items.map((item) => `- ${item.name} (${item.variantName}) x ${item.quantity}: INR ${item.lineTotal}`);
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

async function createOrder(userId, data) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (!data.items?.length) {
      throw Object.assign(new Error('At least one order item is required'),{statusCode:422});
    }

    const requested = new Map();
    for (const item of data.items) {
      const key = `${item.productId}:${item.variantId}`;
      requested.set(key, { ...item, quantity: Number(item.quantity) + Number(requested.get(key)?.quantity || 0) });
    }
    const items=[];
    const productQuantities=new Map();
    const productStocks=new Map();
    for (const item of requested.values()) {
      const [rows] = await connection.execute(`SELECT p.id AS productId,p.name,p.price,p.stock,pv.id AS variantId,pv.label,pv.price_delta AS priceDelta,pv.available
        FROM products p JOIN product_variants pv ON pv.product_id=p.id WHERE p.id=? AND pv.code=? AND p.is_active=TRUE FOR UPDATE`,[item.productId,item.variantId]);
      const row=rows[0];
      if (!row || !row.available) throw Object.assign(new Error('An order item is unavailable'),{statusCode:422});
      const quantity=Number(item.quantity);
      const unitPrice=Number(row.price)+Number(row.priceDelta||0);
      productStocks.set(Number(row.productId), Number(row.stock));
      productQuantities.set(Number(row.productId), Number(productQuantities.get(Number(row.productId)) || 0) + quantity);
      items.push({productId:row.productId,variantId:row.variantId,name:row.name,variantName:row.label,unitPrice,quantity,lineTotal:unitPrice*quantity});
    }
    for (const [productId, quantity] of productQuantities) {
      if (quantity > productStocks.get(productId)) throw Object.assign(new Error('Requested quantity exceeds available stock'),{statusCode:409});
    }

    const subtotal=items.reduce((sum,item)=>sum+item.lineTotal,0);
    const deliveryCharge=Number(await getSetting('delivery_charge','49'));
    const freeMinimum=Number(await getSetting('free_delivery_minimum','799'));
    const appliedDelivery=subtotal>=freeMinimum?0:deliveryCharge;
    const total=subtotal+appliedDelivery;
    const orderNumber=`VB-${Date.now().toString().slice(-8)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const orderDetails={orderNumber,subtotal,deliveryCharge:appliedDelivery,total,fullName:data.fullName,phone:data.phone,email:data.email||null,address:data.address,city:data.city,state:data.state,pinCode:data.pinCode};
    const message=buildWhatsAppMessage(orderDetails,items);
    const whatsappNumber=String(await getSetting('whatsapp_number',process.env.WHATSAPP_NUMBER||'')).replace(/\D/g,'');
    const whatsappUrl=whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(message)}` : `https://wa.me/?text=${encodeURIComponent(message)}`;

    const [order] = await connection.execute(`INSERT INTO orders(order_number,user_id,status,full_name,phone,email,address_line,city,state,pin_code,subtotal,delivery_charge,total,whatsapp_url)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[orderNumber,userId||null,'received',data.fullName,data.phone,data.email||null,data.address,data.city,data.state,data.pinCode,subtotal,appliedDelivery,total,whatsappUrl]);

    for (const item of items) {
      await connection.execute('INSERT INTO order_items(order_id,product_id,variant_id,product_name,variant_name,unit_price,quantity,line_total) VALUES (?,?,?,?,?,?,?,?)',[order.insertId,item.productId,item.variantId,item.name,item.variantName,item.unitPrice,item.quantity,item.lineTotal]);
    }
    for (const [productId, quantity] of productQuantities) {
      const [updated] = await connection.execute('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?',[quantity,productId,quantity]);
      if (!updated.affectedRows) throw Object.assign(new Error('Requested quantity exceeds available stock'),{statusCode:409});
    }

    await connection.commit();
    const result=await getOrder(order.insertId,userId);
    return {...result,whatsappUrl};
  } catch(error){await connection.rollback();throw error;} finally{connection.release();}
}

async function getOrder(orderId,userId) {
  let sql='SELECT * FROM orders WHERE id=?'; const params=[orderId];
  if (userId) {sql+=' AND user_id=?';params.push(userId);}
  const [orders]=await pool.execute(sql,params);
  if(!orders[0]) return null;
  const [items]=await pool.execute('SELECT product_id AS productId,variant_id AS variantId,product_name AS productName,variant_name AS variantName,unit_price AS unitPrice,quantity,line_total AS lineTotal FROM order_items WHERE order_id=?',[orderId]);
  const row=orders[0];
  return {id:row.id,orderNumber:row.order_number,status:row.status,fullName:row.full_name,phone:row.phone,email:row.email,address:row.address_line,city:row.city,state:row.state,pinCode:row.pin_code,subtotal:Number(row.subtotal),deliveryCharge:Number(row.delivery_charge),total:Number(row.total),whatsappUrl:row.whatsapp_url,createdAt:row.created_at,items:items.map((item)=>({...item,unitPrice:Number(item.unitPrice),lineTotal:Number(item.lineTotal),quantity:Number(item.quantity)}))};
}

async function history(userId) {
  const [orders]=await pool.execute('SELECT id,order_number AS orderNumber,status,subtotal,delivery_charge AS deliveryCharge,total,created_at AS createdAt FROM orders WHERE user_id=? ORDER BY created_at DESC',[userId]);
  return Promise.all(orders.map(async(order)=>({...order,items:(await pool.execute('SELECT product_name AS productName,variant_name AS variantName,unit_price AS unitPrice,quantity,line_total AS lineTotal FROM order_items WHERE order_id=?',[order.id]))[0]})));
}

async function listAll() {
  const [orders]=await pool.execute('SELECT id,order_number AS orderNumber,user_id AS userId,status,full_name AS fullName,phone,total,created_at AS createdAt FROM orders ORDER BY created_at DESC LIMIT 500');
  return orders;
}

module.exports={createOrder,getOrder,history,listAll,buildWhatsAppMessage};
