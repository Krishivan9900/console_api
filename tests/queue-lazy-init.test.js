const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createRequire } = require('./helpers/module-loader');

function loadQueue(file, getterName) {
  let queueCreations = 0;
  let redisRequests = 0;

  class Queue {
    constructor(name, options) {
      queueCreations++;
      this.name = name;
      this.options = options;
    }

    on() {
      return this;
    }
  }

  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText, {
    exports,
    require: createRequire(file, {
      bullmq: { Queue },
      '@surefy/config/redis.config': { getRedisQueueConnection: () => { redisRequests++; return {}; } },
      '@surefy/console/interfaces/message.interface': {},
    }),
  });

  assert.equal(queueCreations, 0);
  assert.equal(redisRequests, 0);
  const queue = exports[getterName]();
  assert.equal(queueCreations, 1);
  assert.equal(redisRequests, 1);
  assert.equal(exports[getterName](), queue);
}

test('BullMQ producer queues create one shared queue client only when used', () => {
  loadQueue('src/queues/bulkMessageSend.queue.js', 'getBulkMessageSendQueue');
  loadQueue('src/queues/contactImport.queue.js', 'getContactImportQueue');
  loadQueue('src/queues/campaignExecution.queue.js', 'getCampaignExecutionQueue');
});
