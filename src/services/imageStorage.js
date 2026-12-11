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
  return prefix ? url.slice(prefix.length) : null;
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
  return (await findAsset(pool, filename)) ? url : null;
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
