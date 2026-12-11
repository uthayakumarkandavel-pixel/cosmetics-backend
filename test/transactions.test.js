const test = require('node:test');
const assert = require('node:assert/strict');
const { pool } = require('../src/config/database');
const { addItem } = require('../src/services/cartService');
const { createOrder, updateStatus } = require('../src/services/orderService');
const { updateProduct } = require('../src/services/adminCatalogService');

delete process.env.WHATSAPP_STORE_NUMBER;
delete process.env.WHATSAPP_NUMBER;

function mockConnection(t, statements) {
  const pending = [...statements];
  const connection = {
    beginTransaction: t.mock.fn(async () => {}),
    commit: t.mock.fn(async () => {}),
    rollback: t.mock.fn(async () => {}),
    release: t.mock.fn(),
    execute: t.mock.fn(async (sql, params) => {
      const next = pending.shift();
      assert.ok(next, `Unexpected query ${sql}`);
      const [pattern, rows, check] = next;
      assert.match(sql, pattern);
      if (check) check(params);
      return [rows];
    }),
  };
  t.mock.method(pool, 'getConnection', async () => connection);
  t.after(() => {
    assert.equal(pending.length, 0);
    assert.equal(connection.release.mock.callCount(), 1);
  });
  return connection;
}

test('product gallery reuses image rows and preserves metadata for retained URLs', async (t) => {
  const connection = mockConnection(t, [
    [/FROM products WHERE id=.*FOR UPDATE/, [{ category_id: 2 }]],
    [/FROM categories/, [{ id: 2 }]],
    [
      /SELECT id,url,alt_text FROM product_images/,
      [
        { id: 4, url: null },
        { id: 5, url: '/retained.webp', alt_text: 'Retained description' },
        { id: 6, url: '/obsolete.webp', alt_text: 'Older description' },
      ],
    ],
    [
      /UPDATE product_images SET url=\?,alt_text=\?,sort_order=\?/,
      { affectedRows: 1 },
      (params) => assert.deepEqual(params, ['/new.webp', null, 0, null, 4]),
    ],
    [
      /UPDATE product_images SET url=\?,alt_text=\?,sort_order=\?/,
      { affectedRows: 1 },
      (params) => assert.deepEqual(params, ['/retained.webp', 'Retained description', 1, null, 5]),
    ],
    [
      /UPDATE product_images SET url=NULL/,
      { affectedRows: 1 },
      (params) => assert.deepEqual(params, [6]),
    ],
  ]);
  await updateProduct(42, { images: ['/new.webp', '/retained.webp'] });
  assert.equal(connection.commit.mock.callCount(), 1);
});

test('cart add rolls back when combined variants exceed shared stock', async (t) => {
  const connection = mockConnection(t, [
    [/INSERT INTO carts/, { insertId: 1 }],
    [/FROM product_variants/, [{ id: 5, available: 1, stock: 4 }]],
    [
      /SELECT variant_id/,
      [
        { variant_id: 5, quantity: 1 },
        { variant_id: 6, quantity: 2 },
      ],
    ],
  ]);
  await assert.rejects(addItem(1, null, { productId: 10, variantId: 'red', quantity: 2 }), {
    statusCode: 409,
  });
  assert.equal(connection.rollback.mock.callCount(), 1);
  assert.equal(connection.commit.mock.callCount(), 0);
});

for (const [label, number] of [
  ['missing', ''],
  ['invalid', 'bad-recipient'],
]) {
  test('checkout refuses a ' + label + ' recipient before making changes', async (t) => {
    const connection = mockConnection(t, [
      [/FROM store_settings/, [{ setting_key: 'whatsapp_number', setting_value: number }]],
    ]);
    await assert.rejects(
      createOrder(null, { items: [{ productId: 10, variantId: 'default', quantity: 1 }] }),
      { statusCode: 503 },
    );
    assert.equal(connection.rollback.mock.callCount(), 1);
    assert.equal(connection.commit.mock.callCount(), 0);
  });
}

test('checkout computes authoritative totals and deducts stock inside the transaction', async (t) => {
  const connection = mockConnection(t, [
    [
      /FROM store_settings/,
      [
        { setting_key: 'delivery_charge', setting_value: '3.25' },
        { setting_key: 'free_delivery_minimum', setting_value: '1000' },
        { setting_key: 'whatsapp_number', setting_value: '919876543210' },
      ],
    ],
    [/INSERT INTO orders/, { insertId: 3 }],
    [
      /FROM products p/,
      [
        {
          productId: 10,
          variantId: 5,
          name: 'Sample',
          label: 'Default',
          stock: 4,
          price: 10.2,
          priceDelta: 2.3,
          available: 1,
        },
      ],
    ],
    [
      /UPDATE orders/,
      {},
      ([subtotal, shipping, total, url]) => {
        assert.deepEqual([subtotal, shipping, total], [25, 3.25, 28.25]);
        assert.match(url, /^https:\/\/wa\.me\/919876543210\?text=/);
      },
    ],
    [/INSERT INTO order_items/, {}, (params) => assert.deepEqual(params.slice(-3), [12.5, 2, 25])],
    [/UPDATE products/, {}, (params) => assert.deepEqual(params, [2, 10])],
    [
      /SELECT \* FROM orders/,
      [{ id: 3, status: 'received', subtotal: 25, delivery_charge: 3.25, total: 28.25 }],
    ],
    [/FROM order_items/, []],
  ]);
  const order = await createOrder(null, {
    items: [{ productId: 10, variantId: 'default', quantity: 2 }],
    total: 0,
    fullName: 'Example',
    phone: '9876543210',
    address: 'Sample address',
    city: 'Mumbai',
    state: 'Maharashtra',
    pinCode: '400001',
  });
  assert.equal(order.total, 28.25);
  assert.equal(connection.commit.mock.callCount(), 1);
});

test('cancellation restores stock for each outstanding product', async (t) => {
  const connection = mockConnection(t, [
    [/SELECT status FROM orders/, [{ status: 'received' }]],
    [/SUM\(quantity\)/, [{ product_id: 10, quantity: 2 }]],
    [/stock=stock\+\?/, {}, (params) => assert.deepEqual(params, [2, 10])],
    [/UPDATE orders/, {}],
    [/SELECT \* FROM orders/, [{ id: 3, status: 'cancelled' }]],
    [/FROM order_items/, []],
  ]);
  assert.equal((await updateStatus(3, 'cancelled')).status, 'cancelled');
  assert.equal(connection.commit.mock.callCount(), 1);
});

test('same-status cancellation skips stock restoration', async (t) => {
  mockConnection(t, [
    [/SELECT status FROM orders/, [{ status: 'cancelled' }]],
    [/SELECT \* FROM orders/, [{ id: 3, status: 'cancelled' }]],
    [/FROM order_items/, []],
  ]);
  await updateStatus(3, 'cancelled');
});

test('invalid status transitions roll back', async (t) => {
  const connection = mockConnection(t, [[/SELECT status FROM orders/, [{ status: 'shipped' }]]]);
  await assert.rejects(updateStatus(3, 'cancelled'), { statusCode: 409 });
  assert.equal(connection.rollback.mock.callCount(), 1);
});
