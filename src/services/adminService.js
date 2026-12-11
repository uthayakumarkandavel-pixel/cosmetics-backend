const { pool } = require('../config/database');
const { fail } = require('./transaction');

const customerFields = 'id,name,email,phone,is_active AS isActive,created_at AS createdAt';
const asCustomer = (row) => ({ ...row, isActive: Boolean(row.isActive) });

async function customers({ page = 1, limit = 24, search }) {
  const term = `%${search}%`;
  const [rows] = await pool.execute(
    `SELECT ${customerFields} FROM users WHERE role='customer'
    ${search ? 'AND (name LIKE ? OR email LIKE ? OR phone LIKE ?)' : ''} ORDER BY id DESC LIMIT ? OFFSET ?`,
    [...(search ? [term, term, term] : []), Number(limit), (Number(page) - 1) * Number(limit)],
  );
  return rows.map(asCustomer);
}

async function customer(id) {
  const [[row]] = await pool.execute(
    `SELECT ${customerFields} FROM users WHERE id=? AND role='customer'`,
    [id],
  );
  if (!row) fail(404, 'Customer not found');
  return asCustomer(row);
}

async function setCustomerActive(id, isActive) {
  const [result] = await pool.execute(
    "UPDATE users SET is_active=? WHERE id=? AND role='customer'",
    [isActive, id],
  );
  if (!result.affectedRows) fail(404, 'Customer not found');
  return customer(id);
}

async function dashboard() {
  const [products, customers, orders, recent, low] = await Promise.all([
    pool.execute(
      'SELECT COUNT(*) AS total,COUNT(CASE WHEN is_active THEN 1 END) AS active FROM products',
    ),
    pool.execute("SELECT COUNT(*) AS total FROM users WHERE role='customer'"),
    pool.execute(
      'SELECT status,COUNT(*) AS count,SUM(total) AS orderValue FROM orders GROUP BY status',
    ),
    pool.execute(
      'SELECT id,order_number AS orderNumber,status,total,created_at AS createdAt FROM orders ORDER BY created_at DESC,id DESC LIMIT 10',
    ),
    pool.execute(
      'SELECT p.id,p.name,p.stock FROM products p JOIN categories c ON c.id=p.category_id LEFT JOIN subcategories s ON s.id=p.subcategory_id WHERE p.is_active=TRUE AND c.is_active=TRUE AND (s.id IS NULL OR s.is_active=TRUE) AND p.stock<=5 ORDER BY p.stock,p.id LIMIT 20',
    ),
  ]);
  return {
    totalProducts: products[0][0].total,
    activeProducts: products[0][0].active,
    totalCustomers: customers[0][0].total,
    totalOrders: orders[0].reduce((count, row) => count + row.count, 0),
    ordersByStatus: orders[0],
    recentOrders: recent[0],
    lowStockProducts: low[0],
  };
}

module.exports = { customers, customer, setCustomerActive, dashboard };
