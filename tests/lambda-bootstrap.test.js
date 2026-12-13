const assert = require('node:assert/strict');
const { test } = require('node:test');
const { moduleFrom } = require('./helpers/lambda-runtime');

const queueSettings = {
  JOB_STATE_TABLE: 'test-jobs', JOB_PAYLOAD_BUCKET: 'test-payloads',
  WEBHOOK_QUEUE_URL: 'test-webhooks', CONTACT_IMPORT_QUEUE_URL: 'test-imports',
  CAMPAIGN_QUEUE_URL: 'test-campaigns', BULK_MESSAGE_QUEUE_URL: 'test-bulk',
};

function runtime(overrides = {}, secret = {}) {
  const env = {
    AWS_LAMBDA_FUNCTION_NAME: 'test-api', DATABASE_URL: 'test-database', JWT_SECRET: 'test-secret',
    FIREBASE_PROJECT_ID: 'test', FIREBASE_CLIENT_EMAIL: 'test@example.test',
    FIREBASE_PRIVATE_KEY: 'test-key', FIREBASE_BUCKET: 'test-bucket',
    ...queueSettings, ...overrides,
  };
  const axios = { defaults: {} };
  const bootstrap = moduleFrom('src/lambda/bootstrap.ts', {
    axios,
    '@aws-sdk/client-secrets-manager': {
      SecretsManagerClient: class { async send() { return { SecretString: JSON.stringify(secret) }; } },
      GetSecretValueCommand: class {},
    },
  }, { process: { env } });
  return { ...bootstrap, env, axios };
}

test('Lambda defaults to SQS before application imports, including with an old Redis app secret', async () => {
  const rt = runtime({ APP_SECRET_ARN: 'test-secret' }, { QUEUE_BACKEND: 'bullmq' });
  await rt.initializeEnvironment();
  assert.equal(rt.env.QUEUE_BACKEND, 'sqs');
  assert.equal(rt.axios.defaults.timeout, 15000);
});

test('Lambda refuses an explicit Redis or unknown backend', async () => {
  for (const backend of ['bullmq', 'redis', 'typo']) {
    await assert.rejects(runtime({ QUEUE_BACKEND: backend }).initializeEnvironment(), /Lambda requires QUEUE_BACKEND=sqs/);
  }
});

test('missing queue infrastructure fails clearly and initialization can retry after configuration is corrected', async () => {
  const rt = runtime({ WEBHOOK_QUEUE_URL: undefined, JOB_STATE_TABLE: undefined });
  await assert.rejects(rt.initializeEnvironment(), error => {
    assert.match(error.message, /Missing Lambda queue configuration/);
    assert.match(error.message, /WEBHOOK_QUEUE_URL/);
    assert.match(error.message, /JOB_STATE_TABLE/);
    return true;
  });
  Object.assign(rt.env, queueSettings);
  await rt.initializeEnvironment();
});

test('Lambda queue imports cannot fall back to BullMQ before bootstrap', () => {
  for (const backend of [undefined, 'bullmq', 'typo']) {
    // Any attempted dependency import fails this test before a Redis connection can open.
    const { createQueue } = moduleFrom('src/queues/factory.ts', {}, {
      process: { env: { AWS_LAMBDA_FUNCTION_NAME: 'test-api', QUEUE_BACKEND: backend } },
    });
    assert.throws(() => createQueue('contact-import', {}), /Lambda queues require QUEUE_BACKEND=sqs/);
  }
});

test('local API and workers retain BullMQ support', () => {
  const connection = {};
  const { createQueue } = moduleFrom('src/queues/factory.ts', {
    bullmq: { Queue: class { constructor(name, options) { this.name = name; this.options = options; } } },
    '@surefy/config/redis.config': { redisConnection: connection },
  });
  const queue = createQueue('contact-import', { attempts: 3 });
  assert.equal(queue.name, 'contact-import');
  assert.equal(queue.options.connection, connection);
  assert.equal(queue.options.defaultJobOptions.attempts, 3);
});
