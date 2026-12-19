const { createRequire } = require('./helpers/module-loader');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const { buildUnifiedFlow } = require('../scripts/build-unified-flow');
const flow = require('../krishivan-unified.flow.json');
const logic = require('../src/app/services/chatbot/engine/condition.logic');
const { normalizeRegistrationPhoneNumber } = require('../src/phone');
const farmerRegistration = require('../src/app/services/chatbot/flows/farmerRegistration');
const { matchesTriggerKeyword } = require('../src/app/services/chatbot/trigger.logic');
const productSearchLogic = require('../src/app/services/productSearch.logic');

function loadModule(file, mocks) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, {
    exports, URL, process: { env: {
      KRISHIVAN_INTERNAL_API_KEY: 'test-internal-key',
      WHATSAPP_VLE_FARMER_REGISTRATION_FLOW_ID: 'test-farmer-registration-flow',
      WHATSAPP_VLE_FARMER_REGISTRATION_REQUIREMENT_FLOW_ID: 'test-farmer-requirement-flow',
    } }, console: { log() {}, info() {}, error() {} },
    require: createRequire(file, mocks),
  });
  return exports;
}

function runtime({ registered = true, override, bot = flow, dashboardRole } = {}) {
  bot = { id: 'bot', user_id: 'owner', flow_type: 'menu', ...bot };
  const requests = [];
  const catalogLookups = [];
  const downloads = [];
  let restarts = 0;
  let incomingCount = 0;
  let flowTokenCount = 0;
  const withMessageId = message => ({ id: message.id || `wamid.test.${++incomingCount}`, ...message });
  const session = {
    id: 'session', chatbot_id: bot.id, active: true, phoneNumberId: '760184003848443',
    variables: { phone_number: '919372597458' },
  };
  const model = {
    update: async (_id, data) => Object.assign(session, data),
    findActiveByPhoneNumberId: async (phone, number) => session.active &&
      session.variables.phone_number === phone && session.phoneNumberId === number ? session : null,
    findActiveSession: async ({ phoneNumber, phoneNumberId, chatbotId }) => session.active &&
      session.variables.phone_number === phoneNumber && session.phoneNumberId === phoneNumberId &&
      session.chatbot_id === chatbotId ? session : null,
    deactivateActiveSession: async () => { session.active = false; },
    deactivateOtherBots: async () => {},
    create: async data => { restarts++; return Object.assign(session, data); },
  };
  const user = { id: 'registered-customer', role: 'farmer', deleted_at: null };
  const catalogProducts = [
    { retailer_id: 'retailer-1', name: '160 GSM-18*24', description: 'Yellow Tarpaulin' },
    { retailer_id: 'related-tarp', name: 'Heavy Duty Tarp', description: 'Waterproof tarpaulin' },
    { retailer_id: 'unrelated-hose', name: 'Pressure Hose' },
  ];
  const { executeProductMessageNode } = loadModule('src/app/services/chatbot/engine/productSearch.js', {
    '@surefy/console/app/models/chatSession.model': model,
    '@surefy/console/models/productGroup.model': { getCatalogGroups: async () => [] },
    '../../../models/productVariant.model': {
      getDidYouMeanSuggestions: async () => [],
    },
    '@surefy/console/services/meta.service': { PRODUCT_LIST_MAX_ITEMS: 28,
      getAllCatalogProducts: async () => { throw new Error('Booking should reuse the ranked API response'); } },
    '../../productSearch.logic': productSearchLogic,
    '../i18n': require('../src/app/services/chatbot/i18n'),
  });
  const source = ts.createSourceFile('utils.js', fs.readFileSync(path.join(__dirname, '../src/utils.js'), 'utf8'), ts.ScriptTarget.Latest, true);
  const names = ['safeJSON', 'normalizeRole', 'normalizeLanguage', 'getRegistrationLocation', 'getRegistrationEmail', 'normalizeRegistrationData', 'replaceVariables', 'getNestedValue', 'replaceBodyVariables', 'buildWelcomeMessage', 'buildResponse'];
  const functions = source.statements.filter(n => ts.isFunctionDeclaration(n) && names.includes(n.name?.text))
    .map(n => n.getText(source).replace(/^export /, '')).join('\n');
  const utils = vm.runInNewContext(ts.transpileModule(`${functions}\n({replaceVariables,buildResponse});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, {
    console: { log() {} },
    catalogService: { getProductVariants: async (...args) => { catalogLookups.push(args); return { success: true, data: ['retailer-1'] }; } },
  });
  const uploadMenu = loadModule('src/app/services/chatbot/uploadMenu.js', {
    './i18n': require('../src/app/services/chatbot/i18n'),
    '../dashboardUploader': { findDashboardUploader: async phone => {
      assert.equal(phone, '919372597458');
      const role = typeof dashboardRole === 'function' ? dashboardRole() : dashboardRole;
      return role ? { user_id: 'owner', role } : null;
    } },
  });
  const { executeNode } = loadModule('src/app/services/chatbot/engine/executeNode.js', {
    '../uploadMenu': uploadMenu,
    axios: async request => {
      requests.push(request);
      const custom = override?.(request);
      if (custom instanceof Error) throw custom;
      if (custom) return { headers: {}, ...custom };
      let data;
      if (request.url.endsWith('/check-user')) data = registered
        ? { success: true, data: user }
        : { success: false, message: 'User not found', data: null };
      else if (request.url.endsWith('/verify-gstin')) data = { success: true, data: {
        valid: true, gstin: '36AAICK0914G1ZQ', company_details: { legal_name: 'Example FPO', pan: 'AAICK0914G' },
      } };
      else if (request.url.endsWith('/stored-chat-session')) {
        registered = true;
        data = { success: true, data: { data: request.data.session_data } };
      } else if (request.url.endsWith('/check-category')) {
        const { category, catalog_id } = request.data.session_data;
        const matches = productSearchLogic.rankProductMatches(catalogProducts, category);
        data = { success: true, data: matches.map(m => m.product.retailer_id), search_term: category, catalog_id,
          product_matches: matches.map(m => ({ ...m.product, match_type: m.matchType })) };
      }
      else if (request.url.endsWith('/api/vle/farmers') && request.method === 'POST') {
        data = { success: true, data: { farmer_id: 'FR12345678', registration_status: 'registered' } };
      }
      else if (request.url.includes('/api/vle/farmers/') && request.url.endsWith('/requirements')) {
        data = { success: true, data: { requirement_ids: ['requirement-1'], total_requirements_added: 1 } };
      }
      else if (request.url.endsWith('/api/vle/farmers') && request.method === 'GET') {
        data = { success: true, data: { farmers: [{ farmer_id: 'FR12345678', name: 'Ramesh Kumar Ramesh Kumar',
          mobile: '9876543210', village: 'Shankarpally', requirement_count: 2 }],
        pagination: { page: 1, limit: 10, total: 1, total_pages: 1 } } };
      }
      else if (request.url.includes('/api/ai/')) data = { success: true, data: { answer: 'Example AI answer' } };
      else throw new Error(`Unexpected endpoint: ${request.url}`);
      return { status: 200, headers: {}, data };
    },
    '@surefy/console/app/models/chatSession.model': model,
    '@surefy/console/utils': { ...utils, normalizeRegistrationPhoneNumber },
    '@surefy/console/app/models/contactTag.model': {}, '@surefy/console/app/models/contact.model': {},
    '@surefy/console/app/models/contactTagRelation.model': {}, '@surefy/console/app/models/column.model': {},
    './condition.logic': logic,
    '../i18n': require('../src/app/services/chatbot/i18n'),
    './productSearch': { executeProductMessageNode },
    'node:crypto': { randomUUID: () => `test-flow-token-${++flowTokenCount}` },
  });
  const { menuFlow } = loadModule('src/app/services/chatbot/flows/menu.flow.js', {
    '@surefy/console/app/models/chatSession.model': model,
    '@surefy/console/services/chatbot/engine/executeNode': { executeNode },
    '../uploadMenu': uploadMenu,
    '@surefy/console/utils': { downloadImage: async id => { downloads.push(id); return { firebaseUrl: 'https://example.test/upload.jpg' }; } },
    '../trigger.logic': require('../src/app/services/chatbot/trigger.logic'),
    '../i18n': require('../src/app/services/chatbot/i18n'),
    './farmerRegistration': require('../src/app/services/chatbot/flows/farmerRegistration'),
    './farmerRegistrationRequirement': require('../src/app/services/chatbot/flows/farmerRegistrationRequirement'),
  });
  const { resumeAfterFpoLeadImport } = loadModule('src/app/services/chatbot/fpoImport.flow.js', {
    '../../models/chatSession.model': model,
    './runtimeBot': { getRuntimeBot: async () => bot },
    './engine/executeNode': { executeNode },
  });
  const triggeredBot = text => require('../src/app/services/chatbot/trigger.logic').selectTriggeredBot(
    bot.nodes.find(n => n.type === 'trigger').data.attributes.keywords.map(trigger_word => ({ ...bot, trigger_word })), text);
  const { triggerFlow } = loadModule('src/app/services/chatbot/flows/trigger.flow.js', {
    '@surefy/console/app/models/chatSession.model': model,
    '@surefy/console/app/models/user.model': { findByPhone: async () => null },
    '@surefy/console/app/models/chatbot.model': {
      getPublishedBotByTrigger: async (_number, text) => triggeredBot(text),
      getPublishedBotByPhoneNumber: async (number, id) => number === session.phoneNumberId && (!id || id === bot.id) ? bot : null,
    },
    '../engine/executeNode': { executeNode },
  });
  const { flowRouter } = loadModule('src/app/services/chatbot/flow.router.js', {
    '../../models/chatSession.model': model,
    './flows/trigger.flow': { triggerFlow }, './flows/menu.flow': { menuFlow },
  });
  const { handleIncomingMessageChatBot } = loadModule('src/app/services/chatbot/chatbot.service.js', {
    '@surefy/console/app/models/chatSession.model': model,
    './runtimeBot': { getRuntimeBot: async (_number, botId, text) => botId || !text ? bot : triggeredBot(text) },
    '@surefy/console/services/message.service': { sendChatBotMessage: async () => {} },
    nodemailer: { createTransport: () => ({}) }, './flow.router': { flowRouter },
    '@surefy/console/models/contact.model': { findByPhone: async () => ({ id: 'contact' }) },
    '../../models/user.model': { findByPhone: async () => null },
    '../../models/phoneNumber.model': { findByPhoneNumberId: async () => ({ user_id: 'owner', company_id: 'company' }) },
    './trigger.logic': require('../src/app/services/chatbot/trigger.logic'),
  });
  const current = () => bot.nodes.find(n => n.id === session.current_node_id);
  const reply = (value, button, media) => menuFlow({
    bot, session, incomingId: button?.id, incomingText: String(value || '').trim().toLowerCase(),
    message: withMessageId(media || (button
      ? { from: session.variables.phone_number, type: 'interactive', interactive: { [current()?.data.key === '@whatsapp/send-list-message' ? 'list_reply' : 'button_reply']: button } }
      : { from: session.variables.phone_number, type: 'text', text: { body: value } })),
  });
  return {
    requests, session, catalogLookups, downloads, current,
    restarts: () => restarts,
    receive: message => handleIncomingMessageChatBot(session.phoneNumberId, withMessageId({ from: session.variables.phone_number, ...message }), 'Customer'),
    run: n => executeNode({ bot, session, currentNode: n }),
    start: () => {
      const trigger = bot.nodes.find(n => n.type === 'trigger');
      return executeNode({ bot, session, currentNode: bot.nodes.find(n => n.id === bot.edges.find(e => e.source === trigger.id).target) });
    },
    answer: value => reply(value),
    submitFlow: values => handleIncomingMessageChatBot(session.phoneNumberId, withMessageId({
      from: session.variables.phone_number,
      type: 'interactive',
      interactive: { nfm_reply: { name: 'flow', response_json: JSON.stringify({
        flow_token: session.variables.farmer_registration_flow_token,
        data: values,
      }) } },
    }), 'Customer'),
    skip: () => {
      const skip = current().data.attributes.skipButton;
      assert(skip, `Missing Skip button on ${current().data.attributes.variable}`);
      return handleIncomingMessageChatBot(session.phoneNumberId, withMessageId({
        from: session.variables.phone_number,
        type: 'interactive', interactive: { button_reply: skip },
      }), 'Customer');
    },
    image: () => reply('', null, { from: session.variables.phone_number, type: 'image', image: { id: 'uploaded-image' } }),
    location: () => reply('', null, { from: session.variables.phone_number, type: 'location', location: { latitude: 17.48, longitude: 78.53 } }),
    completeImport: (result = { success: true, imported_count: 3, failed_count: 0, role_counts: { farmer: 3 } }) =>
      resumeAfterFpoLeadImport({
        phoneNumberId: session.phoneNumberId, phone: session.variables.phone_number,
        document: { id: 'lead-upload', filename: 'leads.xlsx' }, result,
      }),
    click: value => {
      const action = current().data.attributes.message.interactive.action;
      const options = action.buttons?.map(b => b.reply) || action.sections.flatMap(s => s.rows);
      const option = typeof value === 'number' ? options[value] : options.find(o => o.id.endsWith(`/${value}`));
      assert(option, `Missing option ${value} on ${current().data.title}`);
      return reply(option.title, option);
    },
    staleClick: id => reply('Order / Booking', { id, title: 'Order / Booking' }),
  };
}

const importPrompt = (language, role) => language === 'kn' ? `${role} ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.` : `Please Import excel file for onboarding ${role} leads`;

const messages = response => response?.messages ? response.messages.flatMap(messages) : [response];

test('actual incoming Order / Booking and AI services button messages advance without greeting or language restart', async () => {
  for (const language of ['en', 'hi', 'te', 'kn']) {
    for (const option of ['booking', 'ai']) {
      const rt = runtime();
      await rt.start(); await rt.click(language);
      const selected = rt.current().data.attributes.message.interactive.action.buttons
        .find(b => b.reply.id.endsWith(`/${option}`)).reply;
      const response = await rt.receive({ type: 'interactive', interactive: { button_reply: selected } });
      assert.equal(rt.restarts(), 0);
      assert.equal(rt.session.active, true);
      assert(!messages(response).some(m => m?.text?.includes('Welcome back') ||
        m?.interactive?.body?.text?.includes('preferred language')));
      if (option === 'booking') {
        assert.equal(rt.current().data.attributes.variable, 'product_name');
        const catalog = await rt.receive({ type: 'text', text: { body: 'Tarpaulin' } });
        assert.equal(catalog.interactive.type, 'product_list');
      } else {
        assert.equal(rt.current().data.title, `AI services (${language})`);
        const chat = rt.current().data.attributes.message.interactive.action.buttons.find(b => b.reply.id.endsWith('/chat')).reply;
        const prompt = await rt.receive({ type: 'interactive', interactive: { button_reply: chat } });
        assert.equal(prompt.type, 'text');
        assert.equal(rt.current().data.attributes.variable, 'chat');
      }
    }
  }
});

test('previously saved service edges with only sourceHandle also follow the clicked booking connection', async () => {
  const saved = JSON.parse(JSON.stringify(flow));
  for (const edge of saved.edges) { delete edge.data.button_id; delete edge.sourceHandle; }
  const rt = runtime({ bot: saved });
  await rt.start(); await rt.click('en');
  await rt.receive({ type: 'interactive', interactive: { button_reply: { id: 'services/en/booking', title: 'Order / Booking' } } });
  assert.equal(rt.restarts(), 0);
  assert.equal(rt.current().data.attributes.variable, 'product_name');
});

test('stored flow is reproducible, uses one number, and has complete branch and button connections', () => {
  assert.deepEqual(flow, buildUnifiedFlow());
  assert.deepEqual(flow.phoneNumberIds, ['760184003848443']);
  assert.equal(flow.nodes.filter(n => n.data.key === '@whatsapp/send-business-flow').length, 8);
  assert.equal(flow.nodes.filter(n => n.data.key === '@whatsapp/ask-question' &&
    ['farmer_name', 'farmer_mobile', 'farmer_village'].includes(n.data.attributes?.variable)).length, 0);
  const trigger = flow.nodes.find(n => n.type === 'trigger');
  assert.equal(flow.nodes.filter(n => n.type === 'trigger').length, 1);
  assert.deepEqual(trigger.data.attributes.receiverIds, flow.phoneNumberIds);
  for (const keyword of ['Hii', 'hello', 'services', 'order', 'booking', 'AI', 'menu', 'register']) {
    assert(trigger.data.attributes.keywords.some(k => matchesTriggerKeyword(keyword, k)));
  }
  const ids = new Set(flow.nodes.map(n => n.id));
  assert.equal(ids.size, flow.nodes.length);
  assert.equal(new Set(flow.edges.map(e => e.id)).size, flow.edges.length);
  for (const e of flow.edges) assert(ids.has(e.source) && ids.has(e.target), `Dangling edge ${e.id}`);
  for (const n of flow.nodes) {
    const outgoing = flow.edges.filter(e => e.source === n.id);
    if (n.data.key === '@condition/condition-action') {
      for (const branch of [true, false]) {
        assert.equal(new Set(outgoing.filter(e => logic.getConditionBranch(e) === branch).map(e => e.target)).size, 1, `${n.data.title}: ${branch}`);
      }
    }
    const a = n.data.attributes;
    if (a.url) assert(['nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws', 'l07yapr0ub.execute-api.ap-south-1.amazonaws.com'].includes(new URL(a.url).host));
    const interactive = a.message?.interactive;
    if (interactive?.type === 'list') {
      assert(interactive.action.button.length <= 20, `Long list button in ${n.data.title}`);
      for (const section of interactive.action.sections) {
        assert(section.title.length <= 24, `Long list section in ${n.data.title}`);
      }
      assert(interactive.action.sections.reduce((total, section) => total + section.rows.length, 0) <= 10,
        `Too many rows in ${n.data.title}`);
    }
    const options = interactive?.action?.buttons?.map(b => ({ ...b.reply, limit: 20 })) ||
      interactive?.action?.sections?.flatMap(s => s.rows.map(r => ({ ...r, limit: 24 }))) || [];
    if (a.skipButton) options.push({ ...a.skipButton, limit: 20 });
    for (const option of options) {
      assert(option.title.length <= option.limit, `Long label ${option.title}`);
      assert.equal(outgoing.filter(e => e.data?.button_id === option.id).length, 1, `Missing or duplicate reply route ${option.id}`);
    }
  }
});

test('generated graph can be published in Superadmin and rejects oversized list headings', () => {
  const { validateGraph } = require('../src/app/services/chatflow/graph');
  assert.doesNotThrow(() => validateGraph(flow, flow.phoneNumberIds, true));
  const invalid = structuredClone(flow);
  const list = invalid.nodes.find(node => node.data.attributes?.message?.interactive?.type === 'list');
  list.data.attributes.message.interactive.action.sections[0].title = 'x'.repeat(25);
  assert.throws(() => validateGraph(invalid, invalid.phoneNumberIds, true), /list section title of up to 24 characters/);
});

test('registered users skip registration and reach every language service menu', async () => {
  for (const language of ['en', 'hi', 'te', 'kn']) {
    const rt = runtime();
    await rt.start();
    assert.equal(rt.current().data.title, 'Choose service language');
    await rt.click(language);
    assert.equal(rt.current().data.title, `Services (${language})`);
    assert.equal(rt.requests.length, 1);
    assert.equal(rt.requests[0].data.session_data, '919372597458');
    assert.equal(rt.session.phoneNumberId, '760184003848443');
  }
});

test('all nine roles register once in each language; FPO completes Excel onboarding before services', async () => {
  for (const [languageIndex, language] of [[0, 'hi'], [1, 'en'], [2, 'te'], [3, 'kn']]) {
    for (let roleIndex = 0; roleIndex < 9; roleIndex++) {
      const gstRole = roleIndex === 4;
      const onboardingRole = roleIndex === 4;
      const rt = runtime({ registered: false, dashboardRole: roleIndex === 5 ? 'vle' : undefined });
      await rt.start();
      assert.equal(rt.current().id, '3f7e0e2e-1ff7-4f43-8508-54747fbecb5d');
      await rt.click(languageIndex);
      await rt.click(roleIndex);
      if (gstRole) {
        assert.equal(rt.current().data.attributes.variable, 'gstin');
        assert.match(rt.current().data.attributes.message.text.body, /gst/i);
      }
      let response;
      let steps = 0;
      while (rt.current().data.attributes.variable !== 'excel_file' &&
        ['@whatsapp/ask-question', '@whatsapp/ask-location'].includes(rt.current().data.key)) {
        assert(++steps <= 8, 'Registration did not finish');
        const variable = rt.current().data.attributes.variable;
        if (variable === 'photo') response = await rt.image();
        else if (variable === 'location') response = await rt.location();
        else response = await rt.answer({ name: 'Test Customer', email: 'customer@example.test', gstin: '36AAICK0914G1ZQ' }[variable] || 'test');
      }
      if (onboardingRole) {
        assert.equal(rt.current().data.attributes.variable, 'excel_file');
        assert.equal(messages(response).at(-1).text, importPrompt(language, gstRole ? 'fpo' : 'vle'));
        if (language === 'kn') assert.equal(messages(response).at(-1).leadImportTemplateRole, gstRole ? 'fpo' : 'vle');
        assert(!messages(response).some(m => m?.type === 'interactive'));
        if (gstRole) assert.equal(rt.session.variables.email, undefined);
        await rt.completeImport();
      }
      assert.equal(rt.current().data.title, `Services (${language})`);
      if (roleIndex === 5) {
        assert.equal(rt.current().data.attributes.variable, 'service');
        assert(messages(response).some(message => message?.interactive?.action?.buttons?.some(
          button => button.reply.title === { en: 'VLE farmer upload', hi: 'VLE किसान अपलोड',
            te: 'VLE రైతు అప్‌లోడ్', kn: 'VLE ರೈತರ ಅಪ್‌ಲೋಡ್' }[language])));
      }
      const saves = rt.requests.filter(r => r.url.endsWith('/stored-chat-session'));
      assert.equal(saves.length, 1);
      assert.equal(saves[0].data.session_data.email, gstRole ? undefined : 'customer@example.test');
      assert.equal(saves[0].data.session_data.native_language, { hi: 'hindi', en: 'english', te: 'telugu', kn: 'kannada' }[language]);
      assert.equal(saves[0].data.session_data.role, ['farmer', 'trader', 'agricultural_transport_service', 'micro_entrepreneur',
        'fpo', 'vle', 'agricultural_machinery_service_provider', 'agricultural_input_supplier', 'livestock_farmer'][roleIndex]);
      if (roleIndex === 5) {
        assert(messages(response).some(m => m?.text?.includes('VLE')));
        assert.equal(rt.requests.filter(request => request.url.endsWith('/verify-gstin')).length, 0);
        assert.equal(saves[0].data.session_data.gstin, undefined);
      }
      const confirmation = { en: 'created successfully', hi: 'आपका खाता सफलतापूर्वक बन गया है', te: 'మీ ఖాతా విజయవంతంగా సృష్టించబడింది', kn: 'ನಿಮ್ಮ ಖಾತೆಯನ್ನು ಯಶಸ್ವಿಯಾಗಿ ರಚಿಸಲಾಗಿದೆ' }[language];
      assert(messages(response).some(m => m?.text?.includes(confirmation)));
      assert.equal(rt.session.active, true);
    }
  }
});

test('all other roles can skip email and photo in every language and register before receiving the welcome', async () => {
  for (const [languageIndex, language] of [[0, 'hi'], [1, 'en'], [2, 'te'], [3, 'kn']]) {
    for (const roleIndex of [0, 1, 2, 3, 6, 7, 8]) {
      const rt = runtime({ registered: false });
      await rt.start(); await rt.click(languageIndex); await rt.click(roleIndex);
      const emailQuestion = await rt.answer('Test Customer');
      assert.equal(rt.current().data.attributes.variable, 'email');
      assert.equal(emailQuestion.interactive.type, 'button');
      assert.equal(emailQuestion.interactive.action.buttons[0].reply.title, { en: 'Skip', hi: 'छोड़ें', te: 'దాటవేయి', kn: 'ಬಿಟ್ಟುಬಿಡಿ' }[language]);
      await rt.skip();
      assert.equal(rt.current().data.attributes.variable, 'location');
      const photoQuestion = await rt.location();
      assert.equal(rt.current().data.attributes.variable, 'photo');
      assert.equal(photoQuestion.interactive.type, 'button');
      assert(!rt.requests.some(request => request.url.endsWith('/stored-chat-session')));
      const response = await rt.skip();
      const saves = rt.requests.filter(request => request.url.endsWith('/stored-chat-session'));
      assert.equal(saves.length, 1);
      assert.equal(saves[0].data.session_data.name, 'test customer');
      assert.equal(saves[0].data.session_data.phone_number, '919372597458');
      assert.equal(saves[0].data.session_data.email, null);
      assert.equal(saves[0].data.session_data.photo, null);
      assert.equal(saves[0].data.session_data.skipped_fields.email, true);
      assert.equal(saves[0].data.session_data.skipped_fields.photo, true);
      assert.equal(rt.current().data.title, `Services (${language})`);
      assert.equal(rt.restarts(), 0);
      assert.equal(rt.downloads.length, 0);
      assert.equal(messages(response)[0].type, 'text');
      assert(messages(response)[0].text.includes('test customer'));
      assert(!messages(response)[0].text.includes('*Email:*'));
      assert(!messages(response)[0].text.includes('Please Import excel'));
    }
  }
});

test('email and photo can each be supplied or skipped independently', async () => {
  for (const [languageIndex, language] of [[0, 'hi'], [1, 'en'], [2, 'te'], [3, 'kn']]) {
    for (const skipEmail of [true, false]) {
      const rt = runtime({ registered: false });
      await rt.start(); await rt.click(languageIndex); await rt.click(0); await rt.answer('Test Customer');
      if (skipEmail) await rt.skip();
      else await rt.answer('customer@example.test');
      await rt.location();
      if (skipEmail) await rt.image();
      else await rt.skip();
      const save = rt.requests.find(request => request.url.endsWith('/stored-chat-session'));
      assert.equal(save.data.session_data.email, skipEmail ? null : 'customer@example.test');
      assert.equal(save.data.session_data.photo, skipEmail ? 'https://example.test/upload.jpg' : null);
      assert.equal(rt.downloads.length, skipEmail ? 1 : 0);
      assert.equal(rt.current().data.title, `Services (${language})`);
    }
  }
});

test('Skip clears old optional values and old Skip buttons cannot advance later questions or register again', async () => {
  const rt = runtime({ registered: false });
  await rt.start(); await rt.click(1); await rt.click(0); await rt.answer('Test Customer');
  const emailSkip = rt.current().data.attributes.skipButton;
  Object.assign(rt.session.variables, { email: 'old@example.test', photo: 'https://example.test/old.jpg' });
  rt.session.variables.details = { ...rt.session.variables.details, email: 'old@example.test', photo: 'https://example.test/old.jpg' };
  await rt.skip(); await rt.location();
  const photoNode = rt.current().id;
  const ignored = await rt.receive({ type: 'interactive', interactive: { button_reply: emailSkip } });
  assert.equal(ignored, null);
  assert.equal(rt.current().id, photoNode);
  const photoSkip = rt.current().data.attributes.skipButton;
  await rt.skip();
  const save = rt.requests.find(request => request.url.endsWith('/stored-chat-session'));
  assert.equal(save.data.session_data.email, null);
  assert.equal(save.data.session_data.photo, null);
  assert.equal(rt.session.variables.details.email, null);
  assert.equal(rt.session.variables.details.photo, null);
  const repeated = await rt.receive({ type: 'interactive', interactive: { button_reply: photoSkip } });
  assert.equal(repeated, null);
  assert.equal(rt.current().data.title, 'Services (en)');
  assert.equal(rt.requests.filter(request => request.url.endsWith('/stored-chat-session')).length, 1);
});

test('skipping the photo never sends a welcome when registration fails', async () => {
  const rt = runtime({ registered: false, override: request => request.url.endsWith('/stored-chat-session')
    ? { status: 200, data: { success: false, message: 'Registration unavailable' } } : undefined });
  await rt.start(); await rt.click(1); await rt.click(0); await rt.answer('Test Customer');
  await rt.skip(); await rt.location();
  const response = await rt.skip();
  assert.match(response.text, /Registration could not be completed/);
  assert.equal(rt.session.active, false);
  assert(!messages(response).some(message => message?.text?.includes('created successfully')));
});

test('VLE account registration leads to its translated farmer-services button', async () => {
  for (const [languageIndex, language] of [[0, 'hi'], [1, 'en'], [2, 'te'], [3, 'kn']]) {
    for (const skipEmail of [true, false]) {
      for (const skipPhoto of [true, false]) {
        const rt = runtime({ registered: false, dashboardRole: 'vle' });
        await rt.start(); await rt.click(languageIndex);
        const vle = rt.current().data.attributes.message.interactive.action.sections.flatMap(section => section.rows)
          .find(row => row.title === 'VLE');
        await rt.receive({ type: 'interactive', interactive: { list_reply: vle } });
        assert.equal(rt.current().data.attributes.variable, 'name');
        const email = await rt.answer('VLE Member');
        assert.equal(rt.current().data.attributes.variable, 'email');
        assert.equal(email.interactive.action.buttons[0].reply.title, { en: 'Skip', hi: 'छोड़ें', te: 'దాటవేయి', kn: 'ಬಿಟ್ಟುಬಿಡಿ' }[language]);
        if (skipEmail) await rt.skip();
        else await rt.answer('vle@example.test');
        assert.equal(rt.current().data.attributes.variable, 'location');
        await rt.location();
        assert.equal(rt.current().data.attributes.variable, 'photo');
        assert(rt.current().data.attributes.skipButton);
        assert.equal(rt.requests.filter(request => request.url.endsWith('/stored-chat-session')).length, 0);
        const result = skipPhoto ? await rt.skip() : await rt.image();
        const saves = rt.requests.filter(request => request.url.endsWith('/stored-chat-session'));
        assert.equal(saves.length, 1);
        assert.equal(saves[0].data.session_data.role, 'vle');
        assert.equal(saves[0].data.session_data.name, 'vle member');
        assert.equal(saves[0].data.session_data.location.latitude, 17.48);
        assert.equal(saves[0].data.session_data.location.longitude, 78.53);
        assert.equal(saves[0].data.session_data.phone_number, '919372597458');
        assert.equal(saves[0].data.session_data.email, skipEmail ? null : 'vle@example.test');
        assert.equal(saves[0].data.session_data.photo, skipPhoto ? null : 'https://example.test/upload.jpg');
        assert.equal(saves[0].data.session_data.gstin, undefined);
        assert.equal(rt.requests.filter(request => request.url.endsWith('/verify-gstin')).length, 0);
        assert.equal(rt.current().data.title, `Services (${language})`);
        assert(messages(result).some(message => message?.interactive?.action?.buttons?.some(
          button => button.reply.title === { en: 'VLE farmer upload', hi: 'VLE किसान अपलोड',
            te: 'VLE రైతు అప్‌లోడ్', kn: 'VLE ರೈತರ ಅಪ್‌ಲೋಡ್' }[language])));
        assert(messages(result)[0].text.includes('VLE'));
        assert(messages(result)[0].text.includes(', VLE!*'));
        assert(messages(result)[0].text.includes('vle member'));
        assert.equal(rt.downloads.length, skipPhoto ? 0 : 1);
        assert.equal(rt.current().data.title, `Services (${language})`);
      }
    }
  }
});

test('VLE photo Skip shows a registration error without a welcome or sample prompt when saving fails', async () => {
  const rt = runtime({ registered: false, override: request => request.url.endsWith('/stored-chat-session')
    ? { status: 200, data: { success: false, message: 'Registration unavailable' } } : undefined });
  await rt.start(); await rt.click(1); await rt.click(5); await rt.answer('VLE Member');
  await rt.skip(); await rt.location();
  const result = await rt.skip();
  assert.match(result.text, /Registration could not be completed/);
  assert.equal(rt.session.active, false);
  assert(!messages(result).some(message => message?.text?.includes('Please Import excel')));
  assert(!messages(result).some(message => message?.text?.includes('created successfully')));
});

test('FPO retries invalid GST in every language and registers once with corrected GST', async () => {
  for (const [languageIndex, language] of [[0, 'hi'], [1, 'en'], [2, 'te'], [3, 'kn']]) {
    for (const roleIndex of [4]) {
      let gstChecks = 0;
      const rt = runtime({ registered: false, override: r => {
        if (r.url.endsWith('/verify-gstin') && ++gstChecks === 1) {
          return { status: 422, data: { success: false, message: 'GSTIN is invalid', data: { valid: false } } };
        }
      } });
      await rt.start(); await rt.click(languageIndex); await rt.click(roleIndex);
      const invalid = await rt.answer('INVALID');
      assert.match(invalid.text, language === 'kn' ? /GST ಸಂಖ್ಯೆಯನ್ನು/ : /GSTIN is invalid/);
      assert.equal(rt.current().data.attributes.variable, 'gstin');
      assert(!rt.requests.some(r => r.url.endsWith('/stored-chat-session')));
      await rt.answer('36AAICK0914G1ZQ');
      assert.equal(rt.current().data.attributes.variable, 'excel_file');
      await rt.completeImport();
      assert.equal(rt.current().data.title, `Services (${language})`);
      const saves = rt.requests.filter(r => r.url.endsWith('/stored-chat-session'));
      assert.equal(saves.length, 1);
      assert.equal(saves[0].data.session_data.role, 'fpo');
      assert.equal(saves[0].data.session_data.gstin, '36AAICK0914G1ZQ');
    }
  }
});

test('failed registration in the combined flow never sends a welcome or opens services', async () => {
  const rt = runtime({ registered: false, override: r => r.url.endsWith('/stored-chat-session')
    ? { status: 200, data: { success: false, message: 'Registration unavailable' } } : undefined });
  await rt.start(); await rt.click(1); await rt.click(4);
  const result = await rt.answer('36AAICK0914G1ZQ');
  assert.match(result.text, /Registration could not be completed/);
  assert.equal(rt.session.active, false);
  assert(!messages(result).some(m => m?.text?.includes('created successfully') || m?.type === 'interactive'));
});

test('FPO GST email reaches the Render request and localized welcome in every language', async () => {
  for (const languageIndex of [0, 1, 2, 3]) {
    for (const topLevelEmail of [false, true]) {
      const rt = runtime({ registered: false, override: request => request.url.endsWith('/verify-gstin') ? {
        status: 201, data: { success: true, data: {
          valid: true, gstin: '36AAICK0914G1ZQ',
          ...(topLevelEmail ? { email: 'gst-contact@example.test' } : {}),
          company_details: { legal_name: 'Example FPO', ...(topLevelEmail ? {} : { email: 'gst-contact@example.test' }) },
        } },
      } : undefined });
      await rt.start(); await rt.click(languageIndex); await rt.click(4);
      assert.equal(rt.current().data.attributes.variable, 'gstin');
      const response = await rt.answer('36AAICK0914G1ZQ');
      const saved = rt.requests.find(request => request.url.endsWith('/stored-chat-session'));
      assert.equal(saved.url, 'https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws/v1/auth/stored-chat-session');
      assert.equal(saved.data.session_data.email, 'gst-contact@example.test');
      assert(messages(response).some(message => message?.text?.includes('gst-contact@example.test')));
      assert.equal(rt.current().data.attributes.variable, 'excel_file');
    }
  }
});

test('lookup failures never start registration or services', async () => {
  for (const response of [
    { status: 200, data: { success: false, message: 'Database unavailable' } },
    { status: 200, data: { success: true, data: {} } },
    { status: 200, data: { success: true, data: { id: 'deleted', deleted_at: '2026-01-01' } } },
    { status: 503, data: { success: false } },
  ]) {
    const rt = runtime({ override: () => response });
    const result = await rt.start();
    assert.equal(result.type, 'text');
    assert.equal(rt.requests.length, 1);
    assert.notEqual(rt.current()?.data.title, 'Choose service language');
  }
});

test('a stale booking button rechecks the database before allowing service access', async () => {
  const rt = runtime({ registered: false });
  await rt.start();
  await rt.staleClick('services/en/booking');
  assert.equal(rt.current().id, '3f7e0e2e-1ff7-4f43-8508-54747fbecb5d');
  assert.equal(rt.requests.length, 2);
  assert(rt.requests.every(r => r.url.endsWith('/check-user')));
});

test('booking searches the existing catalog and waits for the native WhatsApp cart in each language', async () => {
  for (const language of ['en', 'hi', 'te', 'kn']) {
    const rt = runtime();
    await rt.start(); await rt.click(language); await rt.click('booking');
    assert.equal(rt.current().data.attributes.variable, 'product_name');
    const response = await rt.answer('Tarpaulin');
    const search = rt.requests.at(-1);
    assert.equal(search.url, 'https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws/v1/auth/check-category');
    assert.equal(search.data.session_data.category, 'tarpaulin');
    assert.equal(response.interactive.type, 'product_list');
    assert.equal(response.interactive.action.catalog_id, '795853123055079');
    assert.equal(response.interactive.action.sections[0].product_items[0].product_retailer_id, 'retailer-1');
    assert.equal(rt.session.active, true);
    assert(!rt.requests.some(r => r.url.endsWith('/stored-chat-session')));
  }
});

test('GSM booking offers matching names and related tarps in all languages without unrelated products', async () => {
  for (const language of ['en', 'hi', 'te', 'kn']) {
    const rt = runtime();
    await rt.start(); await rt.click(language); await rt.click('booking');
    const response = await rt.answer('GSM');
    const sections = response.interactive.action.sections;
    assert.deepEqual(Array.from(sections, section => section.title), language === 'kn' ? ['ಹೊಂದುವ ಉತ್ಪನ್ನಗಳು', 'ಸಂಬಂಧಿತ ಸಲಹೆಗಳು'] : ['Matching products', 'Related recommendations']);
    const ids = Array.from(sections.flatMap(section => section.product_items), item => item.product_retailer_id);
    assert.deepEqual(ids, ['retailer-1', 'related-tarp']);
    assert(ids.length < 30);
    assert.equal(rt.current().data.attributes.variable, 'product_name');
  }
});

test('booking treats common tarpaulin misspellings as related product searches', async () => {
  for (const query of ['tarpauline', 'truplines']) {
    const rt = runtime();
    await rt.start(); await rt.click('en'); await rt.click('booking');
    const response = await rt.answer(query);
    assert.equal(response.interactive.type, 'product_list');
    assert.match(response.interactive.body.text, /related products may be what you're looking for/i);
    const retailerIds = response.interactive.action.sections.flatMap(section => section.product_items)
      .map(item => item.product_retailer_id);
    assert(retailerIds.includes('retailer-1'));
    assert.equal(rt.current().data.attributes.variable, 'product_name');
  }
});

test('an arbitrary first message opens the real flow and subsequent product answers do not restart it', async () => {
  for (const text of ['Good morning', 'నమస్కారం', 'नमस्ते', 'ನಮಸ್ಕಾರ']) {
    const rt = runtime();
    rt.session.active = false;
    const response = await rt.receive({ type: 'text', text: { body: text } });
    assert.equal(messages(response).filter(message => message?.interactive?.type === 'list').length, 1);
    assert.equal(rt.restarts(), 1);
    await rt.click('en');
    await rt.click('booking');
    const products = await rt.receive({ type: 'text', text: { body: 'GSM' } });
    assert.equal(products.interactive.type, 'product_list');
    assert.equal(rt.restarts(), 1);
    assert.equal(rt.current().data.attributes.variable, 'product_name');
  }
});

test('no product matches wait for another name; catalog outages return to services', async () => {
  for (const outage of [false, true]) {
    const rt = runtime({ override: r => r.url.endsWith('/check-category') ? {
      status: outage ? 404 : 200,
      data: { success: false, message: outage
        ? 'Route not found'
        : 'No products found for "Unknown product". Try a different product name or browse categories.' },
    } : undefined });
    await rt.start(); await rt.click('en'); await rt.click('booking');
    const response = await rt.answer('Unknown product');
    assert.equal(rt.current().data.title, outage ? 'Services (en)' : 'Try another product (en)');
    assert(!messages(response).some(m => m?.interactive?.type === 'product_list'));
  }
});

test('AI chat and image requests send the answer or uploaded image without re-registering customers', async () => {
  for (const language of ['en', 'hi', 'te', 'kn']) {
    for (const kind of ['chat', 'image']) {
      const rt = runtime();
      await rt.start(); await rt.click(language); await rt.click('ai'); await rt.click(kind);
      const result = kind === 'chat' ? await rt.answer('Please help with my crop') : await rt.image();
      const request = rt.requests.at(-1);
      assert.equal(request.url, `https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws/api/ai/${kind === 'chat' ? 'chat' : 'image-detection'}`);
      if (language === 'kn') assert.equal(request.data.data.native_language, 'kannada');
      assert.equal(request.data.data[kind === 'chat' ? 'chat' : 'image_url'], kind === 'chat' ? 'please help with my crop' : 'https://example.test/upload.jpg');
      assert(messages(result).some(m => m?.text === 'Example AI answer'));
      assert.equal(rt.current().data.title, `Services (${language})`);
      assert(!rt.requests.some(r => r.url.endsWith('/stored-chat-session')));
      assert.equal(rt.session.active, true);
    }
  }
});

test('missing AI routes show unavailable and return to the menu without claiming success', async () => {
  const rt = runtime({ override: r => r.url.includes('/api/ai/')
    ? { status: 404, data: { success: false, error: { message: 'Route not found' } } } : undefined });
  await rt.start(); await rt.click('en'); await rt.click('ai'); await rt.click('chat');
  const result = await rt.answer('Help');
  assert(messages(result).some(m => m?.text?.includes('currently unavailable')));
  assert(!messages(result).some(m => m?.text?.includes('resolved your issue')));
  assert.equal(rt.current().data.title, 'Services (en)');
});

test('each dashboard role gets its translated upload option and VLE farmer menu in every language', async () => {
  const labels = {
    vle: { en: 'VLE farmer upload', hi: 'VLE किसान अपलोड', te: 'VLE రైతు అప్‌లోడ్', kn: 'VLE ರೈತರ ಅಪ್‌ಲೋಡ್' },
    fpo: { en: 'FPO upload', hi: 'FPO अपलोड', te: 'FPO అప్‌లోడ్', kn: 'FPO ಅಪ್‌ಲೋಡ್' },
  };
  for (const role of ['vle', 'fpo']) {
    for (const language of ['en', 'hi', 'te', 'kn']) {
      const stale = role === 'vle' ? 'fpo' : 'vle';
      const rt = runtime({ dashboardRole: role, override: request => request.url.endsWith('/check-user') ? {
        status: 200, data: { success: true, data: { id: 'old-login', role: stale, deleted_at: null } },
      } : null });
      await rt.start();
      rt.session.variables.role = stale;
      const menu = await rt.click(language);
      const buttons = menu.interactive.action.buttons;
      const imports = buttons.filter(b => b.reply.id.endsWith('/import'));
      assert.equal(imports.length, 1);
      const button = imports[0].reply;
      assert.equal(button.id, 'services/' + language + '/import');
      assert.equal(button.title, labels[role][language]);
      assert(button.title.length <= 20);
      assert(!JSON.stringify(menu).includes(stale.toUpperCase()));
      const response = await rt.receive({ type: 'interactive', interactive: { button_reply: button } });
      if (role === 'vle') {
        assert.equal(rt.current().data.attributes.variable, 'vle_action');
        assert.deepEqual(response.interactive.action.sections.flatMap(section => section.rows.map(row => row.title)), {
          en: ['Register Farmer', 'Register + requirement', 'Add Farmer Req.', 'View VLE Farmers'],
          hi: ['किसान पंजीकरण', 'पंजीकरण + आवश्यकता', 'आवश्यकता जोड़ें', 'मेरे किसान देखें'],
          te: ['రైతు నమోదు', 'నమోదు + అవసరం', 'రైతు అవసరం', 'నా రైతులను చూడండి'],
          kn: ['ರೈತರ ನೋಂದಣಿ', 'ನೋಂದಣಿ + ಅವಶ್ಯಕತೆ', 'ಅವಶ್ಯಕತೆ ಸೇರಿಸಿ', 'ನನ್ನ ರೈತರನ್ನು ನೋಡಿ'],
        }[language]);
      } else {
        assert.equal(response.text, importPrompt(language, language === 'kn' ? 'FPO' : 'fpo'));
      }
      assert(rt.requests.every(request => request.url.endsWith('/check-user')));
    }
  }
});

test('VLE farmer menu registers farmers, saves requirements idempotently and lists farmers', async () => {
  const rt = runtime({ dashboardRole: 'vle' });
  await rt.start();
  await rt.click('en');
  const actionMenu = await rt.click('import');
  assert.equal(rt.current().data.attributes.variable, 'vle_action');
  assert.deepEqual(actionMenu.interactive.action.sections.flatMap(section => section.rows.map(row => row.title)),
    ['Register Farmer', 'Register + requirement', 'Add Farmer Req.', 'View VLE Farmers']);
  const registrationPrompt = await rt.click('register');
  assert.equal(rt.current().data.key, '@whatsapp/send-business-flow');
  assert.equal(registrationPrompt.interactive.type, 'flow');
  assert.equal(registrationPrompt.interactive.action.parameters.flow_id, 'test-farmer-registration-flow');
  assert.equal(registrationPrompt.interactive.action.parameters.flow_action_payload.screen, 'FARMER_REGISTRATION');
  const registrationResult = await rt.submitFlow({
    farmer_name: 'Ramesh Kumar',
    mobile: '9876543210',
    village: 'Shankarpally',
    primary_language: 'te',
  });
  assert(messages(registrationResult).some(message => message?.text?.includes('FR12345678')));
  assert.match(rt.current().data.attributes.message.interactive.body.text, /Namaste!/);
  assert.match(rt.current().data.attributes.message.interactive.body.text, /How can I assist you today\?/);
  assert.deepEqual(rt.current().data.attributes.message.interactive.action.sections.flatMap(section => section.rows.map(row => row.title)),
    ['Register Farmer', 'Register + requirement', 'Add Farmer Req.', 'View VLE Farmers']);

  const registration = rt.requests.find(request => request.url.endsWith('/api/vle/farmers') && request.method === 'POST');
  assert.deepEqual(JSON.parse(JSON.stringify(registration.data)), {
    name: 'Ramesh Kumar', mobile: '9876543210', village: 'Shankarpally', primary_language: 'te',
  });
  assert.equal(registration.headers['X-Internal-Api-Key'], 'test-internal-key');
  assert.equal(registration.headers['X-WhatsApp-Sender'], '919372597458');
  assert.match(registration.headers['Idempotency-Key'], /^wamid\.test\.\d+:register$/);

  await rt.click('requirement');
  await rt.answer('FR12345678');
  await rt.click('seeds');
  await rt.answer('Paddy Seeds');
  await rt.answer('50');
  await rt.answer('kg');
  await rt.answer('Required for upcoming cultivation');
  const requirement = rt.requests.find(request => request.url.endsWith('/FR12345678/requirements'));
  assert.equal(requirement.method, 'POST');
  assert.deepEqual(JSON.parse(JSON.stringify(requirement.data)), {
    requirements: [{
      category: 'seeds', product_name: 'Paddy Seeds', quantity: 50, unit: 'kg',
      description: 'Required for upcoming cultivation',
    }],
  });
  assert.match(requirement.headers['Idempotency-Key'], /^wamid\.test\.\d+:requirements$/);

  const farmerList = await rt.click('farmers');
  const farmerListRequest = rt.requests.find(request => request.url.endsWith('/api/vle/farmers') && request.method === 'GET');
  assert.equal(farmerListRequest.headers['X-WhatsApp-Sender'], '919372597458');
  assert.deepEqual(JSON.parse(JSON.stringify(farmerListRequest.params)), { page: '1', limit: '10' });
  assert(messages(farmerList).some(message => message?.text?.includes('Ramesh Kumar — 9876543210 — Shankarpally — Requirements: 2')));
  assert(messages(farmerList).some(message => message?.text?.includes('Page 1')));
  assert(messages(farmerList).some(message => message?.interactive?.action?.buttons?.some(
    button => button.reply.title === 'Next page')));
});

test('VLE can continue through every farmer page from WhatsApp', async () => {
  const rt = runtime({
    dashboardRole: 'vle',
    override: request => request.url.includes('/api/vle/farmers') && request.method === 'GET'
      ? request.url.includes('page=2')
        ? { status: 200, data: { success: true, data: {
          farmers: [{ farmer_id: 'FR00000011', name: 'Farmer Eleven', mobile: '9000000011', village: 'Village 11' }],
          pagination: { page: 2, limit: 10, total: 11, total_pages: 2 },
        } } }
        : { status: 200, data: { success: true, data: {
          farmers: [{ farmer_id: 'FR00000001', name: 'Farmer One', mobile: '9000000001', village: 'Village 1' }],
          pagination: { page: 1, limit: 10, total: 11, total_pages: 2 },
        } } }
      : undefined,
  });
  await rt.start();
  await rt.click('en');
  await rt.click('import');
  const pageOne = await rt.click('farmers');
  assert(messages(pageOne).some(message => message?.text?.includes('Farmer One')));
  assert(messages(pageOne).some(message => message?.text?.includes('Page 1 of 2')));

  const pageTwo = await rt.click('next');
  assert(messages(pageTwo).some(message => message?.text?.includes('Farmer Eleven')));
  assert(messages(pageTwo).some(message => message?.text?.includes('Page 2 of 2')));
  assert(rt.requests.some(request => request.url.includes('/api/vle/farmers?page=2&limit=10')));

  const noMorePages = await rt.click('next');
  assert(messages(noMorePages).some(message => message?.text?.includes('There are no more farmer pages.')));
});

test('already-registered farmers return their existing ID instead of a registration error', async () => {
  const rt = runtime({
    dashboardRole: 'vle',
    override: request => request.url.endsWith('/api/vle/farmers') && request.method === 'POST'
      ? { status: 200, data: { success: false, data: {
        farmer_id: 'FR12345678', registration_status: 'already_registered',
      } } }
      : undefined,
  });
  await rt.start();
  await rt.click('en');
  await rt.click('import');
  await rt.click('register');
  const result = await rt.submitFlow({
    farmer_name: 'Ramesh Kumar', mobile: '8446151504', village: 'Shankarpally', primary_language: 'hi',
  });
  assert(messages(result).some(message =>
    message?.text?.includes('This farmer is already registered. Farmer ID: FR12345678')));
  assert(!messages(result).some(message => message?.text?.includes('We could not register this farmer')));
});

test('farmer registration failures include the API status and error message', async () => {
  const rt = runtime({
    dashboardRole: 'vle',
    override: request => request.url.endsWith('/api/vle/farmers') && request.method === 'POST'
      ? { status: 400, data: { success: false, message: 'Mobile number is already assigned to another VLE' } }
      : undefined,
  });
  await rt.start();
  await rt.click('en');
  await rt.click('import');
  await rt.click('register');
  const result = await rt.submitFlow({
    farmer_name: 'Ramesh Kumar', mobile: '8446151504', village: 'Shankarpally', primary_language: 'en',
  });
  assert(messages(result).some(message =>
    message?.text?.includes('HTTP 400') &&
    message.text.includes('Mobile number is already assigned to another VLE')));
});

test('invalid Flow submissions reopen the form without calling farmer registration', async () => {
  const rt = runtime({ dashboardRole: 'vle' });
  await rt.start();
  await rt.click('en');
  await rt.click('import');
  await rt.click('register');
  const result = await rt.submitFlow({
    farmer_name: 'Ramesh Kumar', mobile: '123', village: 'Shankarpally', primary_language: 'te',
  });
  assert.equal(rt.requests.filter(request =>
    request.url.endsWith('/api/vle/farmers') && request.method === 'POST').length, 0);
  assert(messages(result).some(message => message?.text?.includes('valid 10-digit Indian mobile number')));
  assert(messages(result).some(message => message?.interactive?.type === 'flow'));
  assert.equal(rt.current().data.key, '@whatsapp/send-business-flow');
});

test('farmer registration Flow asset contains all required fields and a single submit action', () => {
  const asset = require('../meta-flows/farmer-registration.flow.json');
  assert.equal(asset.screens.length, 1);
  const form = asset.screens[0].layout.children.find(child => child.type === 'Form');
  const fields = form.children.filter(child => child.type !== 'Footer');
  assert.deepEqual(fields.map(field => field.label),
    ['Farmer Name', 'Mobile Number', 'Village', 'Preferred Language']);
  assert.equal(fields[1]['input-type'], 'number');
  assert.equal(fields[1].pattern, '^[6-9][0-9]{9}$');
  assert.deepEqual(fields[3]['data-source'].map(option => [option.id, option.title]),
    [['te', 'Telugu'], ['hi', 'Hindi'], ['en', 'English'], ['kn', 'Kannada']]);
  const footer = form.children.filter(child => child.type === 'Footer');
  assert.equal(footer.length, 1);
  assert.equal(footer[0].label, 'Submit');
  assert.deepEqual(footer[0]['on-click-action'].payload, {
    farmer_name: '${form.farmer_name}',
    mobile: '${form.mobile}',
    village: '${form.village}',
    primary_language: '${form.preferred_language}',
  });
});

test('farmer Flow submissions require the active per-session token', () => {
  const message = { interactive: { nfm_reply: { name: 'flow', response_json: JSON.stringify({
    flow_token: 'old-token',
    data: {
      farmer_name: 'Ramesh Kumar',
      mobile: '9876543210',
      village: 'Shankarpally',
      primary_language: 'te',
    },
  }) } } };
  assert.match(farmerRegistration.parseFarmerRegistrationSubmission(message, undefined).error, /expired/);
  assert.match(farmerRegistration.parseFarmerRegistrationSubmission(message, 'current-token').error, /expired/);
});

test('farmer requirements can be saved with only their mandatory category', async () => {
  const rt = runtime({ dashboardRole: 'vle' });
  await rt.start();
  await rt.click('en');
  await rt.click('import');
  await rt.click('requirement');
  await rt.answer('FR12345678');
  await rt.click('seeds');
  await rt.skip();
  await rt.skip();
  await rt.skip();
  await rt.skip();

  const requirement = rt.requests.find(request => request.url.endsWith('/FR12345678/requirements'));
  assert.deepEqual(JSON.parse(JSON.stringify(requirement.data)), {
    requirements: [{ category: 'seeds' }],
  });
  assert.equal(requirement.headers['X-WhatsApp-Sender'], '919372597458');
  assert.match(requirement.headers['Idempotency-Key'], /^wamid\.test\.\d+:requirements$/);
});

test('a failed farmer-list request is not presented as an empty farmer list', async () => {
  const rt = runtime({
    dashboardRole: 'vle',
    override: request => request.url.endsWith('/api/vle/farmers') && request.method === 'GET'
      ? { status: 404, data: { success: false } }
      : undefined,
  });
  await rt.start();
  await rt.click('en');
  await rt.click('import');
  const response = await rt.click('farmers');
  assert(messages(response).some(message => message?.text?.includes('could not load your farmers')));
  assert(!messages(response).some(message => message?.text?.includes('No farmers were found')));
});

test('previously published upload IDs still route to the current dashboard role', async () => {
  let role = 'fpo';
  const bot = structuredClone(flow);
  const oldButton = bot.nodes.find(n => n.data.title === 'Services (en)').data.attributes.message.interactive.action.buttons[2].reply;
  oldButton.title = 'FPO lead import';
  const rt = runtime({ bot, dashboardRole: () => role });
  await rt.start();
  const menu = await rt.click('en');
  assert.equal(menu.interactive.action.buttons[2].reply.title, 'FPO upload');
  assert.equal(oldButton.title, 'FPO lead import');
  role = 'vle';
  const prompt = await rt.receive({ type: 'interactive', interactive: {
    button_reply: { id: oldButton.id, title: 'FPO / VLE upload' },
  } });
  assert.equal(rt.current().data.attributes.variable, 'vle_action');
  assert.deepEqual(prompt.interactive.action.sections.flatMap(section => section.rows.map(row => row.title)),
    ['Register Farmer', 'Register + requirement', 'Add Farmer Req.', 'View VLE Farmers']);
});

test('no upload access or a failed dashboard lookup leaves booking and AI available', async () => {
  for (const dashboardRole of [null, () => { throw new Error('unavailable'); }]) {
    const rt = runtime({ dashboardRole });
    await rt.start();
    const menu = await rt.click('en');
    assert.deepEqual(Array.from(menu.interactive.action.buttons, b => b.reply.id),
      ['services/en/booking', 'services/en/ai']);
    const stale = await rt.staleClick('services/en/import');
    assert.match(stale.text, /dashboard account|verify your upload access/);
    assert.doesNotMatch(stale.text, /FPO|VLE|onboarding/i);
  }
});

test('the existing FPO import option waits for Excel and continues to the same services menu', async () => {
  const rt = runtime({ dashboardRole: 'fpo' });
  await rt.start(); await rt.click('en');
  const result = await rt.click('import');
  assert.equal(result.text, 'Please Import excel file for onboarding fpo leads');
  assert.equal(rt.current().data.attributes.variable, 'excel_file');
  assert(rt.requests.every(r => r.url.endsWith('/check-user')));
  await rt.completeImport();
  assert.equal(rt.current().data.title, 'Services (en)');
  assert.equal(rt.session.variables.excel_file.filename, 'leads.xlsx');
  assert.equal(rt.session.variables.fpo_import_result.imported_count, 3);
});

test('ordinary text and failed or partial imports leave the upload question waiting', async () => {
  const rt = runtime({ dashboardRole: 'fpo' });
  await rt.start(); await rt.click('en'); await rt.click('import');
  const waitingId = rt.current().id;
  const reminder = await rt.answer('done');
  assert.match(reminder.text, /upload the completed Excel/);
  assert.equal(rt.current().id, waitingId);
  for (const result of [
    { success: false, imported_count: 0, failed_count: 3 },
    { success: false, imported_count: 2, failed_count: 1 },
    { success: true, imported_count: 0, failed_count: 0 },
  ]) {
    assert.equal(await rt.completeImport(result), null);
    assert.equal(rt.current().id, waitingId);
  }
  assert.equal(rt.session.variables.excel_file, undefined);
});

test('an import completed outside an upload question does not interrupt booking', async () => {
  const rt = runtime();
  await rt.start(); await rt.click('en'); await rt.click('booking');
  const waitingId = rt.current().id;
  assert.equal(await rt.completeImport(), null);
  assert.equal(rt.current().id, waitingId);
});

test('button routing still works after node IDs are remapped and edge handles are stored only in JSON', async () => {
  const saved = JSON.parse(JSON.stringify(flow));
  for (const n of saved.nodes) n.id = `saved-${n.id}`;
  for (const e of saved.edges) {
    e.source = `saved-${e.source}`; e.target = `saved-${e.target}`;
    delete e.sourceHandle; delete e.targetHandle;
  }
  const rt = runtime({ bot: saved });
  await rt.start(); await rt.click('en'); await rt.click('booking');
  assert.equal(rt.current().data.attributes.variable, 'product_name');
  assert.equal(rt.requests.length, 2);
});

test('Skip buttons still register successfully after saved node IDs are remapped', async () => {
  const saved = JSON.parse(JSON.stringify(flow));
  for (const node of saved.nodes) node.id = `saved-${node.id}`;
  for (const edge of saved.edges) {
    edge.source = `saved-${edge.source}`; edge.target = `saved-${edge.target}`;
    delete edge.sourceHandle; delete edge.targetHandle;
  }
  const rt = runtime({ registered: false, bot: saved });
  await rt.start(); await rt.click(1); await rt.click(0); await rt.answer('Test Customer');
  await rt.skip(); await rt.location(); await rt.skip();
  const save = rt.requests.find(request => request.url.endsWith('/stored-chat-session'));
  assert.equal(save.data.session_data.email, null);
  assert.equal(save.data.session_data.photo, null);
  assert.equal(rt.current().data.title, 'Services (en)');
  assert.equal(rt.restarts(), 0);
});

test('Kannada extension preserves every saved node, edge and trigger outside the two language menus', () => {
  const saved = require('../krishivan-vle.flow.json');
  const { addKannadaToSavedFlow } = require('../scripts/add-kannada-to-saved-flow');
  const updated = addKannadaToSavedFlow(saved);
  assert.deepEqual(addKannadaToSavedFlow(updated), updated);
  const generatedKannadaNodes = buildUnifiedFlow().nodes.filter(node => node.data.locale === 'kn');
  assert.equal(updated.nodes.length, saved.nodes.length + generatedKannadaNodes.length);
  for (const node of saved.nodes) {
    const next = updated.nodes.find(candidate => candidate.id === node.id);
    if (node.data.attributes?.variable !== 'native_language') assert.deepEqual(next, node);
    else {
      assert.equal(next.data.key, '@whatsapp/send-list-message');
      const previousOptions = node.data.attributes.message.interactive.action.buttons.map(button => button.reply);
      const rows = next.data.attributes.message.interactive.action.sections[0].rows;
      assert.deepEqual(rows.slice(0, 3).map(({id, title}) => ({id, title})), previousOptions);
      assert.equal(rows[3].title, 'ಕನ್ನಡ');
    }
  }
  for (const edge of saved.edges) assert.deepEqual(updated.edges.find(candidate => candidate.id === edge.id), edge);
  assert.deepEqual(updated.phoneNumberIds, saved.phoneNumberIds);
});

test('Kannada saved-flow extension uses the exported API and leaves the source export unchanged', () => {
  const saved = structuredClone(require('../krishivan-vle.flow.json'));
  for (const node of saved.nodes) if (node.data.attributes?.url) {
    node.data.attributes.url = node.data.attributes.url.replace('https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws', 'https://api.example.test');
  }
  const before = structuredClone(saved);
  const { addKannadaToSavedFlow } = require('../scripts/add-kannada-to-saved-flow');
  const updated = addKannadaToSavedFlow(saved);
  const urls = updated.nodes.filter(node => node.data.locale === 'kn').map(node => node.data.attributes.url).filter(Boolean);
  assert(urls.some(url => url === 'https://api.example.test/v1/auth/stored-chat-session'));
  assert(!urls.some(url => url.includes('onrender.com')));
  assert.deepEqual(saved, before);
});

test('Kannada works in the saved bot for returning users and newly registered FPO and VLE users', async () => {
  const { addKannadaToSavedFlow } = require('../scripts/add-kannada-to-saved-flow');
  const bot = addKannadaToSavedFlow(require('../krishivan-vle.flow.json'));
  const existing = runtime({ bot });
  await existing.start(); await existing.click('kn'); await existing.click('booking');
  assert.equal((await existing.answer('GSM')).interactive.action.sections[0].title, 'ಹೊಂದುವ ಉತ್ಪನ್ನಗಳು');
  for (const role of [4, 5]) {
    const rt = runtime({ bot, registered: false });
    await rt.start(); await rt.click(3); await rt.click(role);
    if (role === 4) await rt.answer('36AAICK0914G1ZQ');
    else { await rt.answer('ಗ್ರಾಮ ಸೇವಾ ಕೇಂದ್ರ'); await rt.skip(); await rt.location(); await rt.skip(); }
    assert.equal(rt.requests.find(request => request.url.endsWith('/stored-chat-session')).data.session_data.native_language, 'kannada');
    if (role === 4) {
      assert.equal(rt.current().data.attributes.variable, 'excel_file');
      const reminder = await rt.answer('done');
      assert.match(reminder.text, /ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ/);
      await rt.completeImport();
    } else {
      assert.equal(rt.current().data.title, 'Services (kn)');
    }
  }
});

test('Kannada failures stay localized through registration, catalog and AI errors', async () => {
  const rt = runtime({ override: request => request.url.includes('/api/ai/') ? { status: 503, data: {} } : undefined });
  await rt.start(); await rt.click('kn'); await rt.click('ai'); await rt.click('chat');
  assert.match((await rt.answer('ಬೆಳೆಗೆ ಸಲಹೆ ಬೇಕು')).text, /ಸೇವೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ/);
  for (const endpoint of ['/stored-chat-session', '/check-category']) {
    const register = endpoint === '/stored-chat-session';
    const rt = runtime({ registered: !register, override: request => request.url.endsWith(endpoint)
      ? { status: register ? 200 : 503, data: { success: false, message: 'Service unavailable' } } : undefined });
    await rt.start(); await rt.click(register ? 3 : 'kn');
    let result;
    if (register) { await rt.click(0); await rt.answer('ರೈತ'); await rt.skip(); await rt.location(); result = await rt.skip(); }
    else { await rt.click('booking'); result = await rt.answer('GSM'); }
    assert(messages(result).some(message => /ನೋಂದಣಿಯನ್ನು ಪೂರ್ಣಗೊಳಿಸಲಾಗಲಿಲ್ಲ|ಸೇವೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ/.test(message?.text)));
    assert(!messages(result).some(message => /successfully|Service unavailable/.test(message?.text)));
  }
});

test('both native forms work in all four languages and combined requirements use the registered farmer', async () => {
  for (const language of ['en', 'te', 'hi', 'kn']) {
    const rt = runtime({ dashboardRole: 'vle' });
    await rt.start(); await rt.click(language); await rt.click('import');
    const prompt = await rt.click('register-requirement');
    assert.equal(prompt.interactive.action.parameters.flow_id, 'test-farmer-requirement-flow');
    assert.equal(prompt.interactive.action.parameters.flow_action_payload.screen, 'FARMER_REGISTRATION_REQUIREMENT');
    assert.equal(prompt.interactive.header.text, { en: 'Farmer Registration', te: 'రైతు నమోదు', hi: 'किसान पंजीकरण', kn: 'ರೈತರ ನೋಂದಣಿ' }[language]);
    rt.session.variables.farmer_id = 'STALE-FARMER';
    const result = await rt.submitFlow({ farmer_name: 'New Farmer', mobile: '9876543210', village: 'Test Village', primary_language: language,
      requirement_category: 'seeds', requirement_product_name: 'Paddy', requirement_quantity: '2.5', requirement_unit: 'kg', requirement_description: 'For this season' });
    const calls = rt.requests.filter(request => request.url.includes('/api/vle/farmers'));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].data.primary_language, language);
    assert(calls[1].url.endsWith('/FR12345678/requirements'));
    assert.deepEqual(JSON.parse(JSON.stringify(calls[1].data)), { requirements: [{ category: 'seeds', product_name: 'Paddy', quantity: 2.5, unit: 'kg', description: 'For this season' }] });
    assert.equal(calls[0].headers['Idempotency-Key'].replace(/:register$/, ''), calls[1].headers['Idempotency-Key'].replace(/:requirements$/, ''));
    assert.equal(calls[1].headers['X-WhatsApp-Sender'], '919372597458');
    assert(messages(result).some(message => message?.text?.includes('FR12345678')));
    assert.equal(rt.current().data.attributes.variable, 'vle_action');
    const registration = await rt.click('register');
    assert.equal(registration.interactive.action.parameters.flow_id, 'test-farmer-registration-flow');
    await rt.submitFlow({ farmer_name: 'Second Farmer', mobile: '9876543211', village: 'Next Village', primary_language: language });
    assert.equal(rt.requests.filter(request => request.url.endsWith('/requirements')).length, 1);
    assert.equal(rt.session.variables.requirement_category, '');
  }
});

test('combined registration without a requirement never reuses old requirement fields', async () => {
  const rt = runtime({ dashboardRole: 'vle' });
  await rt.start(); await rt.click('en'); await rt.click('import'); await rt.click('register-requirement');
  Object.assign(rt.session.variables, { requirement_category: 'seeds', requirement_quantity: '50' });
  await rt.submitFlow({ farmer_name: 'No Requirement', mobile: '9876543210', village: 'Village', primary_language: 'kn' });
  assert.equal(rt.requests.filter(request => request.url.includes('/api/vle/farmers')).length, 1);
  assert.equal(rt.session.variables.requirement_category, '');
});

test('combined form validates requirements before registration and rejects expired tokens', async () => {
  const { parseFarmerRegistrationRequirementSubmission: parse } = require('../src/app/services/chatbot/flows/farmerRegistrationRequirement');
  const valid = { farmer_name: 'Farmer', mobile: '9876543210', village: 'Village', primary_language: 'kn' };
  const message = values => ({ interactive: { nfm_reply: { name: 'flow', response_json: JSON.stringify({ flow_token: 'active', data: { ...valid, ...values } }) } } });
  assert.match(parse(message({}), 'expired').error, /expired/);
  for (const invalid of [
    { requirement_category: 'invalid' }, { requirement_description: 'Missing category' },
    { requirement_category: 'seeds', requirement_quantity: '-1' }, { requirement_category: 'seeds', requirement_quantity: 'abc' },
    { requirement_category: 'seeds', requirement_quantity: 0 }, { requirement_category: 'seeds', requirement_quantity: 1000000001 },
    { requirement_category: 'seeds', requirement_quantity: true }, { requirement_category: 'seeds', requirement_unit: 'x'.repeat(21) },
    { requirement_category: 'seeds', requirement_description: 'x'.repeat(501) },
  ]) assert(parse(message(invalid), 'active').error);
  const rt = runtime({ dashboardRole: 'vle' });
  await rt.start(); await rt.click('en'); await rt.click('import'); await rt.click('register-requirement');
  const result = await rt.submitFlow({ ...valid, requirement_quantity: '10' });
  assert.equal(rt.requests.filter(request => request.url.includes('/api/vle/farmers')).length, 0);
  assert(messages(result).some(message => message?.text?.includes('Choose a requirement category')));
  assert.equal(rt.current().data.attributes.registrationWithRequirement, true);
});

test('combined registration handles existing farmers and does not save requirements after registration failures', async () => {
  for (const succeeds of [true, false]) {
    const rt = runtime({ dashboardRole: 'vle', override: request => request.url.endsWith('/api/vle/farmers') && request.method === 'POST'
      ? { status: succeeds ? 200 : 409, data: succeeds ? { success: true, data: { farmer_id: 'FR-EXISTING', registration_status: 'already_registered' } } : { success: false, message: 'Not accessible' } } : undefined });
    await rt.start(); await rt.click('en'); await rt.click('import'); await rt.click('register-requirement');
    await rt.submitFlow({ farmer_name: 'Farmer', mobile: '9876543210', village: 'Village', primary_language: 'en', requirement_category: 'crop_advisory' });
    const calls = rt.requests.filter(request => request.url.endsWith('/requirements'));
    assert.equal(calls.length, succeeds ? 1 : 0);
    if (succeeds) {
      assert(calls[0].url.endsWith('/FR-EXISTING/requirements'));
      assert.deepEqual(JSON.parse(JSON.stringify(calls[0].data)), { requirements: [{ category: 'crop_advisory' }] });
    }
  }
});

test('requirement failure reports the saved farmer and failure separately', async () => {
  for (const timeout of [false, true]) {
    const rt = runtime({ dashboardRole: 'vle', override: request => {
      if (!request.url.endsWith('/requirements')) return undefined;
      if (timeout) throw Object.assign(new Error('Timed out'), { code: 'ECONNABORTED' });
      return { status: 503, data: { success: false, message: 'Temporarily unavailable' } };
    } });
    await rt.start(); await rt.click('en'); await rt.click('import'); await rt.click('register-requirement');
    const result = await rt.submitFlow({ farmer_name: 'Farmer', mobile: '9876543210', village: 'Village', primary_language: 'en', requirement_category: 'seeds' });
    const texts = messages(result).map(message => message?.text || '').join('\n');
    assert.match(texts, /Farmer registered\. Farmer ID: FR12345678/);
    assert.match(texts, /could not confirm the requirement was saved/);
    assert(!texts.includes('requirement added successfully'));
    assert.equal(rt.current().data.attributes.variable, 'vle_action');
  }
});
