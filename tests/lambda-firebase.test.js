const assert = require('node:assert/strict');
const { test } = require('node:test');
const { generateKeyPairSync } = require('node:crypto');
const { moduleFrom } = require('./helpers/lambda-runtime');
const { normalizeFirebasePrivateKey } = moduleFrom('library/surefy/src/config/firebaseCredentials.ts', {});

test('Firebase accepts PEM formatting already supported by the deployed Lambda', () => {
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  for (const value of [key, key.replace(/\n/g, '\\n'), key.replace(/\n/g, '\\\\n'),
    JSON.stringify(key), "'" + key.replace(/\n/g, '\\r\\n') + "'", key.replace(/\n/g, '\r\n')]) {
    assert.equal(normalizeFirebasePrivateKey(value), key.trim());
  }
  assert.throws(() => normalizeFirebasePrivateKey('invalid-secret-value'), error => {
    assert.match(error.message, /FIREBASE_PRIVATE_KEY/);
    assert.doesNotMatch(error.message, /invalid-secret-value/);
    return true;
  });
});
