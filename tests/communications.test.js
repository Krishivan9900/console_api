const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { analyticsRange, deliveryMetrics } = require('../src/app/services/communications.logic');
class ApiError extends Error { constructor({message}) { super(message); } }
function runtime(overrides = {}) {
  const file = path.join(__dirname, '../src/app/services/campaign.service.js'), source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const cls = source.statements.find(ts.isClassDeclaration), members = cls.members.filter(member => ['createCampaign','resolveTemplateVariables'].includes(member.name?.getText(source)));
  const writes = [];
  const globals = { console: { log() {} }, Date, Set, HTTP400Error: ApiError, HTTP404Error: ApiError,
    HTTP400Error_1: { default: ApiError }, HTTP404Error_1: { default: ApiError },
    phoneNumber_model_1: { default: { findByPhoneNumberId: async () => ({ id: 'phone-db-id', user_id: 'fpo-1', company_id: 'company', waba_id: 'waba', status: 'active' }) } },
    TemplateModel: { findById: async () => ({ id: 'template', user_id: 'fpo-1', company_id: 'company', waba_id: 'waba', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hello {{1}}' }] }) },
    template_model_1: { default: { findById: async () => ({ id: 'template', user_id: 'fpo-1', company_id: 'company', waba_id: 'waba', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hello {{1}}' }] }) } },
    ContactService: { getContactsByFilters: async (userId, companyId) => { assert.equal(userId, 'fpo-1'); assert.equal(companyId, 'company'); return [{ id: 'contact', name: 'Farmer One' }]; } },
    contact_service_1: { default: { getContactsByFilters: async (userId, companyId) => { assert.equal(userId, 'fpo-1'); assert.equal(companyId, 'company'); return [{ id: 'contact', name: 'Farmer One' }]; } } },
    CampaignModel: { createWithRecipients: async (data, recipients) => { writes.push({ data, recipients }); return { id: 'campaign', ...data }; } },
    campaign_model_1: { default: { createWithRecipients: async (data, recipients) => { writes.push({ data, recipients }); return { id: 'campaign', ...data }; } } }, ...overrides };
  const service = vm.runInNewContext(ts.transpileModule(`new class { ${members.map(member => member.getText(source)).join('\n')} }`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, globals);
  return { service, writes };
}
const draft = { name: 'Season update', phone_number_id: 'meta-number', template_id: 'template', parameter_mapping: { '1': 'fullName' } };
test('broadcast writes an owned draft and recipients atomically using the canonical phone reference', async () => {
  const { service, writes } = runtime();
  const result = await service.createCampaign('fpo-1', 'company', draft);
  assert.equal(result.status, 'draft'); assert.equal(result.phone_number_id, 'phone-db-id'); assert.equal(writes.length, 1);
  assert.equal(writes[0].recipients[0].user_id, 'fpo-1'); assert.equal(writes[0].recipients[0].template_variables['1'], 'Farmer One');
});
test('foreign sending numbers, foreign templates, missing values and invalid schedules never create broadcasts', async () => {
  const foreignPhone = runtime({ phoneNumber_model_1: { default: { findByPhoneNumberId: async () => ({ user_id: 'other', company_id: 'company', status: 'active' }) } } });
  await assert.rejects(foreignPhone.service.createCampaign('fpo-1', 'company', draft), /assigned/); assert.equal(foreignPhone.writes.length, 0);
  const foreignTemplate = runtime({ template_model_1: { default: { findById: async () => ({ user_id: 'other', company_id: 'company', status: 'APPROVED' }) } } });
  await assert.rejects(foreignTemplate.service.createCampaign('fpo-1', 'company', draft), /Template not found/);
  const { service, writes } = runtime();
  await assert.rejects(service.createCampaign('fpo-1', 'company', { ...draft, parameter_mapping: {} }), /all template/);
  await assert.rejects(service.createCampaign('fpo-1', 'company', { ...draft, scheduled_at: 'not-a-date' }), /future/);
  await assert.rejects(service.createCampaign('fpo-1', 'company', { ...draft, scheduled_at: '2000-01-01' }), /future/);
  assert.equal(writes.length, 0);
});
test('empty audiences cannot create a campaign and scheduled broadcasts retain their requested time', async () => {
  const empty = runtime({ contact_service_1: { default: { getContactsByFilters: async () => [] } } });
  await assert.rejects(empty.service.createCampaign('fpo-1', 'company', draft), /No contacts/); assert.equal(empty.writes.length, 0);
  const { service } = runtime(); const at = new Date(Date.now() + 86400000).toISOString();
  const row = await service.createCampaign('fpo-1', 'company', { ...draft, scheduled_at: at });
  assert.equal(row.status, 'scheduled'); assert.equal(row.scheduled_at.toISOString(), at);
});
test('analytics handles empty denominators and bounds valid calendar dates', () => {
  assert.equal(deliveryMetrics({}).readRate, 0); assert.equal(deliveryMetrics({ sent: '100', delivered: '80', read: '40' }).readRate, 50);
  assert.equal(deliveryMetrics({ sent: '100', delivered: '80', read: '40' }).deliveryRate, 80);
  assert.throws(() => analyticsRange({ from: '2026-02-30', to: '2026-03-01' }));
  assert.throws(() => analyticsRange({ from: '2027-01-01', to: '2026-01-01' }));
  assert.throws(() => analyticsRange({ from: '2020-01-01', to: '2026-01-01' }));
  const day = analyticsRange({ from: '2026-12-13', to: '2026-12-13' });
  assert.equal(day.from.toISOString(), '2026-12-12T18:30:00.000Z');
  assert.equal(day.until.toISOString(), '2026-12-13T18:30:00.000Z');
});
test('campaign HTTP ownership guard denies foreign and deleted campaigns before actions', async () => {
  const file = path.join(__dirname, '../src/routes/campaign.route.js'), code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const params = {}, router = { param(name, fn) { params[name] = fn; }, post() {}, get() {}, delete() {} };
  let record = { user_id: 'owner', company_id: 'company' };
  const controller = new Proxy({}, { get: () => () => {} });
  vm.runInNewContext(code, { exports: {}, require(name) { if (name === 'express') return { Router: () => router }; if (name.includes('campaign.model')) return { __esModule: true, default: { findById: async () => record } }; if (name.includes('controller')) return { __esModule: true, default: controller }; if (name.includes('plan')) return { checkPlanLimit: () => () => {} }; return {}; } });
  const response = () => ({ statusCode: 200, status(value) { this.statusCode = value; return this; }, json() {} });
  let next = 0; const res = response();
  await params.id({ userId: 'other', companyId: 'company' }, res, () => next++, 'id'); assert.equal(res.statusCode, 404); assert.equal(next, 0);
  await params.id({ userId: 'owner', companyId: 'company' }, response(), () => next++, 'id'); assert.equal(next, 1);
  record.deleted_at = new Date(); await params.id({ userId: 'owner', companyId: 'company' }, res, () => next++, 'id'); assert.equal(next, 1);
});
test('WhatsApp authorization reloads account status and rejects disabled or deleted users', async () => {
  const file = path.join(__dirname, '../library/surefy/src/middleware/jwtAuth.middleware.js');
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  let account = { id: 'account', company_id: 'company', status: 'active' };
  vm.runInNewContext(code, { exports, process: { env: { JWT_SECRET: 'test-only' } }, console: { log() {}, error() {} }, require(name) {
    if (name === 'jsonwebtoken') return { __esModule: true, default: { verify: () => ({ userId: 'public-id' }) } };
    if (name.includes('user.model')) return { __esModule: true, default: { findByUserId: async () => account } };
    if (name.includes('HTTP401Error')) return { __esModule: true, default: ApiError };
    return {};
  } });
  const run = async () => { let error; const req = { headers: { authorization: 'Bearer test' } }; await exports.jwtAuthMiddleware(req, {}, e => { error = e; }); return { error, req }; };
  assert.equal((await run()).req.userId, 'account');
  for (const status of ['inactive','disabled','suspended','blocked']) { account.status = status; assert.ok((await run()).error); }
  account.status = 'active'; account.deleted_at = new Date(); assert.ok((await run()).error);
});
