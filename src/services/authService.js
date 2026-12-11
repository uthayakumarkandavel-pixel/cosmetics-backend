const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const { pool } = require('../config/database');
const { transaction, fail } = require('./transaction');

const refreshLifetime = 30 * 24 * 60 * 60;

function accessSeconds() {
  const seconds = Number(process.env.CUSTOMER_ACCESS_TOKEN_SECONDS || 900);
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 900)
    throw new Error('CUSTOMER_ACCESS_TOKEN_SECONDS must be an integer from 1 to 900');
  return seconds;
}

function issueToken(user, sessionId) {
  return jwt.sign(
    { sub: user.id, role: user.role, ...(sessionId && { sid: sessionId, jti: randomUUID() }) },
    process.env.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: sessionId ? accessSeconds() : process.env.JWT_EXPIRES_IN || '7d',
    },
  );
}

function digest(token) {
  return createHash('sha256').update(token).digest();
}

function publicUser(row) {
  return { id: row.id, name: row.name, email: row.email, phone: row.phone, role: row.role };
}

async function revokeRefresh(token, connection = pool) {
  if (!token) return false;
  const [result] = await connection.execute(
    'UPDATE customer_sessions SET revoked_at=UTC_TIMESTAMP(3) WHERE refresh_hash=? AND revoked_at IS NULL',
    [digest(token)],
  );
  return result.affectedRows > 0;
}

async function logout(refreshToken, authorization) {
  if (await revokeRefresh(refreshToken) || !authorization?.startsWith('Bearer ')) return;
  let claims;
  try {
    claims = jwt.verify(authorization.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return;
  }
  if (claims.role !== 'customer' || typeof claims.sid !== 'string' ||
      !/^[0-9a-f-]{36}$/.test(claims.sid) || !/^\d+$/.test(String(claims.sub))) return;

  await pool.execute(
    'UPDATE customer_sessions SET revoked_at=UTC_TIMESTAMP(3) WHERE id=? AND user_id=? AND revoked_at IS NULL',
    [claims.sid, claims.sub],
  );
}

async function startSession(connection, user, previousToken) {
  await revokeRefresh(previousToken, connection);
  const sessionId = randomUUID();
  const refreshToken = randomBytes(32).toString('base64url');
  await connection.execute(
    'INSERT INTO customer_sessions (id,user_id,refresh_hash,expires_at) VALUES (?,?,?,TIMESTAMPADD(SECOND,?,UTC_TIMESTAMP(3)))',
    [sessionId, user.id, digest(refreshToken), refreshLifetime],
  );
  return { user, accessToken: issueToken(user, sessionId), refreshToken, refreshMaxAge: refreshLifetime * 1000 };
}

async function register({ name, email, phone, password }, previousToken) {
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedPhone = phone.trim();
  const passwordHash = await bcrypt.hash(password, 12);
  return transaction(async (connection) => {
    const [result] = await connection.execute(
      "INSERT INTO users (name,email,phone,password_hash,role) VALUES (?,?,?,?,'customer')",
      [name.trim(), normalizedEmail, normalizedPhone, passwordHash],
    );
    return startSession(connection, {
      id: result.insertId,
      name: name.trim(),
      email: normalizedEmail,
      phone: normalizedPhone,
      role: 'customer',
    }, previousToken);
  }).catch((error) => {
    if (error.code === 'ER_DUP_ENTRY')
      fail(409, 'An account already exists for this email or mobile number.');
    throw error;
  });
}

async function login({ identifier, password }, previousToken) {
  const value = identifier.trim().toLowerCase();
  const [rows] = await pool.execute(
    'SELECT id,name,email,phone,password_hash,role,is_active FROM users WHERE email=? OR phone=? LIMIT 1',
    [value, value],
  );
  const row = rows[0];
  if (!row?.is_active || !(await bcrypt.compare(password, row.password_hash)))
    fail(401, 'Invalid credentials');
  const user = publicUser(row);
  if (user.role !== 'customer') return { user, accessToken: issueToken(user) };
  return transaction((connection) => startSession(connection, user, previousToken));
}

async function refresh(token) {
  if (!token) fail(401, 'Customer session has expired');
  return transaction(async (connection) => {
    const [[row]] = await connection.execute(
      `SELECT s.id AS sessionId, TIMESTAMPDIFF(MICROSECOND,UTC_TIMESTAMP(3),s.expires_at) AS remaining,
              u.id,u.name,u.email,u.phone,u.role
       FROM customer_sessions s JOIN users u ON u.id=s.user_id
       WHERE s.refresh_hash=? AND s.revoked_at IS NULL AND s.expires_at>UTC_TIMESTAMP(3)
         AND u.is_active=1 AND u.role='customer' FOR UPDATE`,
      [digest(token)],
    );
    if (!row) fail(401, 'Customer session has expired');

    const refreshToken = randomBytes(32).toString('base64url');
    await connection.execute('UPDATE customer_sessions SET refresh_hash=? WHERE id=?', [
      digest(refreshToken),
      row.sessionId,
    ]);
    const user = publicUser(row);
    return {
      user,
      accessToken: issueToken(user, row.sessionId),
      refreshToken,
      refreshMaxAge: Math.ceil(row.remaining / 1000),
    };
  });
}

async function getProfile(id) {
  const [[row]] = await pool.execute(
    'SELECT id,name,email,phone,role FROM users WHERE id=? AND is_active=1',
    [id],
  );
  if (!row) fail(401, 'Account is unavailable');
  return publicUser(row);
}

async function updateProfile(id, { name, email, phone, currentPassword }) {
  return transaction(async (connection) => {
    const [[row]] = await connection.execute(
      'SELECT id,name,email,phone,role,password_hash FROM users WHERE id=? AND is_active=1 FOR UPDATE',
      [id],
    );
    if (!row) fail(401, 'Account is unavailable');
    const normalizedEmail = email === undefined ? row.email : email.trim().toLowerCase();
    const normalizedPhone = phone === undefined ? row.phone : phone.trim();
    if (normalizedEmail !== row.email || normalizedPhone !== row.phone) {
      if (!currentPassword || !(await bcrypt.compare(currentPassword, row.password_hash)))
        fail(422, 'Enter your current password to change your email or mobile number');
    }
    const updated = { ...row, name: name.trim(), email: normalizedEmail, phone: normalizedPhone };
    await connection.execute(
      'UPDATE users SET name=?,email=?,phone=? WHERE id=?',
      [updated.name, updated.email, updated.phone, id],
    );
    return publicUser(updated);
  });
}

module.exports = { register, login, refresh, logout, getProfile, updateProfile };
