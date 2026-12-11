const mysql = require('mysql2/promise');
const { connectionOptions } = require('./mysqlOptions');

const pool = mysql.createPool({
  ...connectionOptions(),
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_CONNECTION_LIMIT || 10),
  queueLimit: 100,
  connectTimeout: 5000,
  decimalNumbers: true,
});

async function testConnection() {
  const connection = await pool.getConnection();
  try {
    await connection.query('SELECT 1 FROM store_settings LIMIT 1');
  } finally {
    connection.release();
  }
}

module.exports = { pool, testConnection };
