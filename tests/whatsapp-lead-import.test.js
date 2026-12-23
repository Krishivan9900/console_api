'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const { createRequire } = require('./helpers/module-loader');

const sourceFile = 'src/app/services/whatsappLeadImport.service.js';
const serviceModule = { exports: {} };
const mocks = {
  'node:crypto': crypto,
  '../../whatsappNumber': 'configured-number',
  uuid: { v5: Object.assign(() => 'job-id', { URL: 'url' }) },
  './dashboardUploader': {},
  '../models/importJob.model': {},
  '../models/phoneNumber.model': {},
  '../models/chatSession.model': {},
  './message.service': { sendChatBotMessage: async () => true },
  './meta.service': {},
  './fpoLeadImportFormat': {},
  './fpoLeadImport.service': {},
  './metaWebhookQueue.service': {},
  './chatbot/i18n': { chatbotText: (_variables, _key, fallback) => fallback, isKannada: () => false },
};

vm.runInNewContext(
  fs.readFileSync(path.join(__dirname, '..', sourceFile), 'utf8'),
  {
    module: serviceModule,
    exports: serviceModule.exports,
    require: createRequire(sourceFile, mocks),
    Buffer,
    console,
  },
);
const { requestUpload } = serviceModule.exports;
const businessNumber = 'configured-number';

test('unsupported WhatsApp number reports an upload error instead of silently ignoring the file', async () => {
  await assert.rejects(
    requestUpload({
      file: Buffer.from('sheet'),
      phoneNumberId: `${businessNumber}-unsupported`,
      uploadingFpoPhone: '919372597458',
      messageId: 'message-id',
      document: { id: 'media-id' },
    }),
    { code: 'WHATSAPP_NUMBER_NOT_CONFIGURED' },
  );
});

test('spreadsheet uploads missing webhook IDs report an explicit upload error', async () => {
  await assert.rejects(
    requestUpload({
      file: Buffer.from('sheet'),
      phoneNumberId: businessNumber,
      uploadingFpoPhone: '919372597458',
      messageId: '',
      document: { id: 'media-id' },
    }),
    { code: 'INVALID_SPREADSHEET_UPLOAD' },
  );
});
