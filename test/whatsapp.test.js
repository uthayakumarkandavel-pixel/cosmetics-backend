const test = require('node:test');
const assert = require('node:assert/strict');

const { buildWhatsAppMessage } = require('../src/services/orderService');
test('WhatsApp order message includes product, variant, customer address and unconfirmed status', () => {
  const message = buildWhatsAppMessage(
    {
      orderNumber: 'VB-123',
      subtotal: 399,
      deliveryCharge: 49,
      total: 448,
      fullName: 'Demo Customer',
      phone: '9876543210',
      email: null,
      address: '123 Demo Street',
      city: 'Mumbai',
      state: 'Maharashtra',
      pinCode: '400001',
    },
    [{ name: 'Velvet Matte Lipstick', variantName: 'Rosewood', quantity: 1, lineTotal: 399 }],
  );
  const encoded = encodeURIComponent(message);
  assert.match(message, /Velvet Matte Lipstick \(Rosewood\) x 1: INR 399/);
  assert.match(message, /Mumbai, Maharashtra - 400001/);
  assert.match(message, /not paid or confirmed/);
  assert.equal(decodeURIComponent(encoded), message);
  assert.doesNotMatch(encoded, /\u0020/);
});
