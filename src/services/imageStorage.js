const { createHash, randomUUID } = require('node:crypto');
const { pool } = require('../config/database');

const publicBase = (process.env.IMAGE_PUBLIC_BASE_URL || '/uploads').replace(/\/+$/, '');
const filenamePattern = /^[0-9a-f-]{36}\.webp$/;

async function optimizeImage(input, expectedFormat) {
  const sharp = require('sharp');
  const pipeline = sharp(input, { limitInputPixels: 16000000, failOn: 'warning' });
  const metadata = await pipeline.metadata();
  if (
    !['jpeg', 'png', 'webp'].includes(metadata.format) ||
    (expectedFormat && metadata.format !== expectedFormat) ||
    metadata.pages > 1
  ) {
    throw new Error('Unsupported image format');
  }
  return pipeline
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();
}

async function storeImage(connection, image) {
  const digest = createHash('sha256').update(image).digest();
  const [result] = await connection.execute(
    `INSERT INTO image_assets(filename,mime_type,byte_size,sha256,image_data)
    VALUES (?,'image/webp',?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`,
    [`${randomUUID()}.webp`, image.length, digest, image],
  );
  const [[asset]] = await connection.execute('SELECT id,filename FROM image_assets WHERE id=?', [
    result.insertId,
  ]);
  return { ...asset, url: `${publicBase}/${asset.filename}` };
}

function managedFilename(url) {
  const prefix = [`${publicBase}/`, '/uploads/'].find((base) => url.startsWith(base));
  if (prefix) return url.slice(prefix.length);

  // Resolve legacy local upload references using the active public image base.
  if (!URL.canParse(url)) return null;
  const legacy = new URL(url);
  if (
    !['http:', 'https:'].includes(legacy.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(legacy.hostname) ||
    !legacy.pathname.startsWith('/uploads/') ||
    legacy.search ||
    legacy.hash
  )
    return null;
  return legacy.pathname.slice('/uploads/'.length);
}

async function findAsset(connection, filename) {
  if (!filenamePattern.test(filename)) return null;
  const [[asset]] = await connection.execute('SELECT id FROM image_assets WHERE filename=?', [
    filename,
  ]);
  return asset ?? null;
}

async function availableImage(value) {
  const url = value?.trim();
  if (!url) return null;
  const filename = managedFilename(url);
  if (filename === null) return url;
  return (await findAsset(pool, filename)) ? `${publicBase}/${filename}` : null;
}

module.exports = {
  filenamePattern,
  publicBase,
  optimizeImage,
  storeImage,
  managedFilename,
  findAsset,
  availableImage,
};
