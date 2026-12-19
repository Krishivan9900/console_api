const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const XLSX = require('xlsx');
const { fpoFormat } = require('./helpers/fpo-import-runtime');

function service(file, methods, globals) {
  const source = ts.createSourceFile(file, fs.readFileSync(path.join(__dirname, '../src/app/services', file), 'utf8'), ts.ScriptTarget.Latest, true);
  const declaration = source.statements.find(ts.isClassDeclaration);
  const members = declaration.members.filter(member => methods.includes(member.name?.getText(source)));
  const code = `new class { ${members.map(member => member.getText(source)).join('\n')} }`;
  return vm.runInNewContext(ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, { console: { log() {}, warn() {}, error() {} }, ...globals });
}

function runtime(options = {}) {
  const events = [];
  const auth = service('auth.service.js', ['generateFpoLeadsTemplate'], { XLSX, ...fpoFormat, fpoLeadImportFormat_1: fpoFormat });
  const sender = service('message.service.js', ['sendChatBotMessage'], {
    AuthService: auth,
    i18n_1: require('../src/app/services/chatbot/i18n'),
    auth_service_1: { default: auth },
    PhoneNumberModel: { findByPhoneNumberId: async () => ({ id: 'local-number', user_id: 'owner', company_id: 'company' }) },
    phoneNumber_model_1: { default: { findByPhoneNumberId: async () => ({ id: 'local-number', user_id: 'owner', company_id: 'company' }) } },
    MessageModel: { create: async data => events.push({ kind: 'save', data }) },
    message_model_1: { default: { create: async data => events.push({ kind: 'save', data }) } },
    uuidv4: () => 'uuid',
    uuid_1: { v4: () => 'uuid' },
    MetaService: {
      sendMessage: async (phoneNumberId, payload) => {
        events.push({ kind: 'send', phoneNumberId, payload });
        if (options.sendError) throw new Error('Send failed');
        return { messages: [{ id: `${payload.type}-id` }] };
      },
      uploadMedia: async (phoneNumberId, file, type) => {
        events.push({ kind: 'upload', phoneNumberId, file, type });
        if (options.uploadError) throw new Error('Upload failed');
        return { id: 'sample-media' };
      },
    },
    meta_service_1: { default: {
      sendMessage: async (phoneNumberId, payload) => {
        events.push({ kind: 'send', phoneNumberId, payload });
        if (options.sendError) throw new Error('Send failed');
        return { messages: [{ id: `${payload.type}-id` }] };
      },
      uploadMedia: async (phoneNumberId, file, type) => {
        events.push({ kind: 'upload', phoneNumberId, file, type });
        if (options.uploadError) throw new Error('Upload failed');
        return { id: 'sample-media' };
      },
    } },
  });
  return { sender, events };
}

const prompt = 'Please Import excel file for onboarding fpo leads';

test('all saved sample spreadsheets contain exactly name, phone, role, village, state and district', () => {
  assert.deepEqual(Array.from(fpoFormat.FPO_LEAD_IMPORT_COLUMNS), ['name', 'phone', 'role', 'village', 'state', 'district']);
  for (const file of ['docs/fpo_leads_import_sample.xlsx', 'docs/samples/fpo_leads_import_sample.xlsx',
    'docs/fpo_leads_import_919372597458.xlsx', 'docs/samples/vle_leads_import_sample.xlsx']) {
    const workbook = XLSX.readFile(path.join(__dirname, '..', file));
    for (const sheet of Object.values(workbook.Sheets)) {
      const headers = XLSX.utils.sheet_to_json(sheet, { header: 1 })[0];
      assert(headers.includes('phone'));
      assert.deepEqual(headers, Array.from(fpoFormat.FPO_LEAD_IMPORT_COLUMNS));
      assert(!headers.some(header => /^fpo(?:phone)?number$/i.test(String(header).replace(/[ _-]/g, ''))), file);
    }
  }
});

test('FPO registration sends its Excel sample while VLE registration continues to its services menu', async () => {
  const flow = require('../krishivan-unified.flow.json');
  for (const welcomeId of ['19b0b848-0763-40b8-94f4-5e1360f40434',
    '20804977-a74d-4e8c-bd50-64d3b1064ee2', 'dd6c1d42-01f1-43fd-a630-4a9e3b89ec36',
    'fee66286-c634-40af-8625-b88d3a7dc5b3', 'c49d7141-f97c-4926-bdb6-5c6c0ecc294f', '8f9e27b2-83d3-42ff-9f05-c84921ec42de']) {
    let nextId = flow.edges.find(e => e.source === welcomeId).target;
    if (flow.nodes.find(node => node.id === nextId).data.key === '@condition/condition-action') {
      nextId = flow.edges.find(edge => edge.source === nextId && edge.data.condition === true).target;
    }
    const role = ['19b0b848-0763-40b8-94f4-5e1360f40434',
      '20804977-a74d-4e8c-bd50-64d3b1064ee2', 'dd6c1d42-01f1-43fd-a630-4a9e3b89ec36'].includes(welcomeId) ? 'fpo' : 'vle';
    const upload = flow.nodes.find(n => n.id === nextId);
    if (role === 'vle') {
      assert.equal(upload.data.key, '@whatsapp/send-button-message');
      assert.equal(upload.data.attributes.variable, 'service');
      const importButton = upload.data.attributes.message.interactive.action.buttons
        .find(button => button.reply.id.endsWith('/import'));
      assert(importButton, 'VLE services menu must retain its role-checked upload option');
      const importRoute = flow.edges.find(edge => edge.data?.button_id === importButton.reply.id);
      const lookup = flow.nodes.find(node => node.id === importRoute.target);
      assert.equal(lookup.data.key, '@http/http-request');
      const registrationCheckEdge = flow.edges.find(edge => edge.source === lookup.id);
      const registrationCheck = flow.nodes.find(node => node.id === registrationCheckEdge.target);
      assert.equal(registrationCheck.data.key, '@condition/condition-action');
      const uploadRoleCheckEdge = flow.edges.find(edge => edge.source === registrationCheck.id && edge.data.condition === true);
      const uploadRoleCheck = flow.nodes.find(node => node.id === uploadRoleCheckEdge.target);
      assert.equal(uploadRoleCheck.data.key, '@condition/condition-action');
      const farmerActionsEdge = flow.edges.find(edge => edge.source === uploadRoleCheck.id && edge.data.condition === true);
      const farmerActions = flow.nodes.find(node => node.id === farmerActionsEdge.target);
      assert.equal(farmerActions.data.key, '@whatsapp/send-list-message');
      assert.equal(farmerActions.data.attributes.variable, 'vle_action');
      const language = welcomeId === 'fee66286-c634-40af-8625-b88d3a7dc5b3' ? 'en'
        : welcomeId === 'c49d7141-f97c-4926-bdb6-5c6c0ecc294f' ? 'hi' : 'te';
      assert.deepEqual(farmerActions.data.attributes.message.interactive.action.sections.flatMap(section => section.rows.map(item => item.title)),
        {
          en: ['Register Farmer', 'Register + requirement', 'Add Farmer Req.', 'View VLE Farmers'],
          hi: ['किसान पंजीकरण', 'पंजीकरण + आवश्यकता', 'आवश्यकता जोड़ें', 'मेरे किसान देखें'],
          te: ['రైతు నమోదు', 'నమోదు + అవసరం', 'రైతు అవసరం', 'నా రైతులను చూడండి'],
        }[language]);
      continue;
    }
    assert.equal(upload.data.key, '@whatsapp/ask-question');
    assert.equal(upload.data.attributes.variable, 'excel_file');
    assert.equal(upload.data.attributes.resumeOnFpoImport, true);
    const { sender, events } = runtime();
    assert.equal(upload.data.attributes.message.text.body, 'Please Import excel file for onboarding {{lead_import_role}} leads');
    await sender.sendChatBotMessage('760184003848443', 'recipient', { messages: [
      { type: 'text', text: 'Your account has been created successfully.' },
      { type: 'text', text: upload.data.attributes.message.text.body.replace('{{lead_import_role}}', role) },
    ] });
    const sent = events.filter(e => e.kind === 'send');
    assert.deepEqual(sent.map(e => e.payload.type), ['text', 'text', 'document']);
    assert.match(sent[1].payload.text.body, /^FPO upload/);
    assert.match(sent[1].payload.text.body, /Confirm upload/);
    assert.equal(sent[2].payload.document.filename, `${role}_leads_import_sample.xlsx`);
    const workbook = XLSX.read(events.find(event => event.kind === 'upload').file.buffer, { type: 'buffer' });
    assert.equal(workbook.SheetNames[0], `${role.toUpperCase()} Leads`);
    assert(sent.every(e => e.phoneNumberId === '760184003848443'));
  }
});

test('VLE prompts attach a VLE workbook with only farmer examples and the shared import columns', async () => {
  for (const text of ['Please Import excel file for onboarding vle leads',
    { body: '  PLEASE IMPORT EXCEL\n FILE FOR ONBOARDING VLE LEADS.  ' }]) {
    const { sender, events } = runtime();
    await sender.sendChatBotMessage('number', 'recipient', { type: 'text', text });
    assert.deepEqual(events.filter(event => event.kind === 'send').map(event => event.payload.type), ['text', 'document']);
    const upload = events.find(event => event.kind === 'upload');
    assert.equal(upload.file.originalname, 'vle_leads_import_sample.xlsx');
    const workbook = XLSX.read(upload.file.buffer, { type: 'buffer' });
    assert.deepEqual(workbook.SheetNames, ['VLE Leads']);
    const sheet = workbook.Sheets['VLE Leads'];
    assert.deepEqual(XLSX.utils.sheet_to_json(sheet, { header: 1 })[0], Array.from(fpoFormat.FPO_LEAD_IMPORT_COLUMNS));
    const rows = XLSX.utils.sheet_to_json(sheet);
    assert(rows.length > 0 && rows.every(row => row.role === 'farmer'));
    assert.equal(events.at(-1).data.content.document.filename, 'vle_leads_import_sample.xlsx');
  }
});

test('onboarding prompt is followed by a real Excel sample sent to the same recipient and stored', async () => {
  const { sender, events } = runtime();
  await sender.sendChatBotMessage('number', 'recipient', { type: 'text', text: prompt });
  assert.deepEqual(events.map(event => event.kind), ['send', 'save', 'upload', 'send', 'save']);
  const upload = events.find(event => event.kind === 'upload');
  assert.equal(upload.phoneNumberId, 'number');
  assert.equal(upload.file.originalname, 'fpo_leads_import_sample.xlsx');
  assert.equal(upload.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const workbook = XLSX.read(upload.file.buffer, { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets['FPO Leads']);
  assert.equal(rows.length, 3);
  assert(rows.every(row => row.name && row.role && row.state));
  assert(rows.some(row => !row.phone), 'The sample demonstrates an optional phone number');
  assert(rows.some(row => !row.village && !row.district), 'The sample demonstrates optional location fields');
  assert(rows.every(row => !Object.hasOwn(row, 'fpo_phone_number') && !Object.hasOwn(row, 'fpo_number')));
  const document = events.filter(event => event.kind === 'send')[1];
  assert.equal(document.phoneNumberId, 'number');
  assert.equal(document.payload.to, 'recipient');
  assert.equal(document.payload.type, 'document');
  assert.equal(document.payload.document.id, 'sample-media');
  assert.equal(document.payload.document.filename, upload.file.originalname);
  assert.equal(events.at(-1).data.type, 'document');
});

test('sample follows prompts with text objects, capitalization, whitespace and a trailing period', async () => {
  const { sender, events } = runtime();
  await sender.sendChatBotMessage('number', 'recipient', {
    type: 'text', text: { body: '  PLEASE IMPORT EXCEL\n FILE FOR ONBOARDING FPO LEADS.  ' },
  });
  assert.deepEqual(events.filter(event => event.kind === 'send').map(event => event.payload.type), ['text', 'document']);
});

test('batched responses send the sample directly after the prompt', async () => {
  const { sender, events } = runtime();
  await sender.sendChatBotMessage('number', 'recipient', { messages: [
    { type: 'text', text: prompt },
    { type: 'text', text: 'Next message' },
  ] });
  assert.deepEqual(events.filter(event => event.kind === 'send').map(event => event.payload.type), ['text', 'document', 'text']);
});

test('unrelated and ignored responses never upload a sample', async () => {
  const { sender, events } = runtime();
  await sender.sendChatBotMessage('number', 'recipient', { type: 'text', text: 'Welcome' });
  await sender.sendChatBotMessage('number', 'recipient', { type: 'text', text: prompt, ignoreMessage: true });
  assert.equal(events.filter(event => event.kind === 'send').length, 1);
  assert.equal(events.filter(event => event.kind === 'upload').length, 0);
});

test('a failed prompt send never uploads or sends the sample', async () => {
  const { sender, events } = runtime({ sendError: true });
  assert.equal(await sender.sendChatBotMessage('number', 'recipient', { type: 'text', text: prompt }), null);
  assert.equal(events.filter(event => event.kind === 'upload').length, 0);
});

test('an upload failure does not send a document with a missing media ID', async () => {
  const { sender, events } = runtime({ uploadError: true });
  assert.equal(await sender.sendChatBotMessage('number', 'recipient', { type: 'text', text: prompt }), null);
  assert.equal(events.filter(event => event.kind === 'send').length, 1);
});

test('Meta media uploads accept generated buffers and existing disk files', async () => {
  for (const inMemory of [true, false]) {
    const fields = [];
    const buffer = Buffer.from('sample');
    const stream = { diskStream: true };
    class FormData {
      append(...args) { fields.push(args); }
      getHeaders() { return { 'content-type': 'multipart/form-data; boundary=test' }; }
    }
    const media = service('meta.service.js', ['uploadMedia'], {
      require: name => name === 'form-data' ? FormData : { createReadStream: file => {
        assert.equal(file, 'sample.xlsx');
        return stream;
      } },
    });
    media.accessToken = 'token';
    media.client = { post: async (url, form, options) => {
      assert.equal(url, '/number/media');
      assert.equal(options.headers.Authorization, 'Bearer token');
      return { data: { id: 'uploaded' } };
    } };
    const result = await media.uploadMedia('number', {
      originalname: 'sample.xlsx', mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ...(inMemory ? { buffer } : { path: 'sample.xlsx' }),
    }, 'document');
    assert.equal(result.id, 'uploaded');
    assert.equal(fields[1][1], inMemory ? buffer : stream);
    assert.equal(fields[1][2].filename, 'sample.xlsx');
  }
});

test('Kannada upload metadata attaches the right workbook without forwarding internal metadata to WhatsApp', async () => {
  for (const role of ['fpo', 'vle']) {
    const { sender, events } = runtime();
    await sender.sendChatBotMessage('number', 'recipient', {
      type: 'text', text: `${role} ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.`,
      leadImportTemplateRole: role, nativeLanguage: 'kannada',
    });
    const sent = events.filter(event => event.kind === 'send');
    assert.deepEqual(sent.map(event => event.payload.type), ['text', 'document']);
    assert.equal(sent[0].payload.leadImportTemplateRole, undefined);
    assert.equal(sent[0].payload.nativeLanguage, undefined);
    assert.match(sent[0].payload.text.body, /ದೃಢೀಕರಿಸಿ/);
    assert.match(sent[0].payload.text.body, role === 'vle' ? /role ಮೌಲ್ಯವನ್ನು farmer/ : /ಅವರ role ತುಂಬಿ/);
    assert.equal(sent[1].payload.document.filename, `${role}_leads_import_sample.xlsx`);
  }
});
