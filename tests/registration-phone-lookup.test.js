const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const userModel = require('../src/app/models/user.model');
const contactModel = require('../src/app/models/contact.mongodb.model');

function matches(record, query) {
  return Object.entries(query).every(([key, expected]) => {
    if (key === '$or') return expected.some(condition => matches(record, condition));
    if (expected && typeof expected === 'object' && '$in' in expected) {
      return expected.$in.includes(record[key]);
    }
    if (expected === null) return record[key] == null;
    return record[key] === expected;
  });
}

async function withMockFindOne(model, records, run) {
  const previousReadyState = mongoose.connection.readyState;
  const originalFindOne = model.findOne;
  try {
    mongoose.connection.readyState = 1;
    model.findOne = query => ({
      select() { return this; },
      lean: () => ({
        exec: async () => records.find(record => matches(record, query)) || null,
      }),
    });
    await run();
  } finally {
    model.findOne = originalFindOne;
    mongoose.connection.readyState = previousReadyState;
  }
}

test('WhatsApp and national phone numbers find the same user in new and legacy storage formats', async () => {
  for (const storedPhone of ['9372597458', '919372597458']) {
    const user = { id: 'fpo', phone: storedPhone };
    await withMockFindOne(userModel, [user], async () => {
      for (const input of ['9372597458', '919372597458', '+91 93725 97458']) {
        assert.equal((await userModel.findByPhone(input)).id, 'fpo');
        assert.equal((await userModel.findByEmailOrPhone(input)).id, 'fpo');
      }
    });
  }
});

test('10-digit numbers starting with 91 remain complete when looked up from WhatsApp', async () => {
  await withMockFindOne(userModel, [{ id: 'user', phone: '9123456789' }], async () => {
    assert.equal((await userModel.findByPhone('9123456789')).id, 'user');
    assert.equal((await userModel.findByPhone('919123456789')).id, 'user');
  });
});

test('national user phones still find WhatsApp contacts for registration metadata updates', async () => {
  await withMockFindOne(contactModel.model, [
    { id: 'deleted', phone_number: '9372597458', deleted_at: new Date() },
    { id: 'active', phone_number: '919372597458' },
  ], async () => {
    assert.equal((await contactModel.findByUserPhoneNumber('9372597458')).id, 'active');
  });
});

test('email login and non-Indian international numbers retain their meaning', async () => {
  await withMockFindOne(userModel, [
    { id: 'phone-user', phone: '1234567890' },
    { id: 'email-user', email: 'owner1234567890@example.test' },
    { id: 'international-user', phone: '14155552671' },
    { id: 'deleted-user', phone: '9372597458', deleted_at: new Date() },
  ], async () => {
    assert.equal((await userModel.findByEmailOrPhone('owner1234567890@example.test')).id, 'email-user');
    assert.equal((await userModel.findByPhone('+1 415 555 2671')).id, 'international-user');
    assert.equal(await userModel.findByPhone('4155552671'), null);
    assert.equal(await userModel.findByEmailOrPhone('919372597458'), null);
  });
});
