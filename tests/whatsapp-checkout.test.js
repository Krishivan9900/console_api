'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const axios = require('axios');

test('WhatsApp checkout binds each review to the sender, business number and submitted catalogue cart', async t => {
  const mongo = await MongoMemoryServer.create({ binary: { version: '8.0.17' } });
  process.env.MONGODB_URI = mongo.getUri('checkout_test');
  process.env.KRISHIVAN_INTERNAL_API_KEY = 'local-test-key';
  process.env.FARMER_SERVICE_BASE_URL = 'http://127.0.0.1:3999/farmer-function';
  t.after(async () => { await mongoose.disconnect(); await mongo.stop(); });
  const owner = '919100000001', partner = '919100000002';
  const accounts = require('../src/app/services/dashboardUploader');
  t.mock.method(accounts, 'findDashboardUploader', async sender =>
    sender === owner ? { role: 'fpo' } : sender === partner ? { role: 'vle' } : null);
  const { handle } = require('../src/app/services/whatsappCheckout.service');
  const drafts = require('../src/app/models/whatsappCheckout.model');
  const { connectMongo } = require('../src/database/mongo.database');
  await connectMongo();
  await mongoose.connection.collection('product_variants').insertOne({
    source: 'marketplace', meta_status: 'synced', catalog_id: 'catalog', retailer_id: 'item',
    marketplace_id: 'exact-variant', variant_id: 'fallback', price: 1,
  });
  const requests = [];
  let failOnce = false;
  t.mock.method(axios, 'post', async (url, body, options) => {
    requests.push({ url, body, headers: options.headers });
    if (url.endsWith('/preview')) return { status: 200, data: { success: true, data: {
      cart: [{ product_name: 'Seeds', variantName: '5 kg', qty: 2, price: 118 }],
      customer_name: 'Buyer', contact_phone: '9876543210', delivery_address: body.delivery_address,
      total_price: 296, delivery_charges: 60, quote_id: 'a'.repeat(64),
    } } };
    if (failOnce) { failOnce = false; throw new Error('Connection lost after submission'); }
    return { status: 201, data: { success: true, orderId: 'ORD-1', invoice: { id: 'invoice', prefix: 'KV-', number: '1' }, data: { total_price: 296 } } };
  });
  let n = 0;
  const send = (from, message, receiver = 'business') => handle({ from, id: 'wamid.' + ++n, ...message }, receiver, { verified: true });
  const cart = { type: 'order', order: { catalog_id: 'catalog', product_items: [{ product_retailer_id: 'item', quantity: 2, item_price: 1 }] } };
  const text = body => ({ type: 'text', text: { body } });
  const address = text('Test village 506001');
  const tap = (review, index = 0) => ({ type: 'interactive', interactive: { button_reply: review.interactive.action.buttons[index].reply } });

  assert.equal(await send('customer', cart), null);
  assert.match((await handle({ ...cart, from: owner, id: 'unsigned' }, 'business')).text, /verify/);
  assert.equal(await drafts.countDocuments(), 0);
  assert.equal(await send(owner, text('menu')), null);
  assert.match((await send(owner, cart)).text, /FPO/);
  const review = await send(owner, address);
  assert.match(review.interactive.body.text, /₹296.00/);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/api\/fpo\/orders\/preview$/);
  assert.deepEqual(requests[0].body.cart, [{ marketplace_id: 'exact-variant', qty: 2 }]);
  assert.equal(requests[0].headers['X-WhatsApp-Sender'], owner);
  assert.equal(requests[0].headers['X-Internal-Api-Key'], 'local-test-key');
  assert.match((await send(owner, tap(review), 'another-business')).text, /no longer active/);
  assert.match((await send(partner, tap(review))).text, /no longer active/);
  assert.match((await handle({ ...tap(review), from: owner, id: 'unsigned' }, 'business')).text, /verify/);
  assert.match((await send(owner, tap(review, 1))).text, /cancelled/);
  assert.match((await send(owner, tap(review))).text, /no longer active/);
  assert.equal(requests.length, 1);

  await send(owner, cart);
  const fresh = await send(owner, address);
  assert.match((await send(owner, tap(review))).text, /no longer active/);
  failOnce = true;
  const retry = await send(owner, tap(fresh));
  assert.match(retry.interactive.body.text, /pending/);
  const success = await send(owner, tap(retry));
  assert.match(success.text, /ORD-1.*KV-1.*Purchase Invoices/);
  assert.deepEqual(requests[2], requests[3]);
  assert.match(requests[3].url, /\/api\/fpo\/orders$/);
  assert.match(requests[3].headers['Idempotency-Key'], /:checkout$/);
  assert.equal(requests[3].body.quote_id, 'a'.repeat(64));
  assert.deepEqual(await send(owner, tap(fresh)), success);
  assert.equal(requests.length, 4);

  assert.match((await send(partner, cart)).text, /mobile/);
  assert.match((await send(partner, text('bad'))).text, /mobile/);
  assert.match((await send(partner, text('9876543210'))).text, /address/);
  const farmerReview = await send(partner, address);
  assert.match(farmerReview.interactive.body.text, /Farmer purchase/);
  assert.match((await send(partner, tap(farmerReview))).text, /ORD-1/);
  assert.match(requests.at(-1).url, /\/api\/vle\/farmers\/9876543210\/requirements$/);
  assert.equal(requests.at(-1).headers['X-WhatsApp-Sender'], partner);
  await send(owner, cart);
  const expired = await send(owner, address);
  await drafts.updateMany({}, { $set: { expiresAt: new Date(0) } });
  assert.match((await send(owner, tap(expired))).text, /no longer active/);
  assert.match((await send(owner, { ...cart, order: { ...cart.order, catalog_id: 'unrelated' } })).text, /could not be booked/);

  await send(owner, cart);
  axios.post.mock.mockImplementationOnce(async () => { throw new Error('Preview timeout'); });
  assert.match((await send(owner, address)).text, /Send the address again/);
  const afterTimeout = await send(owner, address);
  axios.post.mock.mockImplementationOnce(async () => ({ status: 409 }));
  assert.match((await send(owner, tap(afterTimeout))).text, /changed/);
  assert.match((await send(owner, tap(afterTimeout))).text, /no longer active/);

  for (const [language, place] of [['hi', 'ऑर्डर दें'], ['te', 'ఆర్డర్ చేయండి'], ['kn', 'ಆರ್ಡರ್ ಮಾಡಿ']]) {
    await handle({ ...cart, from: owner, id: 'cart-' + language }, 'business', { language, verified: true });
    const translated = await send(owner, address);
    assert.equal(translated.interactive.action.buttons[0].reply.title, place);
    assert.ok(translated.interactive.action.buttons.every(b => b.reply.title.length <= 20));
    assert.match((await send(owner, tap(translated))).text, /ORD-1.*KV-1.*Purchase Invoices/);
  }
});
