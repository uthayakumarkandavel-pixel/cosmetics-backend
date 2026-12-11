const fs = require('node:fs');
const { authPlugins } = require('mysql2');

function readPublicFile(variable) {
  try {
    return fs.readFileSync(process.env[variable], 'utf8');
  } catch {
    throw new Error(`Cannot read the file configured in ${variable}`);
  }
}

function connectionOptions() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const isDevelopment = process.env.NODE_ENV === 'development';
  if (isDevelopment && host !== '127.0.0.1') {
    throw new Error('Development requires DB_HOST=127.0.0.1');
  }
  const ssl = process.env.DB_SSL === 'true' || Boolean(process.env.DB_SSL_CA);
  const key =
    !ssl && process.env.DB_SERVER_PUBLIC_KEY ? readPublicFile('DB_SERVER_PUBLIC_KEY') : null;
  if (process.env.NODE_ENV === 'production' && !ssl && !key) {
    throw new Error('Production MySQL requires verified TLS or DB_SERVER_PUBLIC_KEY');
  }
  return {
    host,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    allowPublicKeyRetrieval: isDevelopment && !ssl && !key,
    ...(ssl && {
      ssl: {
        rejectUnauthorized: true,
        verifyIdentity: true,
        ...(process.env.DB_SSL_CA && { ca: readPublicFile('DB_SSL_CA') }),
      },
    }),
    ...(key && {
      authPlugins: {
        caching_sha2_password: authPlugins.caching_sha2_password({ serverPublicKey: key }),
      },
    }),
  };
}

module.exports = { connectionOptions };
