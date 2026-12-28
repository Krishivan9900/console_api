const { test } = require('node:test');
const assert = require('node:assert/strict');
const { excelFile } = require('./helpers/fpo-import-runtime');
const axios = require('axios');

process.env.LAMBDA_MODE = 'true';
process.env.KRISHIVAN_INTERNAL_API_KEY = 'test-only';
const firebase = require.resolve('../library/surefy/src/config/firebase.config.js');
require.cache[firebase] = { id: firebase, loaded: true, exports: {} };

const business = require('../src/whatsappNumber');
const users = require('../src/app/models/user.model');
const jobs = require('../src/app/models/importJob.model');
const numbers = require('../src/app/models/phoneNumber.model');
const sessions = require('../src/app/models/chatSession.model');
const stored = require('../src/app/models/storesSession.model');
const contacts = require('../src/app/models/contact.model').default;
const auth = require('../src/app/services/auth.service').default;
const { findDashboardUploader } = require('../src/app/services/dashboardUploader');
const userData = require('../src/app/models/userData.model');
const messages = require('../src/app/services/message.service').default;
const meta = require('../src/app/services/meta.service').default;
const queue = require('../src/app/services/metaWebhookQueue.service');
const commands = [];
queue.enqueueLeadImport = async (id, offset) => commands.push({ id, offset });
const { requestUpload, confirmUpload, processUpload } = require('../src/app/services/whatsappLeadImport.service');

const sender = '919123456789';
function setup(t, role, file) {
  commands.length = 0;
  const records = new Map(), sent = [], created = [], saved = [], remote = [];
  const account = { user_id: 'dashboard-user', id: 'directory-code', role,
    mobile_number: sender.slice(2), isActive: true, passwordHash: 'private' };
  const mock = (target, key, fn) => t.mock.method(target, key, fn);
  mock(userData, 'findActiveByMobileNumber', async () => []);
  mock(userData, 'findByMobileNumber', async phone => created.filter(user =>
    user.phone === phone || user.mobile_number === phone
  ));
  mock(userData, 'create', async data => {
    const user = { ...data, id: 'local-' + created.length };
    created.push({ ...user, phone: data.mobile_number });
    return user;
  });
  mock(axios, 'post', async (url, data, config) => {
    assert.equal(config.headers['X-Internal-Api-Key'], 'test-only');
    if (url.endsWith('/check-user')) {
      return { data: { success: true, data: data.mobile_number === account.mobile_number ? account : { user_id: 'existing' } } };
    }
    assert(url.endsWith('/register-user'));
    if (data.mobile_number === '9876500004') throw Object.assign(new Error('Conflict'), { response: { status: 409, data: {} } });
    remote.push(data);
    return { data: { data: { user_id: 'farmer-' + remote.length } } };
  });
  mock(numbers, 'findByPhoneNumberId', async id => id === business && ({ company_id: 'company', user_id: 'bot' }));
  mock(users, 'findByPhone', async phone => created.find(u => u.phone === phone));
  mock(users, 'create', async data => {
    const user = { ...data, id: 'local-' + created.length };
    created.push(user);
    return user;
  });
  mock(auth, 'hashPassword', async () => 'hashed');
  mock(contacts, 'findByUserPhoneNumber', async () => null);
  mock(stored, 'create', async data => { saved.push(data); return { id: 'stored-' + saved.length }; });
  mock(sessions, 'findActiveByPhoneNumberId', async () => null);
  mock(jobs, 'createFpoImport', async data => {
    const created = !records.has(data.id);
    if (created) records.set(data.id, { ...data, import_options: JSON.stringify(data.import_options) });
    return { created, job: records.get(data.id) };
  });
  mock(jobs, 'findById', async id => records.get(id));
  mock(jobs, 'update', async (id, data) => Object.assign(records.get(id), structuredClone(data)));
  mock(jobs, 'confirmWhatsAppUpload', async id => {
    const job = records.get(id);
    if (job.status !== 'awaiting_confirmation' || job.whatsapp.expiresAt <= Date.now()) return { modifiedCount: 0 };
    job.status = 'queued';
    return { modifiedCount: 1 };
  });
  mock(jobs, 'claimFpoNotification', async (id, key) => {
    if (records.get(id)[key]) return false;
    return records.get(id)[key] = true;
  });
  mock(messages, 'sendChatBotMessage', async (number, user, data) => {
    assert.equal(number, business);
    assert.equal(user, sender);
    sent.push(data);
    return { messages: [{ id: 'response' }] };
  });
  mock(meta, 'downloadMediaBuffer', async () => ({ buffer: file }));
  const upload = (number = business) => requestUpload({ file, phoneNumberId: number,
    uploadingFpoPhone: sender, messageId: 'wa-upload', document: { id: 'doc', filename: 'farmers.xlsx' } });
  const button = () => sent[0].interactive.action.buttons[0].reply.id;
  const run = async (ms = 30000) => processUpload(commands.shift().id, 1, () => ms);
  return { sent, created, saved, remote, account, upload, button, run, job: () => [...records.values()][0] };
}

test('dashboard VLE sends one file, confirms from the same chat and imports only new farmers', async t => {
  const rt = setup(t, 'vle', excelFile(5, { roles: ['farmer', 'trader', 'vle', 'farmer', 'farmer'], missingPhoneRows: [3] }));
  assert.deepEqual(await auth.checkExistUser(sender), { role: 'vle', id: 'directory-code', deleted_at: null });
  await assert.rejects(rt.upload('second-business'), { code: 'WHATSAPP_NUMBER_NOT_CONFIGURED' });
  assert.equal(rt.sent.length, 0);
  await rt.upload();
  await rt.upload();
  assert.equal(rt.sent.length, 1);
  assert.equal(rt.created.length, 0);
  await confirmUpload(business, 'wrong-sender', rt.button());
  await confirmUpload('second-business', sender, rt.button());
  await confirmUpload(business, sender, rt.button().slice(0, -36) + '0'.repeat(36));
  assert.equal(commands.length, 0);
  await confirmUpload(business, sender, rt.button());
  await rt.run();
  assert.equal(rt.job().status, 'completed');
  assert.equal(rt.job().result.imported_count, 2);
  assert.deepEqual(rt.job().result.failed.map(f => f.row), [3, 4, 6]);
  assert.match(rt.sent.at(-1).text, /already registered/);
  assert.equal(rt.created.length, 2);
  assert.equal(rt.created[1].phone, null);
  for (const row of rt.created) {
    assert.equal(row.vle_user_id, 'dashboard-user');
    assert.equal(row.role, 'farmer');
    assert.equal(row.parent_user_id, null);
  }
  for (const row of rt.remote) {
    assert.equal(row.created_by, 'vle');
    assert.equal(row.createdById, 'dashboard-user');
    assert.equal(row.creationSource, 'whatsapp_excel');
  }
  assert.equal(rt.saved[0].data.fpo_id, undefined);
  assert.equal(rt.saved[0].data.vle_user_id, 'dashboard-user');
  await confirmUpload(business, sender, rt.button());
  await processUpload(rt.job().id, 2, () => 30000);
  assert.equal(commands.length, 0);
  assert.equal(rt.created.length, 2);
});

test('dashboard-only FPO uses the same number and keeps multi-role support across chunk retries', async t => {
  const rt = setup(t, 'fpo', excelFile(13, { roles: ['farmer', 'trader'], missingPhoneRows: [4] }));
  assert.equal((await auth.checkExistUser(sender)).role, 'fpo');
  await rt.upload();
  await confirmUpload(business, sender, rt.button());
  await rt.run(12000);
  assert.equal(rt.job().status, 'processing');
  assert.equal(commands[0].offset, 1);
  await rt.run();
  assert.equal(commands[0].offset, 11);
  await rt.run();
  assert.equal(rt.remote.length, 13);
  assert.equal(rt.remote[1].role, 'trader');
  assert(rt.remote.every(r => r.created_by === 'fpo' && r.createdById === 'dashboard-user'));
  assert.equal(rt.created[0].role, 'fpo');
  assert(rt.created.slice(1).every(row => row.parent_user_id === rt.created[0].id && !row.vle_user_id));
  assert.equal(rt.job().result.imported_count, 13);
  assert.match(rt.sent.at(-1).text, /100%/);
});

test('local user_data role lookup is used before the dashboard API', async t => {
  t.mock.method(userData, 'findActiveByMobileNumber', async () => [{
    mobile_number: '8340073458',
    role: 'fpo',
    user_id: '696878c370501ee6c597415e',
    id: 'FPO98597411',
    isActive: true,
    status: 'active',
    isDeleted: false,
  }]);
  let apiCalled = false;
  t.mock.method(axios, 'post', async () => {
    apiCalled = true;
    return { data: { success: false } };
  });

  assert.deepEqual(await findDashboardUploader('918340073458'), {
    role: 'fpo',
    phone: '8340073458',
    user_id: '696878c370501ee6c597415e',
    id: 'FPO98597411',
  });
  assert.equal(apiCalled, false);
});

test('dashboard role lookup checks every matching document and ignores inactive roles', async t => {
  t.mock.method(userData, 'findActiveByMobileNumber', async () => []);
  let records = [
        {
          mobile_number: '8340073458',
          role: 'vle',
          user_id: 'VLE87842790',
          id: 'VLE87842790',
          isActive: false,
          status: 'inactive',
          isDeleted: true,
        },
        {
          mobile_number: '8340073458',
          role: 'fpo',
          user_id: '696878c370501ee6c597415e',
          id: 'FPO98597411',
          isActive: true,
          status: 'active',
          isDeleted: false,
        },
      ];
  t.mock.method(axios, 'post', async () => ({ data: { success: true, data: records } }));

  assert.deepEqual(await findDashboardUploader('918340073458'), {
    role: 'fpo',
    phone: '8340073458',
    user_id: '696878c370501ee6c597415e',
    id: 'FPO98597411',
  });

  records = [{
        mobile_number: '8340073458',
        role: 'vle',
        user_id: 'VLE87842790',
        id: 'VLE87842790',
        isActive: false,
        status: 'inactive',
        isDeleted: true,
      }];
  assert.equal(await findDashboardUploader('8340073458'), null);
});

test('inactive, deleted, district coordinator and self-selected accounts cannot authorize imports', async t => {
  const rt = setup(t, 'vle', excelFile(1));
  const original = { ...rt.account };
  for (const change of [{ isActive: false }, { isDeleted: true }, { partnerRole: 'DC' }, { partner_mode: 'DC' },
    { status: 'suspended' }, { role: 'farmer' }, { role: 'micro-entrepreneur' }, { role: 'micro_entrepreneur' },
    { role: 'vle', isActive: undefined }, { mobile_number: '9999999999' }]) {
    Object.assign(rt.account, change);
    await rt.upload();
    assert.match(rt.sent.at(-1).text, /active FPO or VLE/);
    for (const key of Object.keys(change)) rt.account[key] = original[key];
  }
  assert.equal(rt.job(), undefined);
  assert.equal(rt.remote.length, 0);
});

test('revocation after file upload prevents any registration', async t => {
  const rt = setup(t, 'vle', excelFile(1));
  await rt.upload();
  await confirmUpload(business, sender, rt.button());
  rt.account.isActive = false;
  await rt.run();
  assert.equal(rt.job().status, 'failed');
  assert.equal(rt.remote.length, 0);
});

test('a stale button cannot confirm and the multipart API cannot claim a VLE phone', async t => {
  const file = excelFile(1);
  const rt = setup(t, 'vle', file);
  await rt.upload();
  rt.job().whatsapp.expiresAt = 0;
  await confirmUpload(business, sender, rt.button());
  assert.equal(commands.length, 0);
  rt.created.push({ role: 'vle', phone: sender, user_id: 'dashboard-user' });
  await assert.rejects(auth.importFpoLeads(file, business, sender), /active registered uploader/);
  assert.equal(rt.remote.length, 0);
});

test('Kannada upload confirmation, delayed completion and expiration use the saved language', async t => {
  const rt = setup(t, 'vle', excelFile(2));
  t.mock.method(sessions, 'findActiveByPhoneNumberId', async () => ({ id: 'session', current_node_id: 'upload', variables: { native_language: 'ಕನ್ನಡ' } }));
  await rt.upload();
  assert.equal(rt.job().whatsapp.nativeLanguage, 'kannada');
  assert.match(rt.sent[0].interactive.body.text, /15 ನಿಮಿಷಗಳೊಳಗೆ ದೃಢೀಕರಿಸಿ/);
  assert.match(rt.sent[0].interactive.body.text, /farmers.xlsx.*2/);
  assert.equal(rt.sent[0].interactive.action.buttons[0].reply.title, 'ದೃಢೀಕರಿಸಿ');
  rt.job().whatsapp.expiresAt = 0;
  await confirmUpload(business, sender, rt.button());
  assert.match(rt.sent.at(-1).text, /ದೃಢೀಕರಣದ ಅವಧಿ ಮುಗಿದಿದೆ/);
  assert.equal(commands.length, 0);
  rt.job().whatsapp.expiresAt = Date.now() + 60000;
  t.mock.method(sessions, 'findActiveByPhoneNumberId', async () => null);
  await confirmUpload(business, sender, rt.button());
  await rt.run();
  assert.match(rt.sent.at(-1).text, /ಸಂಪರ್ಕಗಳ ಆಮದು ಪೂರ್ಣಗೊಂಡಿದೆ/);
  assert.match(rt.sent.at(-1).text, /2 ರೈತ ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲಾಗಿದೆ/);
});

test('Kannada upload denial and access revocation remain localized and never register rows', async t => {
  const rt = setup(t, 'vle', excelFile(1));
  t.mock.method(sessions, 'findActiveByPhoneNumberId', async () => ({ variables: { native_language: 'kn' } }));
  rt.account.isActive = false;
  await rt.upload();
  assert.match(rt.sent.pop().text, /ನೋಂದಾಯಿತ WhatsApp ಸಂಖ್ಯೆಯಿಂದ/);
  rt.account.isActive = true;
  await rt.upload();
  await confirmUpload(business, sender, rt.button());
  rt.account.isActive = false;
  await rt.run();
  assert.match(rt.sent.at(-1).text, /ಸಕ್ರಿಯ FPO ಅಥವಾ VLE/);
  assert.equal(rt.remote.length, 0);
});
