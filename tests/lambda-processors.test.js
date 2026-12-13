const assert = require('node:assert/strict');
const { test } = require('node:test');
const { moduleFrom } = require('./helpers/lambda-runtime');
const types = moduleFrom('src/queues/types.ts', {});

test('outbound replay returns only the same owner\'s confirmed message and refuses ambiguous attempts', async () => {
  const ts = require('typescript'), fs = require('node:fs'), vm = require('node:vm');
  const source = ts.createSourceFile('service.ts', fs.readFileSync('src/app/services/message.service.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  const method = source.statements.find(ts.isClassDeclaration).members.find(m => m.name?.getText(source) === 'sendMessage');
  const existing = { id: 'message', user_id: 'owner', wamid: 'confirmed' };
  const service = vm.runInNewContext(ts.transpileModule(`new class { ${method.getText(source)} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    MessageModel: { findById: async () => existing },
    HTTP400Error: class extends Error { constructor({ message }) { super(message); } },
  });
  assert.equal(await service.sendMessage({ messageUUID: 'message', user_id: 'owner' }), existing);
  await assert.rejects(service.sendMessage({ messageUUID: 'message', user_id: 'another-owner' }), /already exists/);
  delete existing.wamid;
  await assert.rejects(service.sendMessage({ messageUUID: 'message', user_id: 'owner' }), /already attempted/);
});

test('contact imports resume the existing list and row checkpoint without marking a continuation failed', async () => {
  const record = { status: 'processing', list_id: 'list', processed_rows: 1, successful_rows: 1 };
  const added = [];
  const { processContactImport } = moduleFrom('src/queues/processors/contactImport.processor.ts', {
    '../types': types, '../../runtime/temporaryFiles': {},
    '../../app/services/fpoLeadImport.service': {},
    '@surefy/console/models/importJob.model': {
      findById: async () => ({ ...record }), updateStatus: async (_id, status) => { record.status = status; },
      update: async (_id, changes) => Object.assign(record, changes),
      updateProgress: async (_id, changes) => Object.assign(record, changes),
      markAsFailed: async () => { throw new Error('Continuation was marked as failure'); },
      markAsCompleted: async (_id, result) => { record.status = 'completed'; record.result = result; },
    },
    '@surefy/console/models/contact.model': { findByPhone: async (_user, phone) => ({ id: phone }), update: async id => ({ id }) },
    '@surefy/console/models/contactList.model': {
      findById: async () => ({ id: 'list' }), create: async () => { throw new Error('Created duplicate list'); }, update: async () => {},
    },
    '@surefy/console/models/contactListRelation.model': { addContactToList: async id => added.push(id) },
    '@surefy/console/models/contactTagRelation.model': {}, '@surefy/console/models/contactTag.model': {},
    '@surefy/console/services/xlsxParser.service': {
      validateFile: async () => ({ valid: true }),
      parseContactsFromFile: async () => ({ contacts: ['one', 'two', 'three'].map(phone_number => ({ phone_number, attributes: {} })), headers: [], valid: 3, invalid: 0 }),
    },
    path: require('node:path'), '@surefy/console/utils': { normalizePhoneNumber: number => ({ number }) },
  });
  let checks = 0;
  const job = { id: 'job', data: { jobId: 'job', userId: 'u', companyId: 'c', filePath: '/fake.xlsx', listName: 'List', options: {} },
    updateProgress: async () => {}, shouldYield: () => ++checks > 1 };
  await assert.rejects(processContactImport(job), error => error instanceof types.ContinueJob);
  assert.equal(record.status, 'processing');
  assert.equal(record.processed_rows, 2);
  assert.deepEqual(added, ['two']);
  job.shouldYield = () => false;
  await processContactImport(job);
  assert.deepEqual(added, ['two', 'three']);
  assert.equal(record.result.imported, 3);
  assert.equal(record.status, 'completed');
});

test('campaign continuations respect pause; a fresh resume can start the same campaign', async () => {
  const campaign = { id: 'c', company_id: 'company', status: 'paused', total_recipients: 0 };
  const { processCampaignExecution } = moduleFrom('src/queues/processors/campaignExecution.processor.ts', {
    '../types': types,
    '@surefy/console/models/campaign.model': { findById: async () => campaign, updateStatus: async (_id, status) => { campaign.status = status; } },
    '@surefy/console/models/campaignMessage.model': { getPendingMessages: async () => [] },
    '@surefy/console/models/contact.model': {}, '@surefy/console/models/template.model': { findById: async () => ({}) },
    '@surefy/console/services/message.service': {},
  });
  const job = { data: { campaignId: 'c', companyId: 'company' }, checkpoint: { started: true }, updateProgress: async () => {},
    saveCheckpoint: async value => { job.checkpoint = value; }, shouldYield: () => false };
  await processCampaignExecution(job);
  assert.equal(campaign.status, 'paused');
  job.checkpoint = {};
  await processCampaignExecution(job);
  assert.equal(campaign.status, 'completed');
});
