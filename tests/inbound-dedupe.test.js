const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function runtime({ failures = [] } = {}) {
  const source = ts.createSourceFile(
    'message.js',
    fs.readFileSync(path.join(__dirname, '../src/app/services/message.service.js'), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const methods = source.statements
    .find(ts.isClassDeclaration)
    .members
    .filter(member => ['claimInboundMessage', 'completeInboundMessage', 'failInboundMessage'].includes(member.name?.getText(source)));
  const states = new Map();
  const eventModel = {
    claim: async key => {
      if (failures.length) throw failures.shift();
      const state = states.get(key);
      if (state === 'processing' || state === 'completed') return false;
      states.set(key, 'processing');
      return true;
    },
    markProcessed: async key => states.set(key, 'completed'),
    markFailed: async key => states.set(key, 'failed'),
  };
  const service = vm.runInNewContext(
    ts.transpileModule(`new class { ${methods.map(method => method.getText(source)).join('\n')} }`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    { MetaWebhookEventModel: eventModel, metaWebhookEvent_model_1: { default: eventModel } }
  );

  return { service, states };
}

test('concurrent duplicate WAMIDs produce one database claim', async () => {
  const { service, states } = runtime();
  const results = await Promise.all([
    service.claimInboundMessage('wamid.same'),
    service.claimInboundMessage('wamid.same'),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(states.get('wamid.same'), 'processing');
});

test('a Knex acquisition timeout is surfaced and the WAMID can be claimed after recovery', async () => {
  const timeout = new Error('pool exhausted');
  timeout.name = 'KnexTimeoutError';
  const { service } = runtime({ failures: [timeout] });

  await assert.rejects(service.claimInboundMessage('wamid.retry'), {
    name: 'KnexTimeoutError',
  });
  assert.equal(await service.claimInboundMessage('wamid.retry'), true);
});

test('a failed webhook claim is released for a later SQS retry', async () => {
  const { service, states } = runtime();

  assert.equal(await service.claimInboundMessage('wamid.failed'), true);
  await service.failInboundMessage('wamid.failed', new Error('Transient database error'));
  assert.equal(states.get('wamid.failed'), 'failed');
  assert.equal(await service.claimInboundMessage('wamid.failed'), true);
});
