const assert = require('node:assert/strict');
const { test } = require('node:test');
const mongoose = require('mongoose');
const metaWebhookEventModel = require('../src/app/models/metaWebhookEvent.model');

function isClaimable(record, filter) {
  if (record.event_key !== filter.event_key) return false;
  return filter.$or.some(condition => (
    condition.status
      ? record.status === condition.status
      : record.lease_expires_at && record.lease_expires_at <= condition.lease_expires_at.$lte
  ));
}

async function withFakeCollection(records, run) {
  const previousReadyState = mongoose.connection.readyState;
  const originalFindOneAndUpdate = metaWebhookEventModel.findOneAndUpdate;
  const originalCreate = metaWebhookEventModel.create;
  const originalUpdateOne = metaWebhookEventModel.updateOne;

  try {
    mongoose.connection.readyState = 1;
    metaWebhookEventModel.findOneAndUpdate = (filter, update) => ({
      exec: async () => {
        const record = records.get(filter.event_key);
        if (!record || !isClaimable(record, filter)) return null;
        if (update.$set) Object.assign(record, update.$set);
        if (update.$inc) {
          for (const [field, amount] of Object.entries(update.$inc)) {
            record[field] = (record[field] || 0) + amount;
          }
        }
        return record;
      },
    });
    metaWebhookEventModel.create = async record => {
      if (records.has(record.event_key)) {
        throw Object.assign(new Error('Duplicate event key'), { code: 11000 });
      }
      records.set(record.event_key, record);
      return record;
    };
    metaWebhookEventModel.updateOne = (filter, update) => ({
      exec: async () => {
        const record = records.get(filter.event_key);
        if (!record || record.status !== filter.status) return { matchedCount: 0 };
        Object.assign(record, update.$set);
        return { matchedCount: 1 };
      },
    });
    await run();
  } finally {
    metaWebhookEventModel.findOneAndUpdate = originalFindOneAndUpdate;
    metaWebhookEventModel.create = originalCreate;
    metaWebhookEventModel.updateOne = originalUpdateOne;
    mongoose.connection.readyState = previousReadyState;
  }
}

test('Mongo unique event keys permit only one concurrent webhook claim', async () => {
  await withFakeCollection(new Map(), async () => {
    const lease = new Date(Date.now() + 120000);
    const results = await Promise.all([
      metaWebhookEventModel.claim('wamid.atomic', lease),
      metaWebhookEventModel.claim('wamid.atomic', lease),
    ]);

    assert.equal(results.filter(Boolean).length, 1);
  });
});

test('failed and expired webhook claims can be retried', async () => {
  const records = new Map([
    ['wamid.failed', { event_key: 'wamid.failed', status: 'failed', attempt_count: 1 }],
    ['wamid.expired', {
      event_key: 'wamid.expired',
      status: 'processing',
      attempt_count: 1,
      lease_expires_at: new Date(Date.now() - 1000),
    }],
  ]);
  await withFakeCollection(records, async () => {
    const lease = new Date(Date.now() + 120000);
    assert.equal(await metaWebhookEventModel.claim('wamid.failed', lease), true);
    assert.equal(await metaWebhookEventModel.claim('wamid.expired', lease), true);
    assert.equal(records.get('wamid.failed').attempt_count, 2);
    assert.equal(records.get('wamid.expired').attempt_count, 2);
  });
});

test('processing completion requires an active claim and clears lease state', async () => {
  const records = new Map([['wamid.complete', {
    event_key: 'wamid.complete',
    status: 'processing',
    lease_expires_at: new Date(Date.now() + 120000),
  }]]);
  await withFakeCollection(records, async () => {
    await metaWebhookEventModel.markProcessed('wamid.complete');
    assert.equal(records.get('wamid.complete').status, 'completed');
    assert.equal(records.get('wamid.complete').lease_expires_at, null);
    assert(records.get('wamid.complete').processed_at instanceof Date);
    await assert.rejects(metaWebhookEventModel.markProcessed('missing'), /claim was lost/);
  });
});

test('failed webhook claims are released with a bounded error name', async () => {
  const records = new Map([['wamid.failed', {
    event_key: 'wamid.failed',
    status: 'processing',
    lease_expires_at: new Date(Date.now() + 120000),
  }]]);
  await withFakeCollection(records, async () => {
    await metaWebhookEventModel.markFailed('wamid.failed', 'x'.repeat(150));
    assert.equal(records.get('wamid.failed').status, 'failed');
    assert.equal(records.get('wamid.failed').lease_expires_at, null);
    assert.equal(records.get('wamid.failed').last_error.length, 120);
  });
});
