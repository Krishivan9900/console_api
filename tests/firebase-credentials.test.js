const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const test = require('node:test');
const {
  normalizeFirebasePrivateKey,
  requireFirebaseEnvironmentVariable,
} = require('../library/surefy/src/config/firebaseCredentials');

const privateKey = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
}).privateKey;
const normalizedPrivateKey = privateKey.trim();

test('accepts a PEM key with literal newlines', () => {
  assert.equal(normalizeFirebasePrivateKey(privateKey), normalizedPrivateKey);
});

test('normalizes single- and double-escaped newlines and quoted values', () => {
  const singleEscaped = privateKey.replace(/\n/g, '\\n');
  const doubleEscaped = privateKey.replace(/\n/g, '\\\\n');

  assert.equal(normalizeFirebasePrivateKey(singleEscaped), normalizedPrivateKey);
  assert.equal(normalizeFirebasePrivateKey(doubleEscaped), normalizedPrivateKey);
  assert.equal(normalizeFirebasePrivateKey(`"${doubleEscaped}"`), normalizedPrivateKey);
});

test('normalizes escaped CRLF and actual Windows line endings', () => {
  const escapedCrLf = privateKey.replace(/\n/g, '\\r\\n');
  const windowsLineEndings = privateKey.replace(/\n/g, '\r\n');

  assert.equal(normalizeFirebasePrivateKey(escapedCrLf), normalizedPrivateKey);
  assert.equal(normalizeFirebasePrivateKey(windowsLineEndings), normalizedPrivateKey);
});

test('rejects malformed or incomplete private keys without echoing their contents', () => {
  assert.throws(
    () => normalizeFirebasePrivateKey('-----BEGIN PRIVATE KEY----- broken'),
    /FIREBASE_PRIVATE_KEY must be a complete, valid PEM private key/,
  );
});

test('reports missing required Firebase configuration by variable name', () => {
  const key = 'FIREBASE_CREDENTIALS_TEST';
  const previous = process.env[key];
  delete process.env[key];

  try {
    assert.throws(() => requireFirebaseEnvironmentVariable(key), new RegExp(`${key} must be configured`));
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});
