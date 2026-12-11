const assert = require('node:assert/strict');
const { test } = require('node:test');
const { generateKeyPairSync } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Fake configuration only; no production environment or network services are read.
Object.assign(process.env, {
  AWS_LAMBDA_FUNCTION_NAME: 'test-console-api', AWS_REGION: 'ap-south-1',
  JOB_STATE_TABLE: 'test-jobs', JOB_PAYLOAD_BUCKET: 'test-payloads',
  WEBHOOK_QUEUE_URL: 'test-webhooks', CONTACT_IMPORT_QUEUE_URL: 'test-imports',
  CAMPAIGN_QUEUE_URL: 'test-campaigns', BULK_MESSAGE_QUEUE_URL: 'test-bulk',
  DATABASE_URL: 'postgresql://test:test@localhost/test', JWT_SECRET: 'unit-test-secret',
  FIREBASE_PROJECT_ID: 'test-project', FIREBASE_CLIENT_EMAIL: 'test@example.test',
  FIREBASE_PRIVATE_KEY: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
  FIREBASE_BUCKET: 'test-bucket', META_WEBHOOK_VERIFY_TOKEN: 'test-verify',
});
delete process.env.APP_SECRET_ARN;
delete process.env.QUEUE_BACKEND;
let failDatabase = false;
const dbFile = require.resolve('../dist/src/database');
require.cache[dbFile] = { id: dbFile, filename: dbFile, loaded: true, exports: { __esModule: true, default: {
  raw: async () => { if (failDatabase) throw new Error('Unavailable'); return { rows: [{ '?column?': 1 }] }; },
} } };
require('express').application.listen = () => { throw new Error('Lambda must not listen on a port'); };
const { handler } = require('../dist/src/lambda/api');
function event(url, method = 'GET', body, headers = {}) {
  const parsed = new URL(url, 'https://example.test');
  return {
    version: '2.0', routeKey: '$default', rawPath: parsed.pathname, rawQueryString: parsed.search.slice(1),
    headers: { host: 'example.test', ...headers },
    queryStringParameters: Object.fromEntries(parsed.searchParams),
    requestContext: { requestId: 'test', stage: '$default', http: { method, path: parsed.pathname, sourceIp: '127.0.0.1', protocol: 'HTTP/1.1' } },
    isBase64Encoded: false, ...(body === undefined ? {} : { body }),
  };
}
const context = () => ({ callbackWaitsForEmptyEventLoop: true, getRemainingTimeInMillis: () => 28000 });

test('real app handles API Gateway v2 health, database failures, verification, auth and 404 without a listener', async () => {
  const ctx = context();
  let response = await handler(event('/health'), ctx);
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).data.database, 'Connected');
  assert.equal(ctx.callbackWaitsForEmptyEventLoop, false);
  assert.equal(process.env.QUEUE_BACKEND, 'sqs');
  assert.equal(Object.keys(require.cache).some(file => /node_modules\/(ioredis|bullmq)\//.test(file)), false);
  failDatabase = true;
  response = await handler(event('/health'), context());
  assert.equal(response.statusCode, 503);
  failDatabase = false;
  response = await handler(event('/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=1234'), context());
  assert.equal(response.statusCode, 200);
  assert.equal(response.body, '1234');
  response = await handler(event('/v1/admin/companies'), context());
  assert.equal(response.statusCode, 401);
  response = await handler(event('/does-not-exist'), context());
  assert.equal(response.statusCode, 404);
  response = await handler(event('/api-docs/'), context());
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /swagger-ui/);
});

test('request temporary files are isolated and removed after success or failure', async () => {
  const { withTemporaryFiles, uploadDirectory } = require('../dist/src/runtime/temporaryFiles');
  let first;
  await withTemporaryFiles(async () => {
    first = uploadDirectory();
    fs.writeFileSync(path.join(first, 'upload'), 'data');
    await withTemporaryFiles(async () => assert.notEqual(uploadDirectory(), first));
    assert.equal(uploadDirectory(), first);
  });
  assert.equal(fs.existsSync(first), false);
  let failed;
  await assert.rejects(withTemporaryFiles(async () => { failed = uploadDirectory(); throw new Error('fail'); }));
  assert.equal(fs.existsSync(failed), false);
});

test('API Gateway base64 multipart uploads and binary spreadsheet downloads survive the adapter', async () => {
  const express = require('express');
  const serverless = require('serverless-http');
  const createBaseApp = require('../dist/library/surefy/src/server').default;
  const { uploadXLSXMiddleware } = require('../dist/library/surefy/src/middleware/upload.middleware');
  const { withTemporaryFiles } = require('../dist/src/runtime/temporaryFiles');
  const route = express.Router();
  const bytes = Buffer.from([0, 128, 255, 10, 13]);
  route.post('/upload', uploadXLSXMiddleware, (req, res) => {
    assert.deepEqual(fs.readFileSync(req.file.path), bytes);
    res.json({ bytes: req.file.size });
  });
  route.get('/download', (_req, res) => res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(bytes));
  const proxy = serverless(createBaseApp([{ basePath: '/test', route }]), {
    binary: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  });
  const boundary = 'test-boundary';
  const body = Buffer.concat([
    Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="import.xlsx"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n'),
    bytes, Buffer.from('\r\n--' + boundary + '--\r\n'),
  ]);
  const upload = event('/test/upload', 'POST', body.toString('base64'), { 'content-type': 'multipart/form-data; boundary=' + boundary });
  upload.isBase64Encoded = true;
  const result = await withTemporaryFiles(() => proxy(upload, context()));
  assert.equal(result.statusCode, 200);
  assert.equal(JSON.parse(result.body).bytes, 5);
  const download = await proxy(event('/test/download'), context());
  assert.equal(download.isBase64Encoded, true);
  assert.deepEqual(Buffer.from(download.body, 'base64'), bytes);
});
