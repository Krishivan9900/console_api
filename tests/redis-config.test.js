const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createRequire } = require('./helpers/module-loader');

function redisRuntime(env = {}) {
  const connections = [];
  const errors = [];
  const logs = [];

  class RedisMock {
    constructor(...args) {
      this.args = args;
      this.listeners = new Map();
      connections.push(this);
    }

    on(event, listener) {
      this.listeners.set(event, listener);
      return this;
    }

    emit(event, value) {
      this.listeners.get(event)?.(value);
    }
  }

  const exports = {};
  const source = fs.readFileSync(
    path.join(__dirname, '../library/surefy/src/config/redis.config.js'),
    'utf8'
  );
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, {
    exports,
    process: { env },
    console: {
      log: (...args) => logs.push(args),
      error: (...args) => errors.push(args),
    },
    require: createRequire('library/surefy/src/config/redis.config.js', {
      'dotenv/config': {},
      ioredis: RedisMock,
    }),
  });

  return { exports, connections, errors, logs };
}

test('Redis connections are lazy, shared, TLS-capable, and have producer/worker retry policies', () => {
  const runtime = redisRuntime({
    LAMBDA_MODE: 'true',
    REDIS_URL: 'rediss://user:secret@redis.example:6380/0',
  });

  assert.equal(runtime.connections.length, 0);
  const producer = runtime.exports.getRedisQueueConnection();
  assert.equal(runtime.exports.getRedisQueueConnection(), producer);
  const worker = runtime.exports.getRedisWorkerConnection();
  assert.equal(runtime.exports.getRedisWorkerConnection(), worker);
  assert.equal(runtime.connections.length, 2);
  assert.equal(producer.args[0], 'rediss://user:secret@redis.example:6380/0');
  assert.equal(producer.args[1].maxRetriesPerRequest, 1);
  assert.equal(producer.args[1].connectTimeout, 5000);
  assert.equal(producer.args[1].retryStrategy(2), 200);
  assert.equal(worker.args[1].maxRetriesPerRequest, null);
});

test('Redis errors are safely logged and the shared client remains available after recovery', () => {
  const runtime = redisRuntime({ REDIS_URL: 'rediss://redis.example:6380/0' });
  const connection = runtime.exports.getRedisQueueConnection();

  connection.emit('error', new Error('connect ETIMEDOUT'));
  connection.emit('ready');

  assert.equal(runtime.errors.length, 1);
  assert.deepEqual(runtime.errors[0], ['Redis connection error:', 'connect ETIMEDOUT']);
  assert.equal(runtime.logs.length, 1);
  assert.equal(runtime.exports.getRedisQueueConnection(), connection);
});

test('Lambda does not silently default BullMQ to localhost', () => {
  const runtime = redisRuntime({ LAMBDA_MODE: 'true' });

  assert.throws(() => runtime.exports.getRedisQueueConnection(), /REDIS_URL or REDIS_HOST/);
});
