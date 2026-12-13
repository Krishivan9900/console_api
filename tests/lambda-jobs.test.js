const assert = require('node:assert/strict');
const { test } = require('node:test');
const { moduleFrom } = require('./helpers/lambda-runtime');
const types = moduleFrom('src/queues/types.ts', {});

function runtime(work) {
  const state = { id: 'job', queue: 'bulk-message-send', token: 'first', status: 'waiting', checkpoint: {} };
  const calls = { work: 0, continued: 0, published: 0 };
  const module = moduleFrom('src/lambda/jobs.ts', {
    './bootstrap': { initializeEnvironment: async () => {} },
    '../runtime/temporaryFiles': { withTemporaryFiles: work => work() },
    '../queues/types': types,
    '../queues/sqs.queue': {
      readJob: async () => ({ ...state }),
      updateJob: async (_queue, _id, changes) => Object.assign(state, changes),
      loadJobData: async () => ({ messages: [] }),
      continueJob: async () => { calls.continued++; state.token = 'next'; state.status = 'waiting'; },
      publishJob: async () => { calls.published++; state.status = 'waiting'; },
    },
    '../queues/processors/bulkMessageSend.processor': { processBulkMessageSend: async job => { calls.work++; return work(job); } },
  });
  return { ...module, state, calls };
}
const event = (token = 'first', count = 1, length = 1) => ({ Records: Array.from({ length }, (_, i) => ({
  messageId: 'record-' + i, body: JSON.stringify({ queue: 'bulk-message-send', id: 'job', token }),
  attributes: { ApproximateReceiveCount: String(count) },
})) });
const context = { getRemainingTimeInMillis: () => 85000 };

test('completed jobs are skipped on duplicate delivery', async () => {
  const rt = runtime(async () => {});
  assert.equal((await rt.handler(event(), context)).batchItemFailures.length, 0);
  assert.equal(rt.state.status, 'completed');
  await rt.handler(event(), context);
  assert.equal(rt.calls.work, 1);
});

test('a checkpoint survives continuation and stale SQS deliveries cannot repeat work', async () => {
  const rt = runtime(async job => {
    assert.equal(job.shouldYield(), true);
    await job.saveCheckpoint({ offset: 50 });
    throw new types.ContinueJob();
  });
  await rt.handler(event(), context);
  assert.equal(rt.calls.continued, 1);
  assert.equal(rt.state.checkpoint.offset, 50);
  await rt.handler(event('first'), context);
  assert.equal(rt.calls.work, 1);
  rt.state.status = 'pending-send';
  await rt.handler(event('first'), context);
  assert.equal(rt.calls.published, 1);
});

test('worker failure reports failed and unprocessed FIFO records and marks terminal failures', async () => {
  const rt = runtime(async () => { throw new Error('temporary failure'); });
  const response = await rt.handler(event('first', 5, 2), context);
  assert.deepEqual(Array.from(response.batchItemFailures, x => x.itemIdentifier), ['record-0', 'record-1']);
  assert.equal(rt.state.status, 'failed');
  assert.equal(rt.calls.work, 1);
});

test('bulk message continuation resumes after the stored offset and uses stable message IDs', async () => {
  const sent = [];
  const { processBulkMessageSend } = moduleFrom('src/queues/processors/bulkMessageSend.processor.ts', {
    '../types': types,
    '@surefy/console/services/message.service': { sendMessage: async data => { sent.push(data.messageUUID); return {}; } },
    '@surefy/console/app/models/user.model': { findById: async () => ({ id: 'user' }) },
  });
  let checkpoint;
  const messages = Array.from({ length: 52 }, (_, i) => ({ messageUUID: 'id-' + i, to: String(i), type: 'text' }));
  const result = await processBulkMessageSend({
    data: { userId: 'user', messages }, checkpoint: { offset: 50, results: { total: 52, successful: 50, failed: 0, errors: [] } },
    shouldYield: () => false, saveCheckpoint: async value => { checkpoint = value; }, updateProgress: async () => {},
  });
  assert.deepEqual(sent, ['id-50', 'id-51']);
  assert.equal(checkpoint.offset, 52);
  assert.equal(result.successful, 52);
});
