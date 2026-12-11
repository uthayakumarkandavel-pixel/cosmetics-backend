const { pool } = require('../config/database');
const { transaction, fail } = require('./transaction');
const { availableImage } = require('./imageStorage');

const keys = {
  announcement: 'announcement',
  whatsappNumber: 'whatsapp_number',
  deliveryCharge: 'delivery_charge',
  freeDeliveryMinimum: 'free_delivery_minimum',
  storeName: 'store_name',
  logoUrl: 'logo_url',
  contactEmail: 'contact_email',
  contactPhone: 'contact_phone',
  contactAddress: 'contact_address',
  externalCataloguesEnabled: 'external_catalogues_enabled',
};

async function readSettings(connection = pool) {
  const [rows] = await connection.execute(
    `SELECT setting_key,setting_value FROM store_settings WHERE setting_key IN (${Object.keys(keys)
      .map(() => '?')
      .join(',')})`,
    Object.values(keys),
  );
  const values = Object.fromEntries(
    rows.map(({ setting_key, setting_value }) => [setting_key, setting_value]),
  );
  const result = Object.fromEntries(
    Object.entries(keys).map(([key, column]) => [key, values[column] ?? '']),
  );
  result.whatsappNumber =
    process.env.WHATSAPP_STORE_NUMBER?.trim() ||
    result.whatsappNumber?.trim() ||
    process.env.WHATSAPP_NUMBER?.trim() ||
    '';
  result.deliveryCharge = Number(result.deliveryCharge);
  result.freeDeliveryMinimum = Number(result.freeDeliveryMinimum);
  result.externalCataloguesEnabled = result.externalCataloguesEnabled !== 'false';
  return result;
}

async function updateSettings(data) {
  const entries = Object.entries(keys).filter(([key]) => Object.hasOwn(data, key));
  if (!entries.length) fail(422, 'Provide at least one store setting');
  return transaction(async (connection) => {
    for (const [key, column] of entries) {
      await connection.execute(
        'INSERT INTO store_settings(setting_key,setting_value) VALUES (?,?) ON DUPLICATE KEY UPDATE setting_value=?',
        [column, String(data[key] ?? ''), String(data[key] ?? '')],
      );
    }
    return readSettings(connection);
  });
}

async function readFeaturedPromotion() {
  if (process.env.NODE_ENV === 'production' || process.env.DEMO_CATALOG_ENABLED !== 'true') {
    return null;
  }
  const [rows] = await pool.execute(
    "SELECT setting_key,setting_value FROM store_settings WHERE setting_key IN ('demo_homepage_promo_product','demo_homepage_promo_image')",
  );
  const values = Object.fromEntries(rows.map((row) => [row.setting_key, row.setting_value]));
  const productSlug = values.demo_homepage_promo_product;
  const image = productSlug && (await availableImage(values.demo_homepage_promo_image));
  return image ? { productSlug, image } : null;
}

module.exports = { readSettings, updateSettings, readFeaturedPromotion };
