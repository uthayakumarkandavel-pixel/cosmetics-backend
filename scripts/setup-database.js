require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const { databaseEnv, adminEnv } = require('../src/config/env');
const { connectionOptions } = require('../src/config/mysqlOptions');
const { importDemoImages } = require('./import-demo-images');

async function runFile(connection, file) {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'database', file), 'utf8');
  for (const statement of sql
    .split(/;\s*(?:\r?\n|$)/)
    .map((value) => value.trim())
    .filter(Boolean)) {
    await connection.query(statement);
  }
}

async function migrate(connection) {
  const additions = [
    ['products', 'is_bestseller', 'BOOLEAN NOT NULL DEFAULT FALSE'],
    ['products', 'is_approved', 'BOOLEAN NOT NULL DEFAULT FALSE'],
    ['products', 'is_demo', 'BOOLEAN NOT NULL DEFAULT FALSE'],
    ['product_images', 'asset_id', 'BIGINT UNSIGNED NULL'],
    ['subcategories', 'is_active', 'BOOLEAN NOT NULL DEFAULT TRUE'],
    ['concerns', 'image', 'VARCHAR(500) NULL'],
    ['concerns', 'description', 'VARCHAR(500) NULL'],
    ['orders', 'request_key', 'CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL'],
  ];
  for (const [table, column, type] of additions) {
    const [rows] = await connection.execute(
      'SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=?',
      [table, column],
    );
    if (!rows.length)
      await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${type}`);
  }
  const indexes = [
    ['orders', 'uq_orders_request', 'UNIQUE INDEX', 'request_key'],
    ['orders', 'idx_orders_status_date', 'INDEX', 'status,created_at,id'],
    ['orders', 'idx_orders_user_date', 'INDEX', 'user_id,created_at,id'],
    ['products', 'idx_products_active_price', 'INDEX', 'is_active,price,id'],
    ['product_images', 'uq_product_images_asset', 'UNIQUE INDEX', 'product_id,asset_id'],
    ['users', 'idx_users_role_id', 'INDEX', 'role,id'],
  ];
  for (const [table, index, kind, columns] of indexes) {
    const [rows] = await connection.execute(
      'SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name=? AND index_name=?',
      [table, index],
    );
    if (!rows.length)
      await connection.query(`ALTER TABLE ${table} ADD ${kind} ${index} (${columns})`);
  }
  const [imageAssetForeignKey] = await connection.execute(
    "SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='product_images' AND CONSTRAINT_NAME='fk_product_images_asset'",
  );
  if (!imageAssetForeignKey.length) {
    await connection.query(
      'ALTER TABLE product_images ADD CONSTRAINT fk_product_images_asset FOREIGN KEY (asset_id) REFERENCES image_assets(id)',
    );
  }
}

async function main() {
  const seed = process.argv.includes('--seed');
  if (seed && process.env.NODE_ENV !== 'development')
    throw new Error('Demo seed requires NODE_ENV=development');
  databaseEnv();
  const admin = seed || process.argv.includes('--migrate-only') ? null : adminEnv();
  const connection = await mysql.createConnection(connectionOptions());
  try {
    const database = process.env.DB_NAME;
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
    await connection.query(`USE \`${database}\``);
    const lockName = `velora-schema:${database}`.slice(0, 64);
    const [[lock]] = await connection.execute('SELECT GET_LOCK(?,15) AS acquired', [lockName]);
    if (!lock.acquired) throw new Error('Database setup is already running');
    await runFile(connection, 'schema.sql');
    await runFile(connection, 'auth-sessions.sql');
    await migrate(connection);
    if (seed) {
      await connection.beginTransaction();
      try {
        const [[existing]] = await connection.query(
          'SELECT EXISTS(SELECT 1 FROM products) OR EXISTS(SELECT 1 FROM categories) OR EXISTS(SELECT 1 FROM orders) AS populated',
        );
        if (!existing.populated) await runFile(connection, 'seed.sql');
        await importDemoImages(connection);
        await connection.commit();
      } catch (error) {
        await connection.rollback();
        throw error;
      }
    }
    if (admin) {
      const [[existing]] = await connection.execute('SELECT role FROM users WHERE email=?', [
        admin.email,
      ]);
      if (existing && existing.role !== 'admin')
        throw new Error('The initial admin email belongs to an existing non-admin account');
      if (!existing) {
        const hash = await bcrypt.hash(admin.password, 12);
        await connection.execute(
          "INSERT INTO users(name,email,password_hash,role) VALUES (?,?,?,'admin')",
          [process.env.ADMIN_NAME || 'Store Administrator', admin.email, hash],
        );
      }
    }
    console.log('Database setup completed.');
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('Database setup failed:', error.code || error.message);
  process.exitCode = 1;
});
