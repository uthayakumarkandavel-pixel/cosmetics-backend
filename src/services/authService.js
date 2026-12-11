const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/database');

function issueToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });
}

async function register({ name, email, phone, password }) {
  if (!email && !phone)
    throw Object.assign(new Error('Email or phone is required'), { statusCode: 422 });
  const normalizedEmail = email?.trim().toLowerCase() || null;
  const normalizedPhone = phone?.trim() || null;
  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await pool.execute(
    "INSERT INTO users (name,email,phone,password_hash,role) VALUES (?,?,?,?,'customer')",
    [name.trim(), normalizedEmail, normalizedPhone, passwordHash],
  );
  const user = {
    id: result.insertId,
    name: name.trim(),
    email: normalizedEmail,
    phone: normalizedPhone,
    role: 'customer',
  };
  return { user, accessToken: issueToken(user) };
}

async function login({ identifier, password }) {
  const value = identifier.trim().toLowerCase();
  const [rows] = await pool.execute(
    'SELECT id,name,email,phone,password_hash,role,is_active FROM users WHERE email=? OR phone=? LIMIT 1',
    [value, value],
  );
  const row = rows[0];
  if (!row || !row.is_active)
    throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 });
  if (!(await bcrypt.compare(password, row.password_hash)))
    throw Object.assign(new Error('Invalid credentials'), { statusCode: 401 });
  const user = { id: row.id, name: row.name, email: row.email, phone: row.phone, role: row.role };
  return { user, accessToken: issueToken(user) };
}

module.exports = { register, login };
