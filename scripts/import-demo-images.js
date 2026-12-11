const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash } = require('node:crypto');
const mysql = require('mysql2/promise');
const { databaseEnv } = require('../src/config/env');
const { connectionOptions } = require('../src/config/mysqlOptions');

const directory = path.join(__dirname, '..', 'database', 'demo-images');
const manifest = require('../database/demo-images/manifest.json');

async function importDemoImages(connection) {
  const [[{ clientInventory }]] = await connection.query(
    'SELECT EXISTS(SELECT 1 FROM products WHERE is_demo=FALSE) AS clientInventory',
  );
  if (clientInventory) throw new Error('Import demo images into a dedicated demo database');

  const [products] = await connection.query('SELECT id,slug FROM products WHERE is_demo=TRUE');
  const productIds = new Map(products.map(({ id, slug }) => [slug, id]));
  if (manifest.products.some(({ key }) => !productIds.has(key))) {
    throw new Error('Run npm run seed:db before importing demo images');
  }

  const assets = new Map();
  for (const [filename, sha256] of Object.entries(manifest.assets)) {
    if (!/^[0-9a-f-]{36}\.webp$/.test(filename)) throw new Error('Invalid demo image filename');
    const image = await fs.readFile(path.join(directory, filename));
    const hash = createHash('sha256').update(image).digest();
    if (hash.toString('hex') !== sha256)
      throw new Error('Demo image checksum mismatch: ' + filename);
    const [insert] = await connection.execute(
      `INSERT INTO image_assets(filename,mime_type,byte_size,sha256,image_data)
       VALUES (?,'image/webp',?,?,?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)`,
      [filename, image.length, hash, image],
    );
    const [[asset]] = await connection.execute(
      'SELECT id,filename,sha256 FROM image_assets WHERE id=?',
      [insert.insertId],
    );
    if (!asset.sha256.equals(hash)) throw new Error('Demo image filename collision: ' + filename);
    assets.set(filename, { id: asset.id, url: '/uploads/' + asset.filename });
  }

  for (const { key, image, order, alt } of manifest.products) {
    const productId = productIds.get(key);
    const asset = assets.get(image);
    await connection.execute(
      `INSERT INTO product_images(product_id,asset_id,url,alt_text,sort_order)
       SELECT ?,?,?,?,? WHERE NOT EXISTS (
         SELECT 1 FROM product_images WHERE product_id=? AND (sort_order=? OR asset_id=?)
       )`,
      [productId, asset.id, asset.url, alt, order, productId, order, asset.id],
    );
  }
  for (const [table, column, entries] of [
    ['categories', 'slug', manifest.categories],
    ['concerns', 'slug', manifest.concerns],
    ['homepage_banners', 'title', manifest.banners],
  ]) {
    for (const { key, image } of entries) {
      await connection.execute(
        'UPDATE ' + table + ' SET image=? WHERE ' + column + '=? AND image IS NULL',
        [assets.get(image).url, key],
      );
    }
  }
  for (const { key, image } of manifest.promotion) {
    const value = assets.get(image)?.url ?? image;
    await connection.execute(
      'INSERT IGNORE INTO store_settings(setting_key,setting_value) VALUES (?,?)',
      [key, value],
    );
  }
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
  databaseEnv();
  if (process.env.NODE_ENV !== 'development')
    throw new Error('Demo import requires development mode');
  const connection = await mysql.createConnection({
    ...connectionOptions(),
    database: process.env.DB_NAME,
  });
  try {
    const [[{ acquired }]] = await connection.execute('SELECT GET_LOCK(?,15) AS acquired', [
      ('velora-schema:' + process.env.DB_NAME).slice(0, 64),
    ]);
    if (!acquired) throw new Error('Database setup is already running');
    await connection.beginTransaction();
    try {
      await importDemoImages(connection);
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    }
    console.log('Demo image import completed.');
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Demo image import failed:', error.code || error.message);
    process.exitCode = 1;
  });
}

module.exports = { importDemoImages };
