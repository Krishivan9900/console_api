const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createRequire } = require('./helpers/module-loader');

function moduleFrom(file, mocks, env = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText, {
    exports,
    process: { env },
    console: { log() {}, error() {} },
    require: createRequire(file, mocks),
  });
  return exports;
}

function webhookPayload(count = 1) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'waba',
      changes: Array.from({ length: count }, (_, index) => ({
        field: 'messages',
        value: {
          metadata: { phone_number_id: `phone-${index % 2}` },
          messages: [{ id: `wamid.${index}`, from: 'sender', type: 'text' }],
        },
      })),
    }],
  };
}

function queueRuntime(response = { Failed: [] }) {
  const commands = [];
  class SQSClient {
    async send(command) {
      commands.push(command.input);
      return response;
    }
  }
  class SendMessageBatchCommand {
    constructor(input) {
      this.input = input;
    }
  }
  const exports = moduleFrom('src/app/services/metaWebhookQueue.service.js', {
    'node:crypto': require('node:crypto'),
    '@aws-sdk/client-sqs': { SQSClient, SendMessageBatchCommand },
  }, { META_WEBHOOK_QUEUE_URL: 'https://sqs.example/queue.fifo' });
  return { exports, commands };
}

test('Meta webhooks are split by receiving number and sent as bounded FIFO batches', async () => {
  const runtime = queueRuntime();
  const count = await runtime.exports.enqueueMetaWebhook(webhookPayload(12));

  assert.equal(count, 12);
  assert.equal(runtime.commands.length, 2);
  assert.equal(runtime.commands[0].Entries.length, 10);
  assert.equal(runtime.commands[1].Entries.length, 2);
  const first = runtime.commands[0].Entries[0];
  const second = runtime.commands[0].Entries[1];
  assert.notEqual(first.MessageGroupId, second.MessageGroupId);
  assert.equal(first.MessageDeduplicationId.length, 64);
  assert.equal(JSON.parse(first.MessageBody).entry[0].changes.length, 1);
});

test('partial SQS enqueue failures are surfaced so Meta receives a retryable response', async () => {
  const runtime = queueRuntime({ Failed: [{ Id: 'webhook-0', Code: 'ServiceUnavailable' }] });

  await assert.rejects(runtime.exports.enqueueMetaWebhook(webhookPayload()), /SQS rejected/);
});

test('SQS batch processing reports only records that failed processing', async () => {
  const runtime = queueRuntime();
  const result = await runtime.exports.processMetaWebhookRecords([
    { messageId: 'ok', body: JSON.stringify({ id: 1 }) },
    { messageId: 'bad', body: JSON.stringify({ id: 2 }) },
    { messageId: 'invalid-json', body: '{' },
  ], async payload => {
    if (payload.id === 2) throw new Error('Transient database failure');
  });

  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    batchItemFailures: [
      { itemIdentifier: 'bad' },
      { itemIdentifier: 'invalid-json' },
    ],
  });
});

function webhookController(enqueueMetaWebhook) {
  const source = ts.createSourceFile(
    'controller.js',
    fs.readFileSync(path.join(__dirname, '../src/app/http/controllers/message.controller.js'), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const declaration = source.statements.find(ts.isClassDeclaration);
  const constructor = declaration.members.find(member => member.kind === ts.SyntaxKind.Constructor);
  return vm.runInNewContext(
    ts.transpileModule(`new class { ${constructor.getText(source)} }`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    {
      console: { log() {}, error() {}, info() {}, warn() {} },
      Controller_1: { successResponse: () => {}, tryCatchAsync: fn => fn },
      HttpStatusCode_1: { HttpStatusCode: { OK: 200 } },
      message_service_1: { default: {} },
      HTTP400Error_1: { default: class extends Error {} },
      uuid_1: require('uuid'),
      chatbot_service_1: {},
      meta_service_1: { default: {} },
      fpoLeadImport_service_1: {},
      metaWebhookQueue_service_1: { enqueueMetaWebhook },
    }
  );
}

test('HTTP webhook acknowledgement waits until SQS has accepted the event', async () => {
  let resolveEnqueue;
  const controller = webhookController(() => new Promise(resolve => {
    resolveEnqueue = resolve;
  }));
  let responseStatus;
  const response = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(body) {
      return body;
    },
  };

  const handling = controller.handleWebhook({ body: webhookPayload() }, response);
  await Promise.resolve();
  assert.equal(responseStatus, undefined);
  resolveEnqueue(1);
  await handling;
  assert.equal(responseStatus, 200);
});

test('HTTP webhook responds with a retryable error when durable enqueue fails', async () => {
  const controller = webhookController(async () => {
    throw new Error('SQS unavailable');
  });
  let responseStatus;
  const response = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(body) {
      return body;
    },
  };

  await controller.handleWebhook({ body: webhookPayload() }, response);
  assert.equal(responseStatus, 503);
});

test('WhatsApp uploads use a separate FIFO group per job and keep documents and senders off SQS', async () => {
  const { exports: queue, commands } = queueRuntime();
  for (const offset of [0, 0, 10]) await queue.enqueueLeadImport('job', offset);
  const [a, b, c] = commands.map(command => command.Entries[0]);
  assert.deepEqual(JSON.parse(a.MessageBody), { kind: 'whatsapp-lead-import', jobId: 'job' });
  assert.equal(a.MessageGroupId, 'import-job');
  assert.equal(a.MessageDeduplicationId, b.MessageDeduplicationId);
  assert.notEqual(a.MessageDeduplicationId, c.MessageDeduplicationId);
  await queue.enqueueMetaWebhook({ ...webhookPayload(), kind: 'whatsapp-lead-import', jobId: 'spoof' });
  assert.equal(JSON.parse(commands.at(-1).Entries[0].MessageBody).kind, undefined);
});
