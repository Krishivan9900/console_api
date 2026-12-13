const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { moduleFrom } = require('./helpers/lambda-runtime');

function controller(enqueueWebhook, env = { QUEUE_BACKEND: 'sqs' }) {
  const source = ts.createSourceFile('controller.ts', fs.readFileSync('src/app/http/controllers/message.controller.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const method = source.statements.find(ts.isClassDeclaration).members.find(m => m.name?.getText(source) === 'handleWebhook');
  return vm.runInNewContext(ts.transpileModule(`new class { ${method.getText(source)} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    process: { env }, console: { error() {} },
    require: () => ({ enqueueWebhook }),
  });
}

test('Meta receives 200 only after durable enqueue; enqueue failures return 503 for redelivery', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const responses = [];
  const response = { status(code) { responses.push(code); return this; }, json() {} };
  const work = controller(() => pending).handleWebhook({ body: {} }, response);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(responses.length, 0);
  finish();
  await work;
  assert.deepEqual(responses, [200]);
  await controller(async () => { throw new Error('SQS unavailable'); }).handleWebhook({ body: {} }, response);
  assert.deepEqual(responses, [200, 503]);
});

test('Lambda with no queue backend never acknowledges unfinished webhook work', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const responses = [];
  const response = { status(code) { responses.push(code); return this; }, json() {} };
  const env = { AWS_LAMBDA_FUNCTION_NAME: 'test-api' };
  const handler = controller(() => pending, env);
  handler.processWebhookPayload = () => { throw new Error('Inline webhook processing must not run in Lambda'); };
  const work = handler.handleWebhook({ body: {} }, response);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(responses, []);
  finish();
  await work;
  assert.deepEqual(responses, [200]);

  await controller(async () => { throw new Error('Missing Lambda queue configuration'); }, env)
    .handleWebhook({ body: {} }, response);
  assert.deepEqual(responses, [200, 503]);
});

test('webhooks split into bounded records with stable deduplication IDs', async () => {
  const jobs = [];
  const { enqueueWebhook } = moduleFrom('src/queues/webhook.queue.ts', {
    './factory': { createQueue: () => ({ add: async (...args) => jobs.push(args) }) },
  });
  const payload = { entry: [{ changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'number' }, contacts: [{ profile: { name: 'A' } }],
    messages: [{ id: 'a', timestamp: '1' }, { id: 'b', timestamp: '2' }],
    statuses: [{ id: 'outbound', status: 'delivered', timestamp: '3' }],
  } }] }] };
  await enqueueWebhook(payload);
  await enqueueWebhook(payload);
  assert.equal(jobs.length, 6);
  for (let i = 0; i < 3; i++) {
    assert.equal(jobs[i][2].jobId, jobs[i + 3][2].jobId);
    const value = jobs[i][1].entry[0].changes[0].value;
    assert.equal(value.messages.length + value.statuses.length, 1);
    assert.equal(value.metadata.phone_number_id, 'number');
  }
});
