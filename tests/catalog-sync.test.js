const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');

class BadRequest extends Error {
  constructor({ message, details }) { super(message); this.details = details; this.statusCode = 400; }
}

function service(file, methods, globals = {}) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(ts.isClassDeclaration);
  const members = declaration.members.filter(member => methods.includes(member.name?.getText(source)));
  return vm.runInNewContext(ts.transpileModule(`new class { ${members.map(member => member.getText(source)).join('\n')} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    console: { log() {}, error() {} }, process: { env: { KRISHIVAN_INTERNAL_API_KEY: 'test-internal-key' } }, URL, Buffer,
    HTTP400Error: BadRequest, HTTP400Error_1: { default: BadRequest }, setTimeout: fn => fn(), ...globals,
  });
}

function metaRuntime(post, statuses = []) {
  const calls = [];
  const meta = service('src/app/services/meta.service.js', [
    'catalogError', 'getCatalogDetails', 'createProductVariantBatch', 'createProductVariantsBatch',
  ]);
  meta.client = {
    post: async (url, body) => { calls.push({ url, body }); if (post instanceof Error) throw post; return { data: post }; },
    get: async (url, config) => {
      calls.push({ url, config });
      const status = statuses.length > 1 ? statuses.shift() : statuses[0];
      return { data: { data: status ? [status] : [] } };
    },
  };
  return { meta, calls };
}

const request = id => ({ method: 'UPDATE', item_type: 'PRODUCT_ITEM', retailer_id: id, data: {} });

test('HTTP 200 validation errors and empty handles never count as a successful Meta upload', async () => {
  for (const body of [
    { validation_status: [{ retailer_id: 'item', errors: [{ message: 'data[image_url] should represent a valid URL' }] }] },
    { handles: [] },
  ]) {
    const { meta, calls } = metaRuntime(body);
    await assert.rejects(meta.createProductVariantBatch('catalog', request('item')), /valid URL|no batch handle/);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.allow_upsert, true);
  }
});

test('Meta validation failures and ingestion failures are attributed to their products', async () => {
  const { meta, calls } = metaRuntime({
    handles: ['handle'], validation_status: [{ retailer_id: 'bad-image', errors: [{ message: 'Invalid image' }] }],
  }, [
    { status: 'started' },
    { status: 'finished', errors_total_count: 1, ids_of_invalid_requests: ['rejected'], errors: [{ id: 'rejected', message: 'Product rejected' }] },
  ]);
  const result = await meta.createProductVariantsBatch('catalog', ['good', 'bad-image', 'rejected'].map(request));
  assert.equal(result.items.find(item => item.retailer_id === 'good').status, 'synced');
  assert.equal(result.items.find(item => item.retailer_id === 'bad-image').error, 'Invalid image');
  assert.equal(result.items.find(item => item.retailer_id === 'rejected').error, 'Product rejected');
  assert.equal(calls.length, 3);
  assert.equal(calls[1].config.params.load_ids_of_invalid_requests, true);
});

test('a batch still processing remains pending and failures without item IDs never claim success', async () => {
  for (const [status, expected] of [
    [{ status: 'started' }, 'pending'],
    [{ status: 'finished', errors_total_count: 1, errors: [{ message: 'Unknown product failure' }] }, 'failed'],
    [{ status: 'failed' }, 'failed'],
    [{ status: 'finished', errors_total_count: 1, ids_of_invalid_requests: ['unrecognized-id'] }, 'failed'],
  ]) {
    const { meta } = metaRuntime({ handles: ['handle'] }, [status]);
    const result = await meta.createProductVariantsBatch('catalog', [request('item')]);
    assert.equal(result.items[0].status, expected);
  }
});

test('catalog errors retain the actual OAuth error code and trace ID', async () => {
  const error = Object.assign(new Error('HTTP 400'), { response: { data: { error: {
    message: 'Error validating access token: Session has expired', type: 'OAuthException', code: 190,
    error_subcode: 463, fbtrace_id: 'trace-id',
  } } } });
  const { meta } = metaRuntime(error);
  await assert.rejects(meta.createProductVariantsBatch('catalog', [request('item')]), error => {
    assert.match(error.message, /Session has expired/);
    assert.equal(error.details.code, 190);
    assert.equal(error.details.fbtrace_id, 'trace-id');
    return true;
  });
});

function catalogRuntime(variants, options = {}) {
  const calls = { saved: [], batches: [], uploads: [] };
  const catalogId = '795853123055079';
  const catalog = service('src/app/services/catalog.service.js', [
    'catalogImageUrl', 'getAllOrgVariants', 'syncOrganizationCatalog',
  ], {
    createHash: require('node:crypto').createHash,
    crypto_1: { createHash: require('node:crypto').createHash },
    bucket: {
      name: 'test-bucket',
      file: objectName => ({ save: async (buffer, metadata) => calls.uploads.push({ objectName, buffer, metadata }), makePublic: async () => {} }),
    },
    firebase_config_1: {
      bucket: {
        name: 'test-bucket',
        file: objectName => ({ save: async (buffer, metadata) => calls.uploads.push({ objectName, buffer, metadata }), makePublic: async () => {} }),
      },
    },
    axios: { get: async () => ({ data: { success: true, data: variants } }) },
    axios_1: { default: { get: async () => ({ data: { success: true, data: variants } }) } },
    HTTP400Error_1: { default: BadRequest },
    syncMarketplace: require('../src/app/services/marketplaceSync').syncMarketplace,
    catalog_repository_1: { default: {
      withMarketplaceCatalog: async (id, run) => {
        assert.equal(id, catalogId);
        return run({
          local: Object.entries(options.existing || {}).map(([variant_id, row]) => ({ ...row, variant_id })),
          save: async rows => calls.saved.push(...rows),
        });
      },
    } },
    meta_service_1: { default: {
      getAllCatalogProducts: async () => { if (options.preflightError) throw options.preflightError; return options.remote || []; },
      createProductVariantsBatch: async (catalogId, requests) => {
        calls.batches.push({ catalogId, requests });
        if (options.metaError) throw options.metaError;
        return { handles: ['handle'], items: requests.map(r => ({ retailer_id: r.retailer_id, status: options.status || 'synced' })) };
      },
    } },
  });
  return { catalog, calls, run: () => catalog.syncOrganizationCatalog() };
}

const variant = id => ({ _id: id, product_id: 'shared-product', productName: 'Sprinkler', categoryName: 'Irrigation',
  brandName: 'Example', salePrice: '15000', gstRate: '5', productImage: 'https://example.test/image.webp', sizeColor: '75 MM' });

test('242 source variants keep distinct _id identities and are submitted in three upsert batches', async () => {
  const source = Array.from({ length: 242 }, (_, i) => variant(`variant-${i}`));
  const rt = catalogRuntime(source, { existing: { 'variant-0': { id: 'local-0', retailer_id: 'original_variant-0', meta_status: 'failed' } } });
  const result = await rt.run();
  assert.equal(result.total, 242);
  assert.equal(result.success, 242);
  assert.equal(result.failed, 0);
  assert.equal(result.pending, 0);
  assert.deepEqual(rt.calls.batches.map(b => b.requests.length), [100, 100, 42]);
  assert(rt.calls.batches.flatMap(batch => batch.requests).some(item => item.retailer_id === 'original_variant-0'));
  assert.equal(rt.calls.batches[0].requests[0].method, 'UPDATE');
  assert.equal(rt.calls.batches[0].requests[0].data.price, 1500000);
  assert.equal(rt.calls.batches[0].requests[0].data.currency, 'INR');
  assert.equal(new Set(rt.calls.saved.map(row => row.variant_id)).size, 242);
});

test('old sibling retailer IDs are repaired so every source variant has its own Meta identity', async () => {
  const rt = catalogRuntime([variant('first'), variant('second')], { existing: {
    first: { id: 'local-first', retailer_id: 'Sprinkler_second' },
    second: { id: 'local-second', retailer_id: 'Sprinkler_second' },
  } });
  const result = await rt.run();
  assert.equal(result.success, 2);
  const ids = rt.calls.batches[0].requests.map(request => request.retailer_id);
  assert.equal(new Set(ids).size, 2);
  assert(ids.includes('Sprinkler_first'));
  assert(ids.includes('Sprinkler_second'));
});

test('base64 source images are uploaded to stable public URLs before Meta receives them', async () => {
  const item = variant('image'); item.productImage = `data:image/webp;base64,${Buffer.from('fixture-image').toString('base64')}`;
  const rt = catalogRuntime([item]);
  const result = await rt.run();
  assert.equal(result.success, 1);
  assert.equal(rt.calls.uploads[0].buffer.toString(), 'fixture-image');
  assert.equal(rt.calls.uploads[0].metadata.metadata.contentType, 'image/webp');
  assert.match(rt.calls.batches[0].requests[0].data.image_url, /^https:\/\/storage.googleapis.com\/test-bucket\/products\/catalog\/[a-f0-9]{64}\.webp$/);
  assert.equal(rt.calls.saved[0].image_url, rt.calls.batches[0].requests[0].data.image_url);
});

test('variants sharing a base64 image share one upload, preventing Firebase metadata races', async () => {
  const image = `data:image/webp;base64,${Buffer.from('shared-fixture').toString('base64')}`;
  const rt = catalogRuntime([{ ...variant('one'), productImage: image }, { ...variant('two'), productImage: image }]);
  const result = await rt.run();
  assert.equal(result.success, 2);
  assert.equal(rt.calls.uploads.length, 1);
  const [one, two] = rt.calls.batches[0].requests;
  assert.equal(one.data.image_url, two.data.image_url);
});

test('browser blob images are identified for re-upload and GST percentage strings are stored as JSON numbers', async () => {
  const rt = catalogRuntime([
    { ...variant('blob'), productImage: 'blob:https://admin.example.test/local-image' },
    { ...variant('gst'), gstRate: '5%' },
    { ...variant('blank-gst'), gstRate: '' },
  ]);
  const result = await rt.run();
  assert.equal(result.success, 2);
  assert.equal(result.failed, 0);
  assert.equal(result.imageRequired, 1);
  assert.deepEqual(result.imageProducts, ['Sprinkler']);
  assert.equal(rt.calls.saved.some(row => row.variant_id === 'blob'), false);
  assert.equal(rt.calls.saved.find(row => row.variant_id === 'gst').gst, 5);
  assert.equal(rt.calls.saved.find(row => row.variant_id === 'blank-gst').gst, null);
});

test('catalog preflight errors stop all writes and unknown categories cannot fall back to an unrelated group', async () => {
  const error = new BadRequest({ message: 'Expired token', details: { code: 190 } });
  const failed = catalogRuntime([variant('item')], { preflightError: error });
  await assert.rejects(failed.run(), error => error.details.code === 190);
  assert.equal(failed.calls.saved.length, 0);
  const unrelated = catalogRuntime([{ ...variant('item'), categoryName: 'Unknown' }]);
  const result = await unrelated.run();
  assert.equal(result.success, 1);
  assert.equal(unrelated.calls.saved[0].category, 'Unknown');
  assert.equal(unrelated.calls.batches.length, 1);
});

test('failed and pending batches persist truthful local states and result counters', async () => {
  for (const status of ['failed', 'pending']) {
    const rt = catalogRuntime([variant('item')], { status });
    const result = await rt.run();
    assert.equal(result.success, 0);
    assert.equal(result[status], 1);
    assert.equal(rt.calls.saved.at(-1).meta_status, status);
  }
});

function controllerRuntime(catalogService) {
  const file = 'src/app/http/controllers/catalog.controller.js';
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(ts.isClassDeclaration);
  const constructor = declaration.members.find(member => member.kind === ts.SyntaxKind.Constructor);
  return vm.runInNewContext(ts.transpileModule(`new class { ${constructor.getText(source)} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    console: { log() {}, error() {} },
    Controller_1: { tryCatchAsync: fn => fn },
    catalog_service_1: { default: catalogService },
    HttpStatusCode_1: { HttpStatusCode: { OK: 200 } },
  });
}

test('sync API returns honest HTTP status and preserves actionable diagnostics', async () => {
  for (const [result, status, success] of [
    [{ total: 2, success: 2, failed: 0, pending: 0 }, 200, true],
    [{ total: 2, success: 0, failed: 2, pending: 0 }, 502, false],
    [{ total: 2, success: 1, failed: 1, pending: 0 }, 207, false],
    [{ total: 2, success: 0, failed: 0, pending: 2 }, 202, true],
  ]) {
    const controller = controllerRuntime({ syncOrganizationCatalog: async () => ({ ...result, message: 'Sync result' }) });
    const response = { status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
    await controller.syncOrganizationVariants({ body: {} }, response);
    assert.equal(response.code, status);
    assert.equal(response.body.success, success);
  }
  const controller = controllerRuntime({ syncOrganizationCatalog: async () => { throw new BadRequest({ message: 'Expired token', details: { code: 190 } }); } });
  const response = { status() { return this; }, json(body) { this.body = body; } };
  await controller.syncOrganizationVariants({ body: {} }, response);
  assert.equal(response.body.details.code, 190);
});

test('sync reconciles exact items, corrects prices and ignores inactive or unapproved records', async () => {
  const remote = ['first', 'second'].map(id => ({ retailer_id: 'Sprinkler_' + id, name: 'Sprinkler',
    price: '₹15,000.00', availability: 'in stock' }));
  const rt = catalogRuntime([variant('first'), { ...variant('second'), salePrice: 190 },
    { ...variant('off'), activeStatus: 'Inactive' }, { ...variant('review'), approvalStatus: 'Pending' },
    { ...variant('out'), stock: 0 }], { remote });
  const result = await rt.run();
  assert.equal(result.success, 2);
  assert.equal(result.excluded, 3);
  assert.equal(rt.calls.batches.length, 1);
  assert.equal(rt.calls.batches[0].requests.length, 1);
  assert.equal(rt.calls.batches[0].requests[0].data.price, 19000);
  assert.equal(rt.calls.saved[0].retailer_id, 'Sprinkler_first');
  const repeat = catalogRuntime([variant('first')], { remote, existing: { first: rt.calls.saved[0] } });
  assert.equal((await repeat.run()).success, 1);
  assert.equal(repeat.calls.batches.length, 0);
});

test('invalid snapshots cannot erase the previous catalog', async () => {
  for (const source of [[], [variant('a'), variant('a')], [variant('')], [{ ...variant('a'), salePrice: 0 }]]) {
    const rt = catalogRuntime(source);
    await assert.rejects(rt.run(), /preserved/);
    assert.equal(rt.calls.saved.length + rt.calls.batches.length, 0);
  }
});

test('only verified Super Admin identities can sync the connected catalog', async () => {
  const { isSuperAdmin, requireMarketplaceAdmin } = require('../src/app/http/requireMarketplaceAdmin');
  for (const type of ['branch', 'organization', 'employee', 'hr']) assert.equal(isSuperAdmin({type, role:'super_admin'}), false);
  assert.equal(isSuperAdmin({ type: 'admin', role: 'admin' }), true);
  assert.equal(isSuperAdmin({ role: 'Super Admin' }), true);
  const res = { status(code) { this.code = code; return this; }, json() {} };
  await requireMarketplaceAdmin({ get: () => undefined }, res, () => assert.fail('anonymous request'));
  assert.equal(res.code, 401);
});

test('missing photos override remote matches until an admin uploads an image and syncs again', async () => {
  const remote = [{ retailer_id: 'Sprinkler_a', name: 'Sprinkler', price: '₹15,000', availability: 'in stock' }];
  const hidden = catalogRuntime([{ ...variant('a'), productImage: 'blob:expired' }], { remote });
  assert.equal((await hidden.run()).imageRequired, 1);
  assert.equal(hidden.calls.batches.length, 0);
  assert.equal(hidden.calls.saved.length, 0);
  const repaired = catalogRuntime([variant('a')]);
  assert.equal((await repaired.run()).success, 1);
  assert.equal(repaired.calls.saved[0].meta_status, 'synced');
});

test('marketplace half-paisa prices round consistently for the order and Meta', async () => {
  const rt = catalogRuntime([{ ...variant('first'), salePrice: '1080.975' },
    { ...variant('second'), salePrice: 1.005 }, { ...variant('third'), salePrice: '85.0149' }]);
  await rt.run();
  assert.deepEqual(rt.calls.saved.map(row => row.price), [1080.98, 1.01, 85.01]);
  assert.deepEqual(rt.calls.batches.flatMap(batch => batch.requests.map(r => r.data.price)), [108098, 101, 8501]);
});

test('Meta items_batch uses catalog feed fields and decimal rupees for writes', async () => {
  const {meta, calls} = metaRuntime({handles:['handle']}, [{status:'finished'}]);
  const result = await meta.createProductVariantsBatch('catalog', [{ ...request('source-id'), data: {
    name: 'Battery', price: 108098, currency: 'INR', image_url: 'https://example.org/image.jpg',
    url: 'https://example.org/products', availability: 'in stock', description: 'Extra Battery',
  }}]);
  assert.equal(calls[0].url, '/catalog/items_batch');
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0].body)), {
    item_type: 'PRODUCT_ITEM', allow_upsert: true, requests: [{method:'UPDATE', data: {
      id:'source-id', title:'Battery', price:'1080.98 INR', image_link:'https://example.org/image.jpg',
      link:'https://example.org/products', availability:'in stock', description:'Extra Battery',
    }}],
  });
  assert.equal(result.items[0].status,'synced');
});
