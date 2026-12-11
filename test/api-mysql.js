require('dotenv').config({ path: require('node:path').join(__dirname, '..', '.env'), quiet: true });
const assert = require('node:assert/strict');
const { randomInt, randomUUID } = require('node:crypto');
const { once } = require('node:events');

async function main() {
  if (
    process.env.NODE_ENV !== 'development' ||
    !/^velora_integration_[a-zA-Z0-9_]+$/.test(process.env.DB_NAME || '')
  ) {
    throw new Error('Use a disposable development schema named velora_integration_<suffix>');
  }
  require('../src/config/env').serverEnv();
  process.env.NODE_ENV = 'test';
  process.env.DEMO_CATALOG_ENABLED = 'false';
  const app = require('../src/app');
  const { pool } = require('../src/config/database');
  const server = app.listen(0, '127.0.0.1');
  const run = randomUUID();
  const email = `customer-${run}@example.org`;
  const password = randomUUID();
  const sessionKey = randomUUID();
  const phone = () => String(randomInt(6000000000, 10000000000));
  let setCookie;

  async function request(method, path, expected, body, token, headers = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: {
        ...(body && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(
      response.status,
      expected,
      `${method} ${path} returned ${response.status}, expected ${expected}`,
    );
    setCookie = response.headers.get('set-cookie');
    if (expected === 204) return;
    const data = await response.json();
    assert.equal(data.success, expected < 400);
    return data.data;
  }

  try {
    await once(server, 'listening');
    await request('GET', '/health', 200);
    const admin = await request('POST', '/api/auth/login', 200, {
      identifier: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    assert.equal(admin.user.role, 'admin');
    const registration = { name: 'Integration Customer', email, phone: phone(), password };
    const registered = await request('POST', '/api/v1/auth/register', 201, {
      ...registration,
      role: 'admin',
    });
    assert.equal(registered.user.role, 'customer');
    assert.equal(registered.user.phone, registration.phone);
    assert.doesNotMatch(setCookie, /Max-Age=0;/);
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=', 'Path=/api'])
      assert.ok(setCookie.includes(attribute));
    assert.equal(Object.hasOwn(registered, 'refreshToken'), false);
    const originalCookie = setCookie.split(';')[0];
    const rotated = await request('POST', '/api/auth/refresh', 200, {}, null, {
      cookie: originalCookie,
    });
    const rotatedCookie = setCookie.split(';')[0];
    assert.notEqual(rotatedCookie, originalCookie);
    assert.equal(rotated.user.id, registered.user.id);
    await request('POST', '/api/auth/refresh', 401, {}, null, { cookie: originalCookie });
    await request('POST', '/api/auth/register', 409, { ...registration, phone: phone() });
    await request('POST', '/api/auth/register', 409, {
      ...registration,
      email: 'duplicate-' + email,
    });

    const second = await request('POST', '/api/auth/register', 201, {
      ...registration,
      email: 'second-' + randomUUID() + '@example.org',
      phone: phone(),
    });
    const secondCookie = setCookie.split(';')[0];
    assert.notEqual(second.user.id, registered.user.id);
    await request('GET', '/api/auth/profile', 200, null, rotated.accessToken);
    const updated = await request(
      'PATCH',
      '/api/auth/profile',
      200,
      { name: 'Updated Customer' },
      rotated.accessToken,
    );
    assert.equal(updated.name, 'Updated Customer');
    await request('POST', '/api/auth/logout', 204, {}, rotated.accessToken, {
      cookie: rotatedCookie,
    });
    assert.ok(setCookie.includes('Expires=Thu, 01 Jan 1970'));
    await request('GET', '/api/auth/profile', 401, null, rotated.accessToken);
    await request('POST', '/api/auth/refresh', 401, {}, null, { cookie: rotatedCookie });
    const otherSession = await request('POST', '/api/auth/refresh', 200, {}, null, {
      cookie: secondCookie,
    });
    assert.equal(otherSession.user.id, second.user.id);
    await request('POST', '/api/auth/logout', 204, {}, otherSession.accessToken);
    await request('GET', '/api/auth/profile', 401, null, otherSession.accessToken);

    const customer = await request('POST', '/api/auth/login', 200, {
      identifier: registration.phone,
      password,
    });
    assert.equal(customer.user.id, registered.user.id);
    assert.equal(customer.user.name, 'Updated Customer');
    const a = admin.accessToken;
    const c = customer.accessToken;
    await request('GET', '/api/admin/dashboard', 403, null, c);
    await request('GET', '/api/admin/dashboard', 200, null, a);
    await request(
      'PATCH',
      '/api/admin/settings',
      200,
      { deliveryCharge: 3.25, freeDeliveryMinimum: 1000, whatsappNumber: '919876543210' },
      a,
    );
    const category = await request(
      'POST',
      '/api/admin/categories',
      201,
      { name: 'Integration Category', slug: `category-${run}` },
      a,
    );
    const subcategory = await request(
      'POST',
      `/api/admin/categories/${category.id}/subcategories`,
      201,
      { name: 'Integration Subcategory', slug: 'subcategory' },
      a,
    );
    const banner = await request(
      'POST',
      '/api/admin/banners',
      201,
      { title: `Integration ${run}`, sortOrder: 3 },
      a,
    );
    await request('PATCH', `/api/admin/banners/${banner.id}`, 200, { isActive: false }, a);
    await request('DELETE', `/api/admin/banners/${banner.id}`, 204, null, a);

    const productBody = {
      name: `Integration Product ${run}`,
      slug: `product-${run}`,
      categoryId: category.id,
      subcategoryId: subcategory.id,
      description: 'Disposable integration fixture',
      price: 10.2,
      stock: 4,
      variants: [{ id: 'default', name: 'Default', label: 'Default', priceDelta: 2.3 }],
    };
    const product = await request('POST', '/api/admin/products', 201, productBody, a);
    await request('GET', `/api/catalog/products/${productBody.slug}`, 404);
    await request('PATCH', `/api/admin/products/${product.id}`, 200, { isApproved: true }, a);
    await request(
      'PUT',
      `/api/admin/products/${product.id}`,
      200,
      { ...productBody, isBestseller: true },
      a,
    );
    const products = await request(
      'GET',
      `/api/catalog/products?category=${category.slug}&page=1&limit=1`,
      200,
    );
    assert.equal(products[0].id, product.id);

    const line = { productId: product.id, variantId: 'default', quantity: 2 };
    const guest = { 'x-session-key': sessionKey };
    await request('POST', '/api/cart/items', 200, line, null, guest);
    await request('POST', '/api/cart/items', 409, { ...line, quantity: 3 }, null, guest);
    assert.equal((await request('POST', '/api/cart/merge', 200, {}, c, guest)).itemCount, 2);
    const checkout = {
      fullName: 'Integration Customer',
      email,
      phone: '9876543210',
      address: 'Sample Address',
      city: 'Mumbai',
      state: 'Maharashtra',
      pinCode: '400001',
      items: [line],
      total: 0,
    };
    const headers = { ...guest, 'idempotency-key': randomUUID() };
    await request('POST', '/api/orders', 401, checkout, null, headers);
    delete process.env.WHATSAPP_STORE_NUMBER;
    delete process.env.WHATSAPP_NUMBER;
    await pool.execute(
      "UPDATE store_settings SET setting_value='' WHERE setting_key='whatsapp_number'",
    );
    for (const recipient of ['', 'invalid-recipient']) {
      process.env.WHATSAPP_STORE_NUMBER = recipient;
      await request('POST', '/api/orders', 503, checkout, c, headers);
      assert.equal((await request('GET', '/api/cart', 200, null, c)).itemCount, 2);
      assert.equal((await request('GET', '/api/orders/history', 200, null, c)).length, 0);
      const [[{ stock }]] = await pool.execute('SELECT stock FROM products WHERE id=?', [
        product.id,
      ]);
      assert.equal(stock, 4);
    }
    // A reserved fictional North American number used only by the disposable test.
    process.env.WHATSAPP_STORE_NUMBER = '+12025550100';
    const order = await request('POST', '/api/orders', 201, checkout, c, headers);
    assert.equal(order.total, 28.25);
    assert.match(order.whatsappUrl, /^https:\/\/wa\.me\/12025550100\?text=/);
    assert.equal((await request('POST', '/api/orders', 201, checkout, c, headers)).id, order.id);
    assert.equal((await request('GET', '/api/cart', 200, null, c)).itemCount, 0);
    assert.equal(
      (await request('GET', `/api/admin/products/${product.id}`, 200, null, a)).stock,
      2,
    );
    assert.equal((await request('GET', '/api/orders/history', 200, null, c))[0].id, order.id);
    assert.equal(
      (await request('GET', `/api/admin/customers/${customer.user.id}/orders`, 200, null, a))[0].id,
      order.id,
    );
    assert.equal(
      (
        await request(
          'GET',
          `/api/admin/customers?search=${encodeURIComponent(email)}`,
          200,
          null,
          a,
        )
      )[0].id,
      customer.user.id,
    );
    await request(
      'PATCH',
      `/api/admin/orders/${order.id}/status`,
      200,
      { status: 'processing' },
      a,
    );
    await request('PATCH', `/api/admin/orders/${order.id}/status`, 200, { status: 'cancelled' }, a);
    await request('PATCH', `/api/admin/orders/${order.id}/status`, 200, { status: 'cancelled' }, a);
    assert.equal(
      (await request('GET', `/api/admin/products/${product.id}`, 200, null, a)).stock,
      4,
    );
    await request('DELETE', `/api/admin/products/${product.id}`, 204, null, a);
    await request('GET', `/api/catalog/products/${product.id}`, 404);
    assert.equal(
      (await request('GET', `/api/orders/${order.id}`, 200, null, c)).items[0].productId,
      product.id,
    );
    await request('PATCH', `/api/admin/customers/${customer.user.id}`, 200, { isActive: false }, a);
    await request('GET', '/api/orders/history', 401, null, c);
    console.log(
      'MySQL integration passed: health, authentication, admin, catalogue, cart, checkout, stock, order history and cancellation.',
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    'MySQL integration failed:',
    error.message,
    error.stack?.split('\n').find((line) => line.includes('api-mysql.js:')),
  );
  process.exitCode = 1;
});
