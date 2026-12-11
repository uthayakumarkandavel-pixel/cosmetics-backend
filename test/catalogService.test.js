const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/database');
const { getProducts } = require('../src/services/catalogService');
const { customerProductFilter } = require('../src/config/catalogMode');

test('catalogue modes never mix demos with approved client products', () => {
  const original = process.env.DEMO_CATALOG_ENABLED;
  const environment = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    process.env.DEMO_CATALOG_ENABLED = 'true';
    assert.equal(customerProductFilter(), 'p.is_demo=TRUE');
    process.env.NODE_ENV = 'production';
    assert.equal(customerProductFilter(), 'p.is_demo=FALSE AND p.is_approved=TRUE');
    process.env.NODE_ENV = 'development';
    process.env.DEMO_CATALOG_ENABLED = 'false';
    assert.equal(customerProductFilter(), 'p.is_demo=FALSE AND p.is_approved=TRUE');
  } finally {
    if (original === undefined) delete process.env.DEMO_CATALOG_ENABLED;
    else process.env.DEMO_CATALOG_ENABLED = original;
    if (environment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = environment;
  }
});

test('catalogue preserves a zero price bound and hydrates related rows in three batch queries', async (t) => {
  const rows = [1, 2].map((id) => ({ id, name: `Product ${id}`, price: 0, stock: 5 }));
  const execute = t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.startsWith('SELECT id FROM image_assets')) return [[]];
    if (sql.includes('FROM products p')) {
      assert.match(sql, /c.is_active=TRUE/);
      assert.match(sql, /p.is_approved=TRUE/);
      assert.match(sql, /p.price<=\?/);
      assert.deepEqual(params, [0, 2, 2]);
      return [rows];
    }
    assert.deepEqual(params, [1, 2]);
    if (sql.includes('FROM product_images'))
      return [
        [
          { product_id: 2, url: '/uploads/681c3222-a92a-49fc-9c6f-55edcc99021c.webp' },
          { product_id: 2, url: '/product.webp' },
          { product_id: 2, url: '/second-view.webp' },
        ],
      ];
    if (sql.includes('FROM product_variants'))
      return [[{ product_id: 1, id: 'standard', available: 1 }]];
    return [[{ product_id: 2, name: 'Concern' }]];
  });
  const products = await getProducts({ maxPrice: 0, page: 2, limit: 2 });
  assert.equal(execute.mock.callCount(), 5);
  assert.equal(products[0].variants[0].id, 'standard');
  assert.equal(products[0].image, null);
  assert.deepEqual(products[0].gallery, []);
  assert.equal(products[1].image, '/product.webp');
  assert.deepEqual(products[1].gallery, ['/product.webp', '/second-view.webp']);
  assert.deepEqual(products[1].concerns, ['Concern']);
});
