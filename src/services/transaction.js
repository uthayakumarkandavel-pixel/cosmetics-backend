const { pool } = require('../config/database');

async function transaction(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode });
}

module.exports = { transaction, fail };
