const test = require('node:test');
const assert = require('node:assert/strict');
const jpeg = require('jpeg-js');
const { uploadVariantImage, normalizeImage, storeImage } = require('../src/app/http/variantImage');

const input = jpeg.encode({ width: 16, height: 12, data: Buffer.alloc(16 * 12 * 4, 187) }, 90).data;
const dataURL = bytes => 'data:image/jpeg;base64,' + bytes.toString('base64');
const id = '123456789012abcdef123456';

test('image storage rejects anonymous requests, invalid keys and invalid variant paths', async () => {
  const previous = process.env.KRISHIVAN_INTERNAL_API_KEY;
  process.env.KRISHIVAN_INTERNAL_API_KEY = 'test-secret';
  const res = { status(code) { this.code = code; return this; }, json() {} };
  try {
    for (const key of [undefined, 'wrong-token', 'bad']) {
      await uploadVariantImage({get: () => key}, res);
      assert.equal(res.code, 401);
    }
    await uploadVariantImage({get: () => 'test-secret', params: {variantId: '../bad'}}, res);
    assert.equal(res.code, 400);
    await uploadVariantImage({get: () => 'test-secret', params: {variantId: id}, body:{image:'not an image'}}, res);
    assert.equal(res.code, 400);
  } finally {
    if (previous === undefined) delete process.env.KRISHIVAN_INTERNAL_API_KEY;
    else process.env.KRISHIVAN_INTERNAL_API_KEY = previous;
  }
});

test('only valid, bounded JPEG pixels are persisted, with no trailing content', () => {
  for (const value of [null, {}, 'blob:expired', 'data:image/svg+xml;base64,AAAA', dataURL(Buffer.from('broken')), dataURL(Buffer.alloc(615000))]) {
    assert.equal(normalizeImage(value), null);
  }
  const result = normalizeImage(dataURL(Buffer.concat([input, Buffer.from('discard-me')])));
  assert.equal(jpeg.decode(result).width, 16);
  assert.equal(result.includes('discard-me'), false);
  assert.equal(normalizeImage(dataURL(jpeg.encode({width:1441,height:1,data:Buffer.alloc(1441*4)}).data)), null);
});

test('Firebase paths are immutable, scoped by variant and reusable after retry', async () => {
  const paths = [];
  const bucket = { file(name) {
    paths.push(name);
    return {name, async save(bytes, opts) {
      assert.equal(bytes, input);
      assert.equal(opts.preconditionOpts.ifGenerationMatch, 0);
      assert.equal(opts.metadata.contentType, 'image/jpeg');
      assert.ok(opts.metadata.metadata.firebaseStorageDownloadTokens);
      if (paths.length > 1) throw Object.assign(new Error('already exists'), {code:412});
    }};
  }};
  const url = file => 'https://example.org/' + file.name;
  const first = await storeImage(bucket, id, input, url);
  assert.equal(await storeImage(bucket, id, input, url), first);
  assert.match(paths[0], new RegExp('^products/variants/' + id + '/[a-f0-9]{64}\\.jpg$'));
  assert.notEqual(await storeImage(bucket, 'f'.repeat(24), input, url), first);
  await assert.rejects(storeImage({ file: () => ({save: async () => {throw new Error('unavailable');}}) },id,input,url),/unavailable/);
});
