'use strict';

const crypto = require('node:crypto');
const axios = require('axios');

const DEFAULT_FARMER_API_BASE_URL = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
const REGISTRATION_SCREEN = 'FARMER_REGISTRATION';
const PINCODE_MESSAGES = {
  en: {
    invalid: 'Enter a valid 6-digit pincode.',
    notFound: 'Pincode not found. Check it and try again.',
    unavailable: 'Could not look up this pincode. Please try again later.',
  },
  hi: {
    invalid: '6 अंकों का वैध पिनकोड दर्ज करें।',
    notFound: 'पिनकोड नहीं मिला। जांचें और फिर कोशिश करें।',
    unavailable: 'पिनकोड की जानकारी नहीं मिल सकी। कृपया बाद में फिर कोशिश करें।',
  },
  te: {
    invalid: 'చెల్లుబాటు అయ్యే 6 అంకెల పిన్‌కోడ్ నమోదు చేయండి.',
    notFound: 'పిన్‌కోడ్ కనుగొనబడలేదు. తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
    unavailable: 'పిన్‌కోడ్ వివరాలను పొందలేకపోయాము. తర్వాత మళ్లీ ప్రయత్నించండి.',
  },
  kn: {
    invalid: 'ಮಾನ್ಯವಾದ 6 ಅಂಕಿಗಳ ಪಿನ್‌ಕೋಡ್ ನಮೂದಿಸಿ.',
    notFound: 'ಪಿನ್‌ಕೋಡ್ ಕಂಡುಬಂದಿಲ್ಲ. ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    unavailable: 'ಪಿನ್‌ಕೋಡ್ ವಿವರಗಳನ್ನು ಪಡೆಯಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  },
};

function decryptRequest(envelope, privateKey) {
  if (
    !envelope ||
    typeof envelope !== 'object' ||
    typeof envelope.encrypted_aes_key !== 'string' ||
    typeof envelope.encrypted_flow_data !== 'string' ||
    typeof envelope.initial_vector !== 'string'
  ) {
    throw Object.assign(new Error('Invalid WhatsApp Flow request envelope.'), { status: 400 });
  }

  const aesKey = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256',
    },
    Buffer.from(envelope.encrypted_aes_key, 'base64'),
  );
  const iv = Buffer.from(envelope.initial_vector, 'base64');
  const encrypted = Buffer.from(envelope.encrypted_flow_data, 'base64');
  if (aesKey.length !== 16 || iv.length !== 16 || encrypted.length <= 16) {
    throw Object.assign(new Error('Invalid WhatsApp Flow encrypted payload.'), { status: 400 });
  }

  const decipher = crypto.createDecipheriv('aes-128-gcm', aesKey, iv);
  decipher.setAuthTag(encrypted.subarray(encrypted.length - 16));
  const plaintext = Buffer.concat([decipher.update(encrypted.subarray(0, encrypted.length - 16)), decipher.final()]);
  return { request: JSON.parse(plaintext.toString('utf8')), aesKey, iv };
}

function encryptResponse(response, aesKey, iv) {
  const responseIv = Buffer.from(iv.map((byte) => byte ^ 0xff));
  const cipher = crypto.createCipheriv('aes-128-gcm', aesKey, responseIv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(response), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return encrypted.toString('base64');
}

async function lookupPincode(pincode, httpGet = axios.get) {
  const baseUrl = String(process.env.FARMER_SERVICE_BASE_URL || DEFAULT_FARMER_API_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  let response;
  try {
    response = await httpGet(`${baseUrl}/search-pincode/${pincode}`, { timeout: 8000 });
  } catch (error) {
    if (error.response?.status === 404) {
      throw Object.assign(new Error('Pincode was not found.'), { code: 'PINCODE_NOT_FOUND' });
    }
    if (error.response?.status === 400) {
      throw Object.assign(new Error('Pincode was rejected as invalid.'), { code: 'INVALID_PINCODE' });
    }
    throw Object.assign(new Error('Farmer Service pincode lookup request failed.'), {
      code: 'PINCODE_SERVICE_ERROR',
    });
  }
  const result = response?.data?.data;
  const district = typeof result?.District === 'string' ? result.District.trim() : '';
  const talukka = typeof result?.Talukka === 'string' ? result.Talukka.trim() : '';
  if (response.status === 404) {
    throw Object.assign(new Error('Pincode was not found.'), { code: 'PINCODE_NOT_FOUND' });
  }
  if (response.status === 400) {
    throw Object.assign(new Error('Pincode was rejected as invalid.'), { code: 'INVALID_PINCODE' });
  }
  if (
    !Number.isInteger(response.status) ||
    response.status < 200 ||
    response.status >= 300 ||
    response.data?.success !== true ||
    !district ||
    !talukka
  ) {
    throw Object.assign(new Error('Farmer Service returned incomplete pincode details.'), {
      code: 'PINCODE_SERVICE_ERROR',
    });
  }

  return { district, talukka, mandal: talukka, village: talukka };
}

function getLanguage(value) {
  const language = String(value || '')
    .trim()
    .toLowerCase();
  return /^(hi|hindi|हिंदी)$/.test(language)
    ? 'hi'
    : /^(te|telugu|తెలుగు)$/.test(language)
      ? 'te'
      : /^(kn|kannada|ಕನ್ನಡ)$/.test(language)
        ? 'kn'
        : 'en';
}

async function handleFlowDataExchange(envelope, options = {}) {
  const configuredPrivateKey = options.privateKey || process.env.WHATSAPP_FLOW_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!configuredPrivateKey) {
    throw Object.assign(new Error('WHATSAPP_FLOW_PRIVATE_KEY is not configured.'), { status: 500 });
  }

  const { request, aesKey, iv } = decryptRequest(envelope, configuredPrivateKey);
  let response;
  if (request.action === 'ping') {
    response = { version: '3.0', data: { status: 'active' } };
  } else if (request.action === 'data_exchange' && request.screen === REGISTRATION_SCREEN) {
    const data = request.data && typeof request.data === 'object' ? request.data : {};
    const pincode = String(data.pincode || '').trim();
    const language = getLanguage(data.language);
    if (!/^[0-9]{6}$/.test(pincode)) {
      response = {
        version: '3.0',
        screen: REGISTRATION_SCREEN,
        data: {
          farmer_name: String(data.farmer_name || ''),
          mobile: String(data.mobile || ''),
          pincode,
          district: '',
          talukka: '',
          village: '',
          mandal: '',
          lookup_pincode: '',
          location_found: false,
          error_message: PINCODE_MESSAGES[language].invalid,
          error_visible: true,
          language,
        },
      };
    } else {
      try {
        const location = await (options.lookupPincode || lookupPincode)(pincode);
        response = {
          version: '3.0',
          screen: REGISTRATION_SCREEN,
          data: {
            farmer_name: String(data.farmer_name || ''),
            mobile: String(data.mobile || ''),
            pincode,
            ...location,
            lookup_pincode: pincode,
            location_found: true,
            error_message: '',
            error_visible: false,
            language,
          },
        };
      } catch (error) {
        console.error('WhatsApp Flow pincode lookup failed:', error.code || error.message);
        response = {
          version: '3.0',
          screen: REGISTRATION_SCREEN,
          data: {
            farmer_name: String(data.farmer_name || ''),
            mobile: String(data.mobile || ''),
            pincode,
            district: '',
            talukka: '',
            village: '',
            mandal: '',
            lookup_pincode: '',
            location_found: false,
            error_message:
              error.code === 'PINCODE_NOT_FOUND'
                ? PINCODE_MESSAGES[language].notFound
                : error.code === 'INVALID_PINCODE'
                  ? PINCODE_MESSAGES[language].invalid
                  : PINCODE_MESSAGES[language].unavailable,
            error_visible: true,
            language,
          },
        };
      }
    }
  } else {
    throw Object.assign(new Error('Unsupported WhatsApp Flow action.'), { status: 400 });
  }

  return encryptResponse(response, aesKey, iv);
}

module.exports = {
  decryptRequest,
  encryptResponse,
  handleFlowDataExchange,
  lookupPincode,
};
