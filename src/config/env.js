const placeholder =
  /replace|placeholder|change[-_ ]?(?:me|this)|your[-_ ]|^password|^admin(?:123)?$|^root$|^(?:test|secret|123456|qwerty|letmein)$|example\.com/i;

function integer(name, fallback, max = 65535) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new Error(`Invalid ${name}`);
  return value;
}

function databaseEnv() {
  if (!process.env.DB_USER || !/^[A-Za-z0-9_]{1,64}$/.test(process.env.DB_NAME || '')) {
    throw new Error('DB_USER and a valid DB_NAME are required');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    (!process.env.DB_PASSWORD ||
      placeholder.test(process.env.DB_USER) ||
      placeholder.test(process.env.DB_PASSWORD))
  ) {
    throw new Error('Production requires unique database credentials');
  }
  integer('DB_PORT', 3306);
  integer('DB_CONNECTION_LIMIT', 10, 100);
}

function serverEnv() {
  databaseEnv();
  const secret = process.env.JWT_SECRET || '';
  if (secret.length < 32 || new Set(secret).size < 12 || placeholder.test(secret)) {
    throw new Error('JWT_SECRET must be at least 32 characters and randomly generated');
  }
  if (!/^[1-9]\d{0,7}[smhd]$/.test(process.env.JWT_EXPIRES_IN || '7d')) {
    throw new Error('JWT_EXPIRES_IN must be a positive duration using s, m, h or d');
  }
  if (process.env.NODE_ENV === 'production') {
    const origins = (process.env.CORS_ORIGIN || '').split(',').map((value) => value.trim());
    if (
      origins.some(
        (value) =>
          !URL.canParse(value) ||
          new URL(value).protocol !== 'https:' ||
          new URL(value).origin !== value,
      )
    ) {
      throw new Error('Production CORS_ORIGIN must contain explicit HTTPS origins');
    }
  }
  const whatsapp = process.env.WHATSAPP_NUMBER;
  if (whatsapp && !/^\d{8,15}$/.test(whatsapp))
    throw new Error('WHATSAPP_NUMBER must use international digits');
  if (process.env.TRUST_PROXY_HOPS) integer('TRUST_PROXY_HOPS', undefined, 10);
  return integer('PORT', 5000);
}

function adminEnv() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 180 ||
    placeholder.test(email) ||
    /@example\.(?:org|net)$|\.invalid$/.test(email) ||
    password.length < 12 ||
    Buffer.byteLength(password) > 72 ||
    new Set(password).size < 8 ||
    placeholder.test(password)
  ) {
    throw new Error(
      'Set a unique ADMIN_EMAIL and a strong ADMIN_PASSWORD of at least 12 characters',
    );
  }
  return { email, password };
}

module.exports = { databaseEnv, serverEnv, adminEnv };
