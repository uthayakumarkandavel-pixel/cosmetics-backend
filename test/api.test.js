const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'a-test-only-secret-that-is-long-enough-for-jwt-signing';
const app = require('../src/app');

const { pool } = require('../src/config/database');
test.before(() => {
  test.mock.method(pool, 'execute', async (_sql, [id]) => [
    [
      id === 8
        ? { id, role: 'admin', is_active: 0 }
        : { id, role: { 1: 'admin', 7: 'staff' }[id] || 'customer', is_active: 1 },
    ],
  ]);
});
let server;
let baseUrl;
test.before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('unknown API route returns centralized JSON 404', async () => {
  const response = await fetch(`${baseUrl}/api/v1/not-real`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { success: false, message: 'API route not found' });
});
test('malformed JSON uses centralized 400 response', async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{',
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).success, false);
});
test('invalid catalogue sort is rejected before database access', async () => {
  const response = await fetch(`${baseUrl}/api/v1/catalog/products?sort=price;drop`);
  assert.equal(response.status, 422);
  const body = await response.json();
  assert.equal(body.success, false);
  assert.equal(body.message, 'Request validation failed');
});
test('requested unversioned /api prefix is mounted', async () => {
  const response = await fetch(`${baseUrl}/api/catalog/products?sort=price;drop`);
  assert.equal(response.status, 422);
  assert.equal((await response.json()).message, 'Request validation failed');
});
test('customer address API requires a valid bearer token', async () => {
  const response = await fetch(`${baseUrl}/api/v1/addresses`);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).message, 'Authentication required');
});
test('cart merge requires an authenticated customer', async () => {
  const response = await fetch(`${baseUrl}/api/cart/merge`, { method: 'POST' });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).message, 'Authentication required');
});
test('admin catalogue API rejects unauthenticated access', async () => {
  const response = await fetch(`${baseUrl}/api/v1/catalog/admin/external-catalogues`);
  assert.equal(response.status, 401);
});
test('customer token cannot access admin catalogue routes', async () => {
  const token = jwt.sign({ sub: 9, role: 'customer' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const response = await fetch(`${baseUrl}/api/v1/catalog/admin/external-catalogues`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(response.status, 403);
});
test('CORS only reflects configured local Angular origin', async () => {
  const allowed = await fetch(`${baseUrl}/api/v1/catalog/products?sort=invalid`, {
    headers: { Origin: 'http://localhost:4200' },
  });
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:4200');
  const blocked = await fetch(`${baseUrl}/api/v1/catalog/products?sort=invalid`, {
    headers: { Origin: 'https://untrusted.example' },
  });
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);
});
test('external catalogue URLs reject unsafe protocols', async () => {
  const token = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const response = await fetch(`${baseUrl}/api/v1/catalog/admin/external-catalogues`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ name: 'Unsafe', url: 'javascript:alert(1)' }),
  });
  assert.equal(response.status, 422);
});
test('admin product route rejects malformed nested variants before database access', async () => {
  const token = jwt.sign({ sub: 1, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '5m' });
  const response = await fetch(`${baseUrl}/api/v1/catalog/admin/products`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({
      name: 'Test Product',
      slug: 'test-product',
      categoryId: 1,
      description: 'Test',
      price: 10,
      variants: [{ id: 'shade' }],
    }),
  });
  assert.equal(response.status, 422);
  assert.equal((await response.json()).message, 'Request validation failed');
});
function accessToken(sub, role = 'customer') {
  return jwt.sign({ sub, role }, process.env.JWT_SECRET, { expiresIn: '5m' });
}

test('inactive users cannot reuse a signed access token', async () => {
  const response = await fetch(`${baseUrl}/api/addresses`, {
    headers: { authorization: `Bearer ${accessToken(8, 'admin')}` },
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).message, 'Account is unavailable');
});

test('the account role takes precedence over a privileged role claim', async () => {
  const response = await fetch(`${baseUrl}/api/admin/dashboard`, {
    headers: { authorization: `Bearer ${accessToken(9, 'admin')}` },
  });
  assert.equal(response.status, 403);
});

test('admin management validates category, banner and customer requests', async () => {
  const requests = [
    [
      'POST',
      '/categories',
      { name: 'Invalid', slug: 'test', subcategories: [{ name: 'Child', slug: 'Bad Slug' }] },
    ],
    ['POST', '/banners', { title: 'Banner', image: 'javascript:alert(1)' }],
    ['PATCH', '/concerns/1/image', {}],
    ['PATCH', '/customers/9', { isActive: 'unknown' }],
    ['PATCH', '/orders/2/status', { status: 'paid' }],
  ];
  for (const [method, path, body] of requests) {
    const response = await fetch(`${baseUrl}/api/admin${path}`, {
      method,
      body: JSON.stringify(body),
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken(1, 'admin')}`,
      },
    });
    assert.equal(response.status, 422, path);
  }
});

test('cart rejects a fractional quantity', async () => {
  const response = await fetch(`${baseUrl}/api/cart/items`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-session-key': 'test-cart-key' },
    body: JSON.stringify({ productId: 1, variantId: 'default', quantity: 1.5 }),
  });
  assert.equal(response.status, 422);
});

test('staff cannot approve products on existing management routes', async () => {
  for (const [method, path] of [
    ['PATCH', '/api/admin/products/1'],
    ['PUT', '/api/admin/products/1'],
    ['POST', '/api/admin/products'],
    ['PUT', '/api/catalog/admin/products/1'],
  ]) {
    const response = await fetch(baseUrl + path, {
      method,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken(7, 'staff')}`,
      },
      body: JSON.stringify({ isApproved: true }),
    });
    assert.equal(response.status, 403, path);
  }
});

test('concern image management updates the existing row', async (t) => {
  const previous = pool.execute;
  const image = '/uploads/681c3222-a92a-49fc-9c6f-55edcc99021c.webp';
  const execute = t.mock.method(pool, 'execute', async (sql, params) => {
    if (!sql.startsWith('UPDATE concerns')) return previous(sql, params);
    assert.deepEqual(params, [image, '1']);
    return [{ affectedRows: 1 }];
  });
  const response = await fetch(`${baseUrl}/api/admin/concerns/1/image`, {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken(1, 'admin')}`,
    },
    body: JSON.stringify({ image }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, { id: 1, image });
  assert.equal(
    execute.mock.calls.filter(({ arguments: [sql] }) => sql.startsWith('UPDATE concerns')).length,
    1,
  );
});

test('database errors use production-safe JSON', async (t) => {
  const previous = pool.execute;
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (!sql.includes('FROM products')) return previous(sql, params);
    throw Object.assign(new Error('private connection details'), {
      code: 'ER_ACCESS_DENIED_ERROR',
    });
  });
  const response = await fetch(`${baseUrl}/api/catalog/products`);
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { success: false, message: 'Internal server error' });
});

test('image upload validates content and serves a decoded image after re-encoding', async (t) => {
  const previous = pool.execute;
  let asset;
  t.mock.method(pool, 'execute', async (sql, params) => {
    if (sql.startsWith('INSERT INTO image_assets')) {
      const [filename, byteSize, digest, bytes] = params;
      assert.equal(byteSize, bytes.length);
      assert.ok(Buffer.isBuffer(bytes));
      if (asset) assert.deepEqual(digest, asset.digest);
      asset ??= { id: 1, filename, digest, mime_type: 'image/webp', image_data: bytes };
      return [{ insertId: asset.id }];
    }
    if (sql.startsWith('SELECT id,filename FROM image_assets')) return [[asset]];
    if (sql.startsWith('SELECT mime_type,image_data FROM image_assets')) {
      return [asset?.filename === params[0] ? [asset] : []];
    }
    if (sql.includes('AS used')) return [[{ used: 0 }]];
    if (sql.startsWith('DELETE FROM image_assets')) {
      assert.equal(params[0], asset.filename);
      asset = undefined;
      return [{ affectedRows: 1 }];
    }
    return previous(sql, params);
  });
  const sharp = require('sharp');
  const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ffffff' } })
    .png()
    .toBuffer();
  const headers = {
    'content-type': 'image/png',
    authorization: `Bearer ${accessToken(1, 'admin')}`,
  };
  const route = `${baseUrl}/api/admin/images`;
  const invalid = await fetch(route, {
    method: 'POST',
    headers,
    body: Buffer.concat([png.subarray(0, 8), Buffer.from('not an image')]),
  });
  assert.equal(invalid.status, 422);
  const uploaded = await fetch(route, { method: 'POST', headers, body: png });
  assert.equal(uploaded.status, 201);
  const { data } = await uploaded.json();
  const duplicate = await fetch(route, { method: 'POST', headers, body: png });
  assert.deepEqual((await duplicate.json()).data, data);
  try {
    const served = await fetch(baseUrl + data.url);
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/webp');
    assert.equal((await sharp(Buffer.from(await served.arrayBuffer())).metadata()).format, 'webp');
  } finally {
    const removed = await fetch(`${route}/${data.filename}`, {
      method: 'DELETE',
      headers: { authorization: headers.authorization },
    });
    assert.equal(removed.status, 204);
    assert.equal((await fetch(baseUrl + data.url)).status, 404);
  }
});
