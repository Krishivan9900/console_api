'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { test } = require('node:test');
const { handleFlowDataExchange, lookupPincode } = require('../src/app/services/chatbot/flowDataExchange');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function encryptRequest(request) {
  const aesKey = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
  const encryptedData = Buffer.concat([
    cipher.update(JSON.stringify(request), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    envelope: {
      encrypted_aes_key: crypto
        .publicEncrypt(
          {
            key: publicKey,
            padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: 'sha256',
          },
          aesKey,
        )
        .toString('base64'),
      encrypted_flow_data: encryptedData.toString('base64'),
      initial_vector: iv.toString('base64'),
    },
    aesKey,
    iv,
  };
}

function decryptResponse(encryptedResponse, aesKey, iv) {
  const responseIv = Buffer.from(iv.map((byte) => byte ^ 0xff));
  const encrypted = Buffer.from(encryptedResponse, 'base64');
  const decipher = crypto.createDecipheriv('aes-128-gcm', aesKey, responseIv);
  decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
  const plaintext = Buffer.concat([decipher.update(encrypted.subarray(0, encrypted.length - 16)), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

test('Flow endpoint decrypts ping and returns an encrypted health response', async () => {
  const request = encryptRequest({ action: 'ping', version: '3.0' });
  const encryptedResponse = await handleFlowDataExchange(request.envelope, { privateKey });
  assert.deepEqual(decryptResponse(encryptedResponse, request.aesKey, request.iv), {
    version: '3.0',
    data: { status: 'active' },
  });
});

test('pincode lookup uses the production Farmer Service base URL', async () => {
  const previousBaseUrl = process.env.FARMER_SERVICE_BASE_URL;
  delete process.env.FARMER_SERVICE_BASE_URL;
  try {
    let requestedUrl;
    const location = await lookupPincode('500001', async (url) => {
      requestedUrl = url;
      return {
        status: 200,
        data: { success: true, data: { District: 'Hyderabad', Talukka: 'Hyderabad' } },
      };
    });
    assert.equal(
      requestedUrl,
      'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/search-pincode/500001',
    );
    assert.deepEqual(location, {
      district: 'Hyderabad',
      talukka: 'Hyderabad',
      village: 'Hyderabad',
      mandal: 'Hyderabad',
    });
  } finally {
    if (previousBaseUrl === undefined) delete process.env.FARMER_SERVICE_BASE_URL;
    else process.env.FARMER_SERVICE_BASE_URL = previousBaseUrl;
  }
});

test('pincode lookup honors a local Farmer Service base URL', async () => {
  const previousBaseUrl = process.env.FARMER_SERVICE_BASE_URL;
  process.env.FARMER_SERVICE_BASE_URL = 'http://localhost:3001/';
  try {
    let requestedUrl;
    await lookupPincode('500001', async (url) => {
      requestedUrl = url;
      return {
        status: 200,
        data: { success: true, data: { District: 'Hyderabad', Talukka: 'Hyderabad' } },
      };
    });
    assert.equal(requestedUrl, 'http://localhost:3001/search-pincode/500001');
  } finally {
    if (previousBaseUrl === undefined) delete process.env.FARMER_SERVICE_BASE_URL;
    else process.env.FARMER_SERVICE_BASE_URL = previousBaseUrl;
  }
});

test('pincode data exchange fills district and talukka on the registration screen', async () => {
  const request = encryptRequest({
    action: 'data_exchange',
    screen: 'FARMER_REGISTRATION',
    data: { farmer_name: 'Ramesh', mobile: '9876543210', pincode: '500001', language: 'en' },
  });
  let lookedUpPincode;
  const encryptedResponse = await handleFlowDataExchange(request.envelope, {
    privateKey,
    lookupPincode: async (pincode) => {
      lookedUpPincode = pincode;
      return { district: 'Hyderabad', talukka: 'Hyderabad Talukka', village: 'Hyderabad Talukka', mandal: 'Hyderabad Talukka' };
    },
  });
  assert.equal(lookedUpPincode, '500001');
  assert.deepEqual(decryptResponse(encryptedResponse, request.aesKey, request.iv), {
    version: '3.0',
    screen: 'FARMER_REGISTRATION',
    data: {
      farmer_name: 'Ramesh',
      mobile: '9876543210',
      pincode: '500001',
      district: 'Hyderabad',
      talukka: 'Hyderabad Talukka',
      village: 'Hyderabad Talukka',
      mandal: 'Hyderabad Talukka',
      lookup_pincode: '500001',
      location_found: true,
      error_message: '',
      error_visible: false,
      language: 'en',
    },
  });
});

test('pincode lookup errors keep the user on the pincode screen with a localized message', async () => {
  const request = encryptRequest({
    action: 'data_exchange',
    screen: 'FARMER_REGISTRATION',
    data: { farmer_name: 'Ramesh', mobile: '9876543210', pincode: '000000', language: 'te' },
  });
  const encryptedResponse = await handleFlowDataExchange(request.envelope, {
    privateKey,
    lookupPincode: async () => {
      throw Object.assign(new Error('not found'), { code: 'PINCODE_NOT_FOUND' });
    },
  });
  const response = decryptResponse(encryptedResponse, request.aesKey, request.iv);
  assert.equal(response.screen, 'FARMER_REGISTRATION');
  assert.equal(response.data.pincode, '000000');
  assert.equal(response.data.location_found, false);
  assert.equal(response.data.error_visible, true);
  assert.equal(response.data.error_message, 'పిన్‌కోడ్ కనుగొనబడలేదు. తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.');
});

test('pincode service outages show a retry message instead of a not-found result', async () => {
  const request = encryptRequest({
    action: 'data_exchange',
    screen: 'FARMER_REGISTRATION',
    data: { farmer_name: 'Ramesh', mobile: '9876543210', pincode: '500001', language: 'en' },
  });
  const encryptedResponse = await handleFlowDataExchange(request.envelope, {
    privateKey,
    lookupPincode: async () => {
      throw Object.assign(new Error('service failed'), { code: 'PINCODE_SERVICE_ERROR' });
    },
  });
  const response = decryptResponse(encryptedResponse, request.aesKey, request.iv);
  assert.equal(response.screen, 'FARMER_REGISTRATION');
  assert.equal(response.data.error_message, 'Could not look up this pincode. Please try again later.');
});
