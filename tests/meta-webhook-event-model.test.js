const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function runtime({ failNextRaw } = {}) {
  const source = ts.createSourceFile(
    'metaWebhookEvent.model.ts',
    fs.readFileSync(path.join(__dirname, '../src/app/models/metaWebhookEvent.model.ts'), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const claimMethod = source.statements
    .find(ts.isClassDeclaration)
    .members.find(member => member.name?.getText(source) === 'claim');
  const records = new Map();
  const model = vm.runInNewContext(
    ts.transpileModule(`new class { ${claimMethod.getText(source)} }`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    {}
  );
  model.db = {
    raw: async (sql, [eventKey, leaseExpiresAt]) => {
      assert.match(sql, /ON CONFLICT \(event_key\) DO UPDATE/);
      assert.match(sql, /WHERE meta_webhook_events\.status = 'failed'/);
      if (failNextRaw) {
        failNextRaw = false;
        throw new Error('KnexTimeoutError');
      }

      const current = records.get(eventKey);
      if (!current) {
        records.set(eventKey, { status: 'processing', leaseExpiresAt });
        return { rows: [{ event_key: eventKey }] };
      }
      if (current.status === 'failed' || current.leaseExpiresAt <= new Date()) {
        records.set(eventKey, { status: 'processing', leaseExpiresAt });
        return { rows: [{ event_key: eventKey }] };
      }
      return { rows: [] };
    },
  };
  return { model, records, setFailNextRaw: () => { failNextRaw = true; } };
}

test('the PostgreSQL unique event key permits only one concurrent webhook claim', async () => {
  const { model } = runtime();
  const results = await Promise.all([
    model.claim('wamid.atomic', new Date(Date.now() + 120000)),
    model.claim('wamid.atomic', new Date(Date.now() + 120000)),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
});

test('database acquisition errors propagate and the same event can be claimed after recovery', async () => {
  const rt = runtime({ failNextRaw: true });

  await assert.rejects(rt.model.claim('wamid.recovery', new Date(Date.now() + 120000)), /KnexTimeoutError/);
  assert.equal(await rt.model.claim('wamid.recovery', new Date(Date.now() + 120000)), true);
});
