const jwt = require('jsonwebtoken');
const { pool } = require('../config/database');

async function authenticate(req, res, next) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: authorization ? 'Invalid authorization header' : 'Authentication required',
    });
  }
  let claims;
  try {
    claims = jwt.verify(authorization.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!claims.exp || !/^\d+$/.test(String(claims.sub))) throw new Error('Invalid claims');
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired access token' });
  }

  const [rows] = await pool.execute('SELECT id,role,is_active FROM users WHERE id=?', [claims.sub]);
  if (!rows[0]?.is_active) {
    return res.status(401).json({ success: false, message: 'Account is unavailable' });
  }
  req.user = { sub: rows[0].id, role: rows[0].role };
  next();
}

function optionalAuthenticate(req, res, next) {
  return req.headers.authorization ? authenticate(req, res, next) : next();
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user)
      return res.status(401).json({ success: false, message: 'Authentication required' });
    if (!roles.includes(req.user.role))
      return res.status(403).json({ success: false, message: 'Insufficient permissions' });
    next();
  };
}

function restrictProductApproval(req, res, next) {
  if (req.body && Object.hasOwn(req.body, 'isApproved')) {
    return authorize('admin')(req, res, next);
  }
  next();
}

module.exports = { authenticate, optionalAuthenticate, authorize, restrictProductApproval };
