const { pool } = require('../config/database');

async function list(userId) {
  const [rows] = await pool.execute(
    'SELECT id,full_name AS fullName,phone,email,address_line AS address,city,state,pin_code AS pinCode,is_default AS isDefault FROM customer_addresses WHERE user_id=? ORDER BY is_default DESC,id DESC',
    [userId],
  );
  return rows.map((row) => ({ ...row, isDefault: Boolean(row.isDefault) }));
}

async function create(userId, data) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    if (data.isDefault)
      await connection.execute('UPDATE customer_addresses SET is_default=FALSE WHERE user_id=?', [
        userId,
      ]);
    const [result] = await connection.execute(
      'INSERT INTO customer_addresses (user_id,full_name,phone,email,address_line,city,state,pin_code,is_default) VALUES (?,?,?,?,?,?,?,?,?)',
      [
        userId,
        data.fullName,
        data.phone,
        data.email || null,
        data.address,
        data.city,
        data.state,
        data.pinCode,
        Boolean(data.isDefault),
      ],
    );
    await connection.commit();
    return { id: result.insertId, ...data, email: data.email || null };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function update(userId, id, data) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [existing] = await connection.execute(
      'SELECT id FROM customer_addresses WHERE id=? AND user_id=? FOR UPDATE',
      [id, userId],
    );
    if (!existing[0]) throw Object.assign(new Error('Address not found'), { statusCode: 404 });
    if (data.isDefault)
      await connection.execute('UPDATE customer_addresses SET is_default=FALSE WHERE user_id=?', [
        userId,
      ]);
    await connection.execute(
      'UPDATE customer_addresses SET full_name=?,phone=?,email=?,address_line=?,city=?,state=?,pin_code=?,is_default=? WHERE id=? AND user_id=?',
      [
        data.fullName,
        data.phone,
        data.email || null,
        data.address,
        data.city,
        data.state,
        data.pinCode,
        Boolean(data.isDefault),
        id,
        userId,
      ],
    );
    await connection.commit();
    return { id: Number(id), ...data, email: data.email || null };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function remove(userId, id) {
  const [result] = await pool.execute('DELETE FROM customer_addresses WHERE id=? AND user_id=?', [
    id,
    userId,
  ]);
  if (!result.affectedRows)
    throw Object.assign(new Error('Address not found'), { statusCode: 404 });
}

module.exports = { list, create, update, remove };
