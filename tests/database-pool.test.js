const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function databaseConfig(env) {
  let captured;
  const knexFactory = options => {
    captured = options;
    return {};
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/database.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, {
    exports: {},
    process: { env },
    require(name) {
      if (name === 'knex') return knexFactory;
      if (name === 'dotenv') return { config() {} };
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return captured;
}

test('Lambda Knex pool is bounded to two connections and releases idle connections', () => {
  const config = databaseConfig({
    DATABASE_URL: 'postgres://example.invalid/database',
    LAMBDA_MODE: 'true',
  });

  assert.equal(config.pool.min, 0);
  assert.equal(config.pool.max, 2);
  assert.equal(config.acquireConnectionTimeout, 10000);
  assert.equal(config.pool.idleTimeoutMillis, 30000);
  assert.equal(config.pool.createTimeoutMillis, 10000);
});

test('non-Lambda Knex pool retains the smaller server default', () => {
  const config = databaseConfig({
    DATABASE_URL: 'postgres://example.invalid/database',
    LAMBDA_MODE: 'false',
  });

  assert.equal(config.pool.min, 0);
  assert.equal(config.pool.max, 5);
});
