const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const MongooseBaseModel = require('../src/app/models/mongooseBase.model');
const userModel = require('../src/app/models/user.model');
const userDataModel = require('../src/app/models/userData.model');
const contactModel = require('../src/app/models/contact.mongodb.model');

test('Mongo base model creates UUID-backed records and updates by public ID', async () => {
  const previousReadyState = mongoose.connection.readyState;
  const mockMongooseModel = {
    create: async data => ({ toObject: () => data }),
    findOneAndUpdate: (query, update) => ({
      lean: () => ({ exec: async () => ({ id: query.id, ...update.$set }) }),
    }),
  };
  const model = new MongooseBaseModel(mockMongooseModel);
  const originalCreate = mockMongooseModel.create;
  const originalUpdate = mockMongooseModel.findOneAndUpdate;
  let inserted;
  let updateQuery;
  let updateValues;
  try {
    mongoose.connection.readyState = 1;
    mockMongooseModel.create = async data => {
      inserted = data;
      return { toObject: () => data };
    };
    mockMongooseModel.findOneAndUpdate = (query, update) => {
      updateQuery = query;
      updateValues = update.$set;
      return {
        lean: () => ({ exec: async () => ({ id: query.id, ...updateValues }) }),
      };
    };

    const created = await model.create({ name: 'Test' });
    assert.match(created.id, /^[0-9a-f-]{36}$/i);
    assert.equal(inserted.name, 'Test');

    const updated = await model.update(created.id, { name: 'Updated' });
    assert.deepEqual(updateQuery, { id: created.id });
    assert.equal(updateValues.name, 'Updated');
    assert.equal(updated.name, 'Updated');
    assert.equal(updateValues.id, undefined);
  } finally {
    mockMongooseModel.create = originalCreate;
    mockMongooseModel.findOneAndUpdate = originalUpdate;
    mongoose.connection.readyState = previousReadyState;
  }
});

test('user lookup searches national and country-code phone variants', async () => {
  const previousReadyState = mongoose.connection.readyState;
  const originalFindOne = userModel.findOne;
  let conditions;
  try {
    mongoose.connection.readyState = 1;
    userModel.findOne = query => {
      conditions = query;
      return { select() { return this; }, lean: () => ({ exec: async () => null }) };
    };

    await userModel.findByPhone('919876543210');
    assert.deepEqual(conditions.phone.$in, ['919876543210', '9876543210', '+919876543210']);
  } finally {
    userModel.findOne = originalFindOne;
    mongoose.connection.readyState = previousReadyState;
  }
});

test('dedicated user_data model uses its own collection and mobile number lookup', async () => {
  assert.equal(userDataModel.collection.name, 'user_data');
  assert(userDataModel.schema.path('mobile_number'));
  assert(userDataModel.schema.path('role'));
  assert(userDataModel.schema.path('isActive'));
  assert.equal(userDataModel.schema.options.timestamps.updatedAt, 'updatedAt');
});

test('user model declares core fields, role validation and nullable unique contacts', () => {
  assert.equal(userModel.collection.name, 'users');
  assert(userModel.schema.path('email'));
  assert(userModel.schema.path('phone'));
  assert(userModel.schema.path('location'));
  assert(userModel.schema.path('role').enumValues.includes('farmer'));
  assert(userModel.schema.path('role').enumValues.includes('vle'));
  assert.equal(userModel.schema.options.timestamps.createdAt, 'created_at');
  const emailIndex = userModel.schema.indexes().find(([fields]) => fields.email === 1);
  const phoneIndex = userModel.schema.indexes().find(([fields]) => fields.phone === 1);
  assert.equal(emailIndex[1].unique, true);
  assert.equal(emailIndex[1].partialFilterExpression.email.$type, 'string');
  assert.equal(phoneIndex[1].unique, true);
  assert.equal(phoneIndex[1].partialFilterExpression.phone.$type, 'string');
});

test('contact filters build Mongo queries and return paginated records with a total', async () => {
  const previousReadyState = mongoose.connection.readyState;
  const originalFind = contactModel.model.find;
  const originalCount = contactModel.model.countDocuments;
  let conditions;
  try {
    mongoose.connection.readyState = 1;
    contactModel.model.find = query => {
      conditions = query;
      const result = {
        sort() { return this; },
        skip(value) { this.offset = value; return this; },
        limit(value) { this.pageSize = value; return this; },
        select() { return this; },
        lean() { return this; },
        exec: async () => [{ id: 'contact-2' }],
      };
      return result;
    };
    contactModel.model.countDocuments = query => ({
      exec: async () => {
        assert.deepEqual(query, conditions);
        return 21;
      },
    });

    const result = await contactModel.findWithFilters('user-1', {
      search: 'Ann',
      attributes: { crop: 'corn' },
      exclude_invalid: true,
    }, { companyId: 'company-1', ids: ['contact-2'], page: 2, limit: 10, paginate: true });

    assert.equal(conditions.user_id, 'user-1');
    assert.equal(conditions.company_id, 'company-1');
    assert.deepEqual(conditions.id, { $in: ['contact-2'] });
    assert.deepEqual(conditions['attributes.crop'], 'corn');
    assert(conditions.$and.some(condition => condition.is_valid === true));
    assert(conditions.$and.some(condition => condition.$or?.[0]?.name?.$regex === 'Ann'));
    assert.equal(result.contacts[0].id, 'contact-2');
    assert.equal(result.total, 21);
  } finally {
    contactModel.model.find = originalFind;
    contactModel.model.countDocuments = originalCount;
    mongoose.connection.readyState = previousReadyState;
  }
});
