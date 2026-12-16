const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { randomUUID } = require('node:crypto');
const { persistContactImportFile } = require('../src/app/services/contactImportFileStorage.service');

test('requires shared S3 storage for queued contact imports in Lambda', async () => {
  const previousMode = process.env.LAMBDA_MODE;
  const previousBucket = process.env.UPLOADS_BUCKET;
  process.env.LAMBDA_MODE = 'true';
  delete process.env.UPLOADS_BUCKET;

  try {
    await assert.rejects(
      persistContactImportFile('unused.xlsx', 'user-id', 'contacts.xlsx'),
      /UPLOADS_BUCKET must be configured/
    );
  } finally {
    if (previousMode === undefined) delete process.env.LAMBDA_MODE;
    else process.env.LAMBDA_MODE = previousMode;

    if (previousBucket === undefined) delete process.env.UPLOADS_BUCKET;
    else process.env.UPLOADS_BUCKET = previousBucket;
  }
});

test('keeps local contact imports on shared disk when not running in Lambda', async () => {
  const previousMode = process.env.LAMBDA_MODE;
  const previousBucket = process.env.UPLOADS_BUCKET;
  const userId = `lambda-storage-test-${randomUUID()}`;
  const sourceDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'console-api-test-'));
  const sourcePath = path.join(sourceDirectory, 'contacts.xlsx');
  const storedDirectory = path.join(process.cwd(), 'uploads', 'contacts', userId);

  delete process.env.LAMBDA_MODE;
  delete process.env.UPLOADS_BUCKET;

  try {
    await fs.writeFile(sourcePath, 'test contact data');
    const storedFile = await persistContactImportFile(sourcePath, userId, 'contacts.xlsx');

    assert.equal(storedFile.fileKey, undefined);
    assert.equal(await fs.readFile(storedFile.filePath, 'utf8'), 'test contact data');
  } finally {
    if (previousMode === undefined) delete process.env.LAMBDA_MODE;
    else process.env.LAMBDA_MODE = previousMode;

    if (previousBucket === undefined) delete process.env.UPLOADS_BUCKET;
    else process.env.UPLOADS_BUCKET = previousBucket;

    await fs.rm(sourceDirectory, { recursive: true, force: true });
    await fs.rm(storedDirectory, { recursive: true, force: true });
  }
});

test('Lambda URL sends byte-identical FPO and VLE Excel templates and keeps JSON as text', async () => {
  const express = require('express');
  const { createHttpProxy } = await import('../index.mjs');
  const app = express();
  const invoke = createHttpProxy(app);
  const get = rawPath => invoke({
    version: '2.0', rawPath, rawQueryString: '', headers: { host: 'example.test' },
    requestContext: { http: { method: 'GET', path: rawPath, sourceIp: '127.0.0.1' } },
  }, { callbackWaitsForEmptyEventLoop: false });
  for (const role of ['fpo', 'vle']) {
    const file = await fs.readFile(path.resolve(__dirname, '../docs/samples', role + '_leads_import_sample.xlsx'));
    app.get('/' + role, (_req, res) => res.type('xlsx').send(file));
    const response = await get('/' + role);
    assert.equal(response.statusCode, 200);
    assert.equal(response.isBase64Encoded, true);
    assert.deepEqual(Buffer.from(response.body, 'base64'), file);
  }
  app.get('/json', (_req, res) => res.json({ success: true }));
  const json = await get('/json');
  assert.equal(json.isBase64Encoded, false);
  assert.deepEqual(JSON.parse(json.body), { success: true });
});
