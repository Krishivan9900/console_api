const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { createRequire } = require('./helpers/module-loader');
const {
  transcribeAudio,
  extractFarmerAudioDetails,
  formatFarmerAudioPreview,
  AUDIO_MAX_BYTES,
} = require('../src/app/services/audioTranscription.service');
const voiceFarmerService = require('../src/app/services/whatsappVoiceFarmer.service');
const aiSupportService = require('../src/app/services/chatbot/aiSupport.service');

function moduleFrom(file, mocks, env = {}) {
  const exports = {};
  const module = { exports };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText, {
    exports,
    module,
    process: { env },
    console: { log() {}, error() {} },
    require: createRequire(file, mocks),
  });
  return module.exports;
}

function webhookPayload(count = 1) {
  return {
    object: 'whatsapp_business_account',
    entry: [{
      id: 'waba',
      changes: Array.from({ length: count }, (_, index) => ({
        field: 'messages',
        value: {
          metadata: { phone_number_id: `phone-${index % 2}` },
          messages: [{ id: `wamid.${index}`, from: 'sender', type: 'text' }],
        },
      })),
    }],
  };
}

function queueRuntime(response = { Failed: [] }) {
  const commands = [];
  class SQSClient {
    async send(command) {
      commands.push(command.input);
      return response;
    }
  }
  class SendMessageBatchCommand {
    constructor(input) {
      this.input = input;
    }
  }
  const exports = moduleFrom('src/app/services/metaWebhookQueue.service.js', {
    'node:crypto': require('node:crypto'),
    '@aws-sdk/client-sqs': { SQSClient, SendMessageBatchCommand },
  }, { META_WEBHOOK_QUEUE_URL: 'https://sqs.example/queue.fifo' });
  return { exports, commands };
}

test('Meta webhooks are split by receiving number and sent as bounded FIFO batches', async () => {
  const runtime = queueRuntime();
  const count = await runtime.exports.enqueueMetaWebhook(webhookPayload(12));

  assert.equal(count, 12);
  assert.equal(runtime.commands.length, 2);
  assert.equal(runtime.commands[0].Entries.length, 10);
  assert.equal(runtime.commands[1].Entries.length, 2);
  const first = runtime.commands[0].Entries[0];
  const second = runtime.commands[0].Entries[1];
  assert.notEqual(first.MessageGroupId, second.MessageGroupId);
  assert.equal(first.MessageDeduplicationId.length, 64);
  assert.equal(JSON.parse(first.MessageBody).entry[0].changes.length, 1);
});

test('partial SQS enqueue failures are surfaced so Meta receives a retryable response', async () => {
  const runtime = queueRuntime({ Failed: [{ Id: 'webhook-0', Code: 'ServiceUnavailable' }] });

  await assert.rejects(runtime.exports.enqueueMetaWebhook(webhookPayload()), /SQS rejected/);
});

test('SQS batch processing reports only records that failed processing', async () => {
  const runtime = queueRuntime();
  const result = await runtime.exports.processMetaWebhookRecords([
    { messageId: 'ok', body: JSON.stringify({ id: 1 }) },
    { messageId: 'bad', body: JSON.stringify({ id: 2 }) },
    { messageId: 'invalid-json', body: '{' },
  ], async payload => {
    if (payload.id === 2) throw new Error('Transient database failure');
  });

  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    batchItemFailures: [
      { itemIdentifier: 'bad' },
      { itemIdentifier: 'invalid-json' },
    ],
  });
});

test('OpenAI transcription sends the WhatsApp audio buffer as multipart and returns only transcript metadata', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousModel = process.env.OPENAI_AUDIO_TRANSCRIPTION_MODEL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.OPENAI_AUDIO_TRANSCRIPTION_MODEL;
    else process.env.OPENAI_AUDIO_TRANSCRIPTION_MODEL = previousModel;
  });
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.OPENAI_AUDIO_TRANSCRIPTION_MODEL = 'test-audio-model';

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/audio/transcriptions');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer test-openai-key');
    assert.equal(options.body.get('model'), 'test-audio-model');
    const file = options.body.get('file');
    assert.equal(file.name, 'whatsapp-audio.ogg');
    assert.equal(file.type, 'audio/ogg');
    assert.equal(await file.text(), 'voice sample');
    return { ok: true, json: async () => ({ text: '  Register a farmer  ' }) };
  });

  const result = await transcribeAudio({
    buffer: Buffer.from('voice sample'),
    mimeType: 'audio/ogg; codecs=opus',
  });
  assert.deepEqual(result, { text: 'Register a farmer', model: 'test-audio-model' });
});

test('OpenAI transcription rejects missing credentials, unsupported media, oversize audio and API errors', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(
    transcribeAudio({ buffer: Buffer.from('voice'), mimeType: 'audio/ogg' }),
    /OPENAI_API_KEY must be configured/,
  );

  process.env.OPENAI_API_KEY = 'test-openai-key';
  await assert.rejects(
    transcribeAudio({ buffer: Buffer.from('voice'), mimeType: 'audio/unknown' }),
    /Unsupported WhatsApp audio MIME type/,
  );
  await assert.rejects(
    transcribeAudio({ buffer: Buffer.alloc(AUDIO_MAX_BYTES + 1), mimeType: 'audio/ogg' }),
    /25 MB transcription limit/,
  );

  t.mock.method(globalThis, 'fetch', async () => ({
    ok: false,
    status: 401,
    json: async () => ({ error: { code: 'invalid_api_key' } }),
  }));
  await assert.rejects(
    transcribeAudio({ buffer: Buffer.from('voice'), mimeType: 'audio/ogg' }),
    /HTTP 401 \(invalid_api_key\)/,
  );
});

test('OpenAI extracts explicit farmer details and formats a preview without inventing missing fields', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousModel = process.env.OPENAI_AUDIO_EXTRACTION_MODEL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.OPENAI_AUDIO_EXTRACTION_MODEL;
    else process.env.OPENAI_AUDIO_EXTRACTION_MODEL = previousModel;
  });
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.OPENAI_AUDIO_EXTRACTION_MODEL = 'test-extraction-model';

  const details = {
    farmer_name: 'Ramesh Kumar',
    mobile: '9876543210',
    pincode: '500001',
    district: 'Rangareddy',
    mandal: 'Shankarpally',
    village: 'Shankarpally',
    total_land: '5 acres',
    crops: [
      { name: 'Paddy', area: '3 acres' },
      { name: 'Cotton', area: '2 acres' },
    ],
    requirements: [
      { item: 'Paddy seeds', quantity: '50', unit: 'kg' },
      { item: 'DAP', quantity: '4', unit: 'bags' },
    ],
    required_by: 'Next week',
  };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-openai-key');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'test-extraction-model');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.match(body.messages[0].content, /mobile \(string or null\)/);
    assert.match(body.messages[1].content, /Shankarpally/);
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(details) } }] }),
    };
  });

  const result = await extractFarmerAudioDetails(
    'Farmer Ramesh Kumar from Shankarpally has 5 acres, with 3 acres paddy and 2 acres cotton.',
  );
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { data: details, model: 'test-extraction-model' });
  assert.equal(
    formatFarmerAudioPreview(result.data),
    [
      'I have captured the following information.',
      'Farmer details\nName: Ramesh Kumar\nMobile Number: 9876543210\nVillage: Shankarpally\nMandal: Shankarpally\nDistrict: Rangareddy\nPincode: 500001\nLand: 5 acres',
      'Crop details\nPaddy: 3 acres\nCotton: 2 acres',
      'Requirements\nPaddy seeds: 50 kg\nDAP: 4 bags',
      'Required by: Next week',
    ].join('\n\n'),
  );
  assert.equal(formatFarmerAudioPreview(null), null);
});

test('OpenAI AI support sends bounded chat history and returns the model answer', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousModel = process.env.OPENAI_AI_SUPPORT_MODEL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.OPENAI_AI_SUPPORT_MODEL;
    else process.env.OPENAI_AI_SUPPORT_MODEL = previousModel;
  });
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.OPENAI_AI_SUPPORT_MODEL = 'test-support-model';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-openai-key');
    const request = JSON.parse(options.body);
    assert.equal(request.model, 'test-support-model');
    assert.equal(request.max_tokens, 600);
    assert.equal(request.messages.length, 10);
    assert.equal(request.messages[0].role, 'system');
    assert.equal(request.messages[1].content, 'Prior question 2');
    assert.equal(request.messages[8].content, 'Prior answer 9');
    assert.equal(request.messages.at(-1).content, 'How do I improve paddy yield?');
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'Use a soil test and balanced nutrients.' } }] }) };
  });
  assert.equal(aiSupportService.isConfigured(), true);
  const answer = await aiSupportService.answerQuestion({
    question: '  How do I improve paddy yield? ',
    history: [
      { role: 'system', content: 'untrusted' },
      ...Array.from({ length: 10 }, (_, index) => ({
        role: index % 2 === 0 ? 'user' : 'assistant',
        content: index % 2 === 0 ? `Prior question ${index}` : `Prior answer ${index}`,
      })),
    ],
  });
  assert.deepEqual(answer, {
    text: 'Use a soil test and balanced nutrients.',
    model: 'test-support-model',
  });
});

test('AI support rejects missing credentials, empty questions and API errors', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });
  delete process.env.OPENAI_API_KEY;
  assert.equal(aiSupportService.isConfigured(), false);
  await assert.rejects(aiSupportService.answerQuestion({ question: 'help' }), /OPENAI_API_KEY must be configured/);
  process.env.OPENAI_API_KEY = 'test-openai-key';
  await assert.rejects(aiSupportService.answerQuestion({ question: ' ' }), /must contain 1 to 4000 characters/);
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 429 }));
  await assert.rejects(aiSupportService.answerQuestion({ question: 'help' }), /HTTP 429/);
});

test('OpenAI analyzes a crop image and constrains the answer to the selected language', async t => {
  const previousKey = process.env.OPENAI_API_KEY;
  const previousModel = process.env.OPENAI_AI_SUPPORT_IMAGE_MODEL;
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.OPENAI_AI_SUPPORT_IMAGE_MODEL;
    else process.env.OPENAI_AI_SUPPORT_IMAGE_MODEL = previousModel;
  });
  process.env.OPENAI_API_KEY = 'test-openai-key';
  process.env.OPENAI_AI_SUPPORT_IMAGE_MODEL = 'test-vision-model';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    const request = JSON.parse(options.body);
    assert.equal(request.model, 'test-vision-model');
    assert.equal(request.max_tokens, 600);
    assert.match(request.messages[0].content, /only in Telugu/);
    const userContent = request.messages.at(-1).content;
    assert.equal(userContent[0].text, 'ఈ చిత్రంలోని పంటకు ఏమైంది?');
    assert.equal(userContent[1].type, 'image_url');
    assert.equal(userContent[1].image_url.url, `data:image/jpeg;base64,${Buffer.from('crop-photo').toString('base64')}`);
    assert.equal(userContent[1].image_url.detail, 'high');
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'నీటి ఒత్తిడి లక్షణాలు కనిపిస్తున్నాయి.' } }] }) };
  });

  const answer = await aiSupportService.analyzeCropImage({
    buffer: Buffer.from('crop-photo'),
    mimeType: 'image/jpeg; charset=binary',
    question: 'ఈ చిత్రంలోని పంటకు ఏమైంది?',
    language: 'te',
  });
  assert.deepEqual(answer, {
    text: 'నీటి ఒత్తిడి లక్షణాలు కనిపిస్తున్నాయి.',
    model: 'test-vision-model',
  });
  await assert.rejects(
    aiSupportService.analyzeCropImage({
      buffer: Buffer.from('image'),
      mimeType: 'image/gif',
      language: 'te',
    }),
    /Unsupported WhatsApp image MIME type/,
  );
  await assert.rejects(
    aiSupportService.analyzeCropImage({
      buffer: Buffer.alloc(aiSupportService.MAX_IMAGE_BYTES + 1),
      mimeType: 'image/jpeg',
      language: 'te',
    }),
    /no larger than 10 MB/,
  );
});

test('voice farmer creation uses verified role-specific farmer and requirement endpoints', async () => {
  for (const role of ['vle', 'fpo']) {
    const requests = [];
    const responses = [
      {
        status: 201,
        data: { success: true, data: { farmer_id: 'FR12345678', registration_status: 'registered' } },
      },
      { status: 201, data: { success: true, data: { requirement_ids: ['requirement-1'] } } },
    ];
    const service = moduleFrom(
      'src/app/services/whatsappVoiceFarmer.service.js',
      {
        axios: async request => {
          requests.push(request);
          return responses.shift();
        },
        './dashboardUploader': {
          findDashboardUploader: async () => ({ role, user_id: 'verified-user', phone: '919372597458' }),
        },
        '../../phone': require('../src/phone'),
      },
      {
        KRISHIVAN_INTERNAL_API_KEY: 'test-internal-key',
        FARMER_SERVICE_BASE_URL: 'https://farmer.test',
      },
    );
    const details = {
      farmer_name: 'Suresh',
      mobile: '+91 9876543210',
      pincode: '500001',
      district: 'Rangareddy',
      mandal: 'Shankarpally',
      village: 'Jagannadhapuram',
      requirements: [{ item: 'Paddy seeds', quantity: '50', unit: 'kg' }],
      required_by: 'Next week',
    };
    const registration = await service.createFarmerRecord({
      sender: '919372597458',
      audioMessageId: 'wamid.voice',
      details,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(registration)), {
      status: 'created',
      role,
      farmerId: 'FR12345678',
      mobile: '9876543210',
    });
    assert(requests[0].url.endsWith(`/api/${role}/farmers`));
    assert.equal(requests[0].headers['X-WhatsApp-Sender'], '919372597458');
    assert.equal(requests[0].headers['X-Internal-Api-Key'], 'test-internal-key');
    assert.equal(requests[0].headers['Idempotency-Key'], 'wamid.voice:register');
    assert.deepEqual(JSON.parse(JSON.stringify(requests[0].data)), {
      name: 'Suresh',
      mobile: '9876543210',
      pincode: '500001',
      district: 'Rangareddy',
      mandal: 'Shankarpally',
      village: 'Jagannadhapuram',
    });

    const saved = await service.saveFarmerRequirements({
      sender: '919372597458',
      audioMessageId: 'wamid.voice',
      details,
      role,
      farmerId: registration.farmerId,
      mobile: registration.mobile,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(saved)), { saved: 1 });
    assert(
      requests[1].url.endsWith(
        role === 'fpo'
          ? '/api/fpo/farmers/9876543210/requirements'
          : '/api/vle/farmers/FR12345678/requirements',
      ),
    );
    assert.equal(
      requests[1].headers['Idempotency-Key'],
      `wamid.voice:${role === 'fpo' ? 'requirement' : 'requirements'}`,
    );
    assert.deepEqual(JSON.parse(JSON.stringify(requests[1].data)), {
      requirements: [
        {
          category: 'other',
          product_name: 'Paddy seeds',
          quantity: 50,
          unit: 'kg',
          description: 'Required by: Next week',
        },
      ],
    });
  }
});

test('voice farmer creation requires a valid mobile, pincode, and verified dashboard account', async () => {
  const calls = [];
  const service = moduleFrom(
    'src/app/services/whatsappVoiceFarmer.service.js',
    {
      axios: async request => {
        calls.push(request);
        return { status: 201, data: { success: true, data: { farmer_id: 'FR12345678' } } };
      },
      './dashboardUploader': { findDashboardUploader: async () => null },
      '../../phone': require('../src/phone'),
    },
    { KRISHIVAN_INTERNAL_API_KEY: 'test-internal-key' },
  );
  const incomplete = await service.createFarmerRecord({
    sender: '919372597458',
    audioMessageId: 'wamid.voice',
    details: { farmer_name: 'Suresh', mobile: '', pincode: '' },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(incomplete)), {
    status: 'missing_fields',
    missingFields: ['valid Indian mobile number', '6-digit pincode'],
  });
  const unverified = await service.createFarmerRecord({
    sender: '919372597458',
    audioMessageId: 'wamid.voice',
    details: { farmer_name: 'Suresh', mobile: '9876543210', pincode: '500001' },
  });
  assert.deepEqual(JSON.parse(JSON.stringify(unverified)), { status: 'unauthorized' });
  assert.equal(calls.length, 0);
});

function webhookController(enqueueMetaWebhook, options = {}) {
  const source = ts.createSourceFile(
    'controller.js',
    fs.readFileSync(path.join(__dirname, '../src/app/http/controllers/message.controller.js'), 'utf8'),
    ts.ScriptTarget.Latest,
    true
  );
  const declaration = source.statements.find(ts.isClassDeclaration);
  const constructor = declaration.members.find(member => member.kind === ts.SyntaxKind.Constructor);
  const logger = options.console || { log() {}, error() {}, info() {}, warn() {} };
  return vm.runInNewContext(
    ts.transpileModule(`new class { ${constructor.getText(source)} }`, {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText,
    {
      process: { env: options.env || {} },
      console: logger,
      Buffer,
      Controller_1: { successResponse: () => {}, tryCatchAsync: fn => fn },
      HttpStatusCode_1: { HttpStatusCode: { OK: 200 } },
      message_service_1: { default: options.messageService || {} },
      HTTP400Error_1: { default: class extends Error {} },
      uuid_1: require('uuid'),
      chatbot_service_1: {
        handleIncomingMessageChatBot: options.handleIncomingMessageChatBot || (async () => {}),
      },
      meta_service_1: {
        default: { downloadMediaBuffer: options.downloadMediaBuffer || (async () => ({})) },
      },
      audioTranscription_service_1: {
        transcribeAudio: options.transcribeAudio || (async () => ({ text: '', model: 'test-model' })),
        extractFarmerAudioDetails:
          options.extractFarmerAudioDetails || (async () => ({ data: null, model: 'test-extraction-model' })),
        formatFarmerAudioPreview:
          options.formatFarmerAudioPreview || (() => null),
      },
      aiSupport_service_1: options.aiSupportService || {
        answerQuestion: async ({ question }) => ({ text: question, model: 'test-support-model' }),
        analyzeCropImage: async () => ({ text: 'Image analyzed.', model: 'test-support-model' }),
      },
      uploadMenu: options.uploadMenu || {
        farmerServicesMenu: (language, role) => ({
          type: 'interactive',
          interactive: {
            type: 'list',
            body: { text: `${language}:${role}` },
            action: { sections: [{ rows: [] }] },
          },
        }),
      },
      whatsappCheckout: options.whatsappCheckout || { handle: async () => null },
      ChatSessionModel: options.chatSessionModel || {
        findActiveByPhoneNumberId: async () => null,
        update: async () => {},
      },
      whatsappVoiceFarmer_service_1: options.voiceFarmerService || {
        validateFarmerDetails: voiceFarmerService.validateFarmerDetails,
        getVerifiedUploader: async () => null,
        createFarmerRecord: async () => ({ status: 'unauthorized' }),
        saveFarmerRequirements: async () => ({ saved: 0 }),
      },
      fpoLeadImport_service_1: {},
      metaWebhookQueue_service_1: { enqueueMetaWebhook },
    }
  );
}

test('HTTP webhook acknowledgement waits until SQS has accepted the event', async () => {
  let resolveEnqueue;
  const controller = webhookController(() => new Promise(resolve => {
    resolveEnqueue = resolve;
  }));
  let responseStatus;
  const response = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(body) {
      return body;
    },
  };

  const handling = controller.handleWebhook({ body: webhookPayload() }, response);
  await Promise.resolve();
  assert.equal(responseStatus, undefined);
  resolveEnqueue(1);
  await handling;
  assert.equal(responseStatus, 200);
});

test('enabled WhatsApp audio is transcribed, stored with the original audio, then routed as text', async () => {
  const savedMessages = [];
  const chatbotCalls = [];
  const audioLogs = [];
  const messageService = {
    claimInboundMessage: async () => true,
    completeInboundMessage: async () => {},
    failInboundMessage: async () => {},
    runInSenderQueue: (_sender, task) => task(),
    saveIncomingMessage: async message => savedMessages.push(message),
  };
  const controller = webhookController(async () => 1, {
    env: { WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED: 'true' },
    console: {
      log() {},
      error() {},
      info: (...args) => audioLogs.push(args),
      warn: (...args) => audioLogs.push(args),
    },
    messageService,
    downloadMediaBuffer: async mediaId => {
      assert.equal(mediaId, 'audio-media-id');
      return { buffer: Buffer.from('audio bytes'), mimeType: 'audio/ogg; codecs=opus' };
    },
    transcribeAudio: async ({ buffer, mimeType }) => {
      assert.equal(buffer.toString(), 'audio bytes');
      assert.equal(mimeType, 'audio/ogg; codecs=opus');
      return { text: 'English', model: 'test-transcribe-model' };
    },
    handleIncomingMessageChatBot: async (...args) => chatbotCalls.push(args),
  });

  await controller.processWebhookPayload({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{
            id: 'wamid.audio',
            from: 'sender',
            type: 'audio',
            audio: { id: 'audio-media-id', mime_type: 'audio/ogg' },
          }],
        },
      }],
    }],
  });

  assert.equal(savedMessages.length, 1);
  assert.equal(savedMessages[0].type, 'audio');
  assert.equal(savedMessages[0].content.audio.id, 'audio-media-id');
  assert.deepEqual(JSON.parse(JSON.stringify(savedMessages[0].content.transcription)), {
    text: 'English',
    provider: 'openai',
    model: 'test-transcribe-model',
  });
  assert.equal(chatbotCalls.length, 1);
  assert.equal(chatbotCalls[0][1].type, 'text');
  assert.equal(chatbotCalls[0][1].text.body, 'English');
  assert.equal(chatbotCalls[0][1].id, 'wamid.audio');
  assert.ok(audioLogs.some(([message]) => message === '[WhatsApp audio] Sending media to OpenAI'));
  assert.ok(audioLogs.some(([message, details]) =>
    message === '[WhatsApp audio] Routing transcript to chatbot' && details.characters === 'English'.length));
  assert.equal(JSON.stringify(audioLogs).includes('English'), false);
});

test('voice farmer creation waits for confirmation, then saves the farmer and spoken requirements', async () => {
  const savedMessages = [];
  const previews = [];
  const chatbotCalls = [];
  const creationCalls = [];
  const requirementCalls = [];
  const session = {
    id: 'voice-session',
    variables: { phone_number: '919372597458', farmer_capture_mode: 'voice' },
  };
  const chatSessionModel = {
    findActiveByPhoneNumberId: async (sender, phoneNumberId) =>
      sender === 'sender' && phoneNumberId === 'phone-id' ? session : null,
    update: async (_id, update) => Object.assign(session, update),
  };
  const details = {
    farmer_name: 'Ramesh Kumar',
    mobile: '9876543210',
    pincode: '500001',
    district: 'Rangareddy',
    mandal: 'Shankarpally',
    village: 'Shankarpally',
    total_land: '5 acres',
    crops: [{ name: 'Paddy', area: '3 acres' }],
    requirements: [{ item: 'Paddy seeds', quantity: '50', unit: 'kg' }],
    required_by: 'Next week',
  };
  const messageService = {
    claimInboundMessage: async () => true,
    completeInboundMessage: async () => {},
    failInboundMessage: async () => {},
    runInSenderQueue: (_sender, task) => task(),
    saveIncomingMessage: async message => savedMessages.push(message),
    sendChatBotMessage: async (...args) => previews.push(args),
  };
  const controller = webhookController(async () => 1, {
    messageService,
    downloadMediaBuffer: async () => ({ buffer: Buffer.from('audio bytes'), mimeType: 'audio/ogg' }),
    transcribeAudio: async () => ({
      text: 'Farmer Ramesh Kumar from Shankarpally has 5 acres and needs 50 kg of paddy seeds next week.',
      model: 'test-transcribe-model',
    }),
    extractFarmerAudioDetails: async transcript => {
      assert.match(transcript, /Shankarpally/);
      return { data: details, model: 'test-extraction-model' };
    },
    formatFarmerAudioPreview,
    chatSessionModel,
    voiceFarmerService: {
      validateFarmerDetails: voiceFarmerService.validateFarmerDetails,
      getVerifiedUploader: async () => ({ role: 'vle', user_id: 'verified-user' }),
      createFarmerRecord: async input => {
        creationCalls.push(input);
        return {
          status: 'created',
          role: 'vle',
          farmerId: 'FR12345678',
          mobile: '9876543210',
        };
      },
      saveFarmerRequirements: async input => {
        requirementCalls.push(input);
        return { saved: 1 };
      },
    },
    handleIncomingMessageChatBot: async (...args) => chatbotCalls.push(args),
  });

  const webhookFor = message => ({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [message],
        },
      }],
    }],
  });
  await controller.processWebhookPayload(webhookFor({
    id: 'wamid.audio-preview',
    from: 'sender',
    type: 'audio',
    audio: { id: 'audio-media-id', mime_type: 'audio/ogg' },
  }));

  assert.deepEqual(
    JSON.parse(JSON.stringify(savedMessages[0].content.transcription.extracted_data)),
    details,
  );
  assert.equal(previews[0][2].messages[0].type, 'text');
  assert.match(previews[0][2].messages[0].text, /Name: Ramesh Kumar/);
  assert.match(previews[0][2].messages[0].text, /Mobile Number: 9876543210/);
  assert.match(previews[0][2].messages[0].text, /Pincode: 500001/);
  assert.match(previews[0][2].messages[0].text, /District: Rangareddy/);
  assert.match(previews[0][2].messages[0].text, /Mandal: Shankarpally/);
  assert.match(previews[0][2].messages[0].text, /Paddy seeds: 50 kg/);
  assert.equal(previews[0][2].messages[1].interactive.type, 'button');
  assert.equal(previews[0][2].messages[1].interactive.action.buttons[0].reply.id, 'voice-farmer:confirm');
  assert.equal(creationCalls.length, 0);
  assert.deepEqual(
    JSON.parse(JSON.stringify(session.variables.pending_voice_farmer_registration.details)),
    details,
  );

  await controller.processWebhookPayload(webhookFor({
    id: 'wamid.voice-confirm',
    from: 'sender',
    type: 'interactive',
    interactive: {
      button_reply: { id: 'voice-farmer:confirm', title: 'Create farmer' },
    },
  }));

  assert.equal(creationCalls.length, 1);
  assert.equal(creationCalls[0].audioMessageId, 'wamid.audio-preview');
  assert.equal(requirementCalls.length, 1);
  assert.equal(requirementCalls[0].farmerId, 'FR12345678');
  assert.equal(requirementCalls[0].details.requirements[0].item, 'Paddy seeds');
  assert.equal(session.variables.pending_voice_farmer_registration, undefined);
  assert.match(previews[1][2].text, /Farmer Ramesh Kumar created successfully/);
  assert.match(previews[1][2].text, /Saved 1 input requirement/);
  assert.equal(chatbotCalls.length, 0);
});

test('Text Message extracts farmer details and opens the same confirm-before-save flow', async () => {
  const session = {
    id: 'text-session',
    variables: {
      phone_number: '919372597458',
      dashboard_role: 'vle',
      service_language: 'en',
      farmer_capture_mode: 'text',
    },
  };
  const sent = [];
  const persisted = [];
  const extracted = [];
  const details = {
    farmer_name: 'Suresh',
    mobile: '9876543210',
    pincode: '500001',
    district: 'East Godavari',
    mandal: 'Amalapuram',
    village: 'Jagannadhapuram',
    total_land: '2 acres',
    crops: [{ name: 'Paddy', area: '2 acres' }],
    requirements: [{ item: 'Paddy seeds', quantity: '20', unit: 'kg' }],
    required_by: 'Next month',
  };
  const controller = webhookController(async () => 1, {
    env: { OPENAI_API_KEY: 'test-openai-key' },
    messageService: {
      claimInboundMessage: async () => true,
      completeInboundMessage: async () => {},
      failInboundMessage: async () => {},
      runInSenderQueue: (_sender, task) => task(),
      saveIncomingMessage: async message => persisted.push(message),
      sendChatBotMessage: async (...args) => sent.push(args),
    },
    chatSessionModel: {
      findActiveByPhoneNumberId: async () => session,
      update: async (_id, update) => Object.assign(session, update),
    },
    extractFarmerAudioDetails: async input => {
      extracted.push(input);
      return { data: details, model: 'test-extraction-model' };
    },
    formatFarmerAudioPreview,
    voiceFarmerService: {
      validateFarmerDetails: voiceFarmerService.validateFarmerDetails,
      getVerifiedUploader: async () => ({ role: 'vle', user_id: 'verified-user' }),
      createFarmerRecord: async input => ({
        status: 'created',
        role: 'vle',
        farmerId: 'FR12345678',
        mobile: input.details.mobile,
      }),
      saveFarmerRequirements: async () => ({ saved: 1 }),
    },
  });

  await controller.processWebhookPayload({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{
            id: 'wamid.text-preview',
            from: 'sender',
            type: 'text',
            text: { body: 'Suresh, 9876543210, PIN 500001, Jagannadhapuram village' },
          }],
        },
      }],
    }],
  });

  assert.deepEqual(extracted, ['Suresh, 9876543210, PIN 500001, Jagannadhapuram village']);
  assert.equal(persisted.length, 1);
  assert.equal(sent.length, 1);
  assert.match(sent[0][2].messages[0].text, /Name: Suresh/);
  assert.match(sent[0][2].messages[0].text, /Village: Jagannadhapuram/);
  assert.match(sent[0][2].messages[0].text, /Paddy seeds: 20 kg/);
  assert.equal(sent[0][2].messages[1].interactive.action.buttons[0].reply.id, 'voice-farmer:confirm');
  assert.equal(session.variables.farmer_capture_mode, null);
  assert.equal(session.variables.pending_voice_farmer_registration.audio_message_id, 'wamid.text-preview');
  assert.equal(session.variables.pending_voice_farmer_registration.farmer_created, false);
});

test('AI Support answers questions, keeps short history, and returns to the farmer services list', async () => {
  const session = {
    id: 'ai-session',
    variables: {
      phone_number: '919372597458',
      dashboard_role: 'fpo',
      service_language: 'te',
      ai_support_active: true,
      ai_support_history: [{ role: 'user', content: 'Old question' }],
    },
  };
  const sent = [];
  const questions = [];
  const controller = webhookController(async () => 1, {
    env: { OPENAI_API_KEY: 'test-openai-key' },
    messageService: {
      claimInboundMessage: async () => true,
      completeInboundMessage: async () => {},
      failInboundMessage: async () => {},
      runInSenderQueue: (_sender, task) => task(),
      saveIncomingMessage: async () => {},
      sendChatBotMessage: async (...args) => sent.push(args),
    },
    chatSessionModel: {
      findActiveByPhoneNumberId: async () => session,
      update: async (_id, update) => Object.assign(session, update),
    },
    aiSupportService: {
      answerQuestion: async input => {
        questions.push(input);
        return { text: 'Check soil health before applying fertilizer.', model: 'test-model' };
      },
    },
    uploadMenu: {
      farmerServicesMenu: (language, role) => ({
        type: 'interactive',
        interactive: { type: 'list', body: { text: `${language}:${role}` }, action: { sections: [] } },
      }),
    },
  });
  const sendText = (id, text) => controller.processWebhookPayload({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{ id, from: 'sender', type: 'text', text: { body: text } }],
        },
      }],
    }],
  });

  await sendText('wamid.ai-question', 'How can I improve paddy yield?');
  assert.equal(questions.length, 1);
  assert.equal(questions[0].question, 'How can I improve paddy yield?');
  assert.deepEqual(JSON.parse(JSON.stringify(questions[0].history)), [{ role: 'user', content: 'Old question' }]);
  assert.equal(session.variables.ai_support_history.at(-1).content, 'Check soil health before applying fertilizer.');
  assert.match(sent[0][2].text, /^Check soil health before applying fertilizer\./);
  assert.match(sent[0][2].text, /\*Help:\* Send \*menu\* to see the options list\.$/);

  await sendText('wamid.ai-menu', 'menu');
  assert.equal(session.variables.ai_support_active, false);
  assert.equal(session.variables.ai_support_history.length, 0);
  assert.equal(sent[1][2].interactive.type, 'list');
  assert.equal(sent[1][2].interactive.body.text, 'te:fpo');
});

test('AI Support downloads farmer crop images and responds in the session language', async () => {
  const session = {
    id: 'ai-image-session',
    variables: {
      phone_number: '919372597458',
      dashboard_role: 'vle',
      service_language: 'te',
      ai_support_active: true,
      ai_support_history: [],
    },
  };
  const sent = [];
  const analyses = [];
  const downloads = [];
  const controller = webhookController(async () => 1, {
    env: { OPENAI_API_KEY: 'test-openai-key' },
    messageService: {
      claimInboundMessage: async () => true,
      completeInboundMessage: async () => {},
      failInboundMessage: async () => {},
      runInSenderQueue: (_sender, task) => task(),
      saveIncomingMessage: async message => sent.push({ persisted: message }),
      sendChatBotMessage: async (...args) => sent.push(args),
    },
    chatSessionModel: {
      findActiveByPhoneNumberId: async () => session,
      update: async (_id, update) => Object.assign(session, update),
    },
    downloadMediaBuffer: async mediaId => {
      downloads.push(mediaId);
      return { buffer: Buffer.from('crop-image'), mimeType: 'image/jpeg' };
    },
    aiSupportService: {
      answerQuestion: async () => ({ text: 'Unexpected text path.', model: 'test-model' }),
      analyzeCropImage: async input => {
        analyses.push(input);
        return { text: 'ఈ వరి ఆకులపై మచ్చలు కనిపిస్తున్నాయి.', model: 'test-vision-model' };
      },
    },
  });

  await controller.processWebhookPayload({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{
            id: 'wamid.ai-crop-image',
            from: 'sender',
            type: 'image',
            image: { id: 'crop-media-id', mime_type: 'image/jpeg', caption: 'ఈ వరి ఆకులపై ఏమి సమస్య?' },
          }],
        },
      }],
    }],
  });

  assert.deepEqual(downloads, ['crop-media-id']);
  assert.equal(analyses.length, 1);
  assert.equal(analyses[0].buffer.toString(), 'crop-image');
  assert.equal(analyses[0].mimeType, 'image/jpeg');
  assert.equal(analyses[0].question, 'ఈ వరి ఆకులపై ఏమి సమస్య?');
  assert.equal(analyses[0].language, 'te');
  assert.equal(sent[0].persisted.content.image.id, 'crop-media-id');
  assert.match(sent[1][2].text, /^ఈ వరి ఆకులపై మచ్చలు కనిపిస్తున్నాయి\./);
  assert.match(sent[1][2].text, /\*సహాయం:\* ఎంపికల జాబితా కోసం \*menu\* పంపండి\.$/);
  assert.equal(session.variables.ai_support_history[0].content, '[Crop image] ఈ వరి ఆకులపై ఏమి సమస్య?');
});

test('cancelling voice farmer confirmation clears the pending details without saving', async () => {
  const session = {
    id: 'voice-session',
    variables: {
      pending_voice_farmer_registration: {
        audio_message_id: 'wamid.audio-preview',
        details: { farmer_name: 'Suresh', mobile: '9876543210', pincode: '500001' },
      },
    },
  };
  let createCalls = 0;
  const responses = [];
  const controller = webhookController(async () => 1, {
    messageService: {
      claimInboundMessage: async () => true,
      completeInboundMessage: async () => {},
      failInboundMessage: async () => {},
      runInSenderQueue: (_sender, task) => task(),
      saveIncomingMessage: async () => {},
      sendChatBotMessage: async (...args) => responses.push(args),
    },
    chatSessionModel: {
      findActiveByPhoneNumberId: async () => session,
      update: async (_id, update) => Object.assign(session, update),
    },
    voiceFarmerService: {
      validateFarmerDetails: voiceFarmerService.validateFarmerDetails,
      getVerifiedUploader: async () => ({ role: 'vle' }),
      createFarmerRecord: async () => {
        createCalls++;
        return { status: 'created', role: 'vle', farmerId: 'FR12345678', mobile: '9876543210' };
      },
      saveFarmerRequirements: async () => ({ saved: 0 }),
    },
  });

  await controller.processWebhookPayload({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{
            id: 'wamid.voice-cancel',
            from: 'sender',
            type: 'interactive',
            interactive: {
              button_reply: { id: 'voice-farmer:cancel', title: 'Cancel' },
            },
          }],
        },
      }],
    }],
  });

  assert.equal(createCalls, 0);
  assert.equal(session.variables.pending_voice_farmer_registration, undefined);
  assert.match(responses[0][2].text, /was not saved/);
});

test('retrying failed requirement saving does not create the farmer twice', async () => {
  const session = {
    id: 'voice-session',
    variables: {
      pending_voice_farmer_registration: {
        audio_message_id: 'wamid.audio-preview',
        farmer_created: false,
        farmer_id: null,
        farmer_role: 'fpo',
        details: {
          farmer_name: 'Suresh',
          mobile: '9876543210',
          pincode: '500001',
          requirements: [{ item: 'Paddy seeds', quantity: '50', unit: 'kg' }],
        },
      },
    },
  };
  const responses = [];
  let createCalls = 0;
  let requirementCalls = 0;
  const controller = webhookController(async () => 1, {
    messageService: {
      claimInboundMessage: async () => true,
      completeInboundMessage: async () => {},
      failInboundMessage: async () => {},
      runInSenderQueue: (_sender, task) => task(),
      saveIncomingMessage: async () => {},
      sendChatBotMessage: async (...args) => responses.push(args),
    },
    chatSessionModel: {
      findActiveByPhoneNumberId: async () => session,
      update: async (_id, update) => Object.assign(session, update),
    },
    voiceFarmerService: {
      validateFarmerDetails: voiceFarmerService.validateFarmerDetails,
      createFarmerRecord: async () => {
        createCalls++;
        return { status: 'created', role: 'fpo', farmerId: null, mobile: '9876543210' };
      },
      saveFarmerRequirements: async () => {
        requirementCalls++;
        if (requirementCalls === 1) throw new Error('temporary requirement service error');
        return { saved: 1 };
      },
    },
  });
  const confirmation = (id) => ({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{
            id,
            from: 'sender',
            type: 'interactive',
            interactive: { button_reply: { id: 'voice-farmer:confirm', title: 'Create farmer' } },
          }],
        },
      }],
    }],
  });

  await controller.processWebhookPayload(confirmation('wamid.voice-confirm-1'));
  assert.equal(createCalls, 1);
  assert.equal(session.variables.pending_voice_farmer_registration.farmer_created, true);
  assert.equal(responses[0][2].messages[1].interactive.action.buttons[0].reply.title, 'Save requirements');

  await controller.processWebhookPayload(confirmation('wamid.voice-confirm-2'));
  assert.equal(createCalls, 1);
  assert.equal(requirementCalls, 2);
  assert.equal(session.variables.pending_voice_farmer_registration, undefined);
  assert.match(responses[1][2].text, /Saved 1 input requirement/);
});

test('WhatsApp audio transcription stays opt-in and does not change disabled audio handling', async () => {
  let transcriptionCalls = 0;
  const chatbotCalls = [];
  const audioLogs = [];
  const messageService = {
    claimInboundMessage: async () => true,
    completeInboundMessage: async () => {},
    failInboundMessage: async () => {},
    runInSenderQueue: (_sender, task) => task(),
    saveIncomingMessage: async () => {},
  };
  const controller = webhookController(async () => 1, {
    env: { WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED: 'false' },
    console: {
      log() {},
      error() {},
      info: (...args) => audioLogs.push(args),
      warn() {},
    },
    messageService,
    transcribeAudio: async () => {
      transcriptionCalls++;
      return { text: 'must not run', model: 'test-model' };
    },
    handleIncomingMessageChatBot: async (...args) => chatbotCalls.push(args),
  });

  await controller.processWebhookPayload({
    entry: [{
      id: 'waba',
      changes: [{
        field: 'messages',
        value: {
          metadata: { phone_number_id: 'phone-id' },
          messages: [{
            id: 'wamid.audio-disabled',
            from: 'sender',
            type: 'audio',
            audio: { id: 'audio-media-id' },
          }],
        },
      }],
    }],
  });

  assert.equal(transcriptionCalls, 0);
  assert.equal(chatbotCalls[0][1].type, 'audio');
  assert.ok(audioLogs.some(([message]) =>
    message === '[WhatsApp audio] Received; transcription is disabled, using existing handling'));
});

test('HTTP webhook responds with a retryable error when durable enqueue fails', async () => {
  const controller = webhookController(async () => {
    throw new Error('SQS unavailable');
  });
  let responseStatus;
  const response = {
    status(code) {
      responseStatus = code;
      return this;
    },
    json(body) {
      return body;
    },
  };

  await controller.handleWebhook({ body: webhookPayload() }, response);
  assert.equal(responseStatus, 503);
});

test('WhatsApp uploads use a separate FIFO group per job and keep documents and senders off SQS', async () => {
  const { exports: queue, commands } = queueRuntime();
  for (const offset of [0, 0, 10]) await queue.enqueueLeadImport('job', offset);
  const [a, b, c] = commands.map(command => command.Entries[0]);
  assert.deepEqual(JSON.parse(a.MessageBody), { kind: 'whatsapp-lead-import', jobId: 'job' });
  assert.equal(a.MessageGroupId, 'import-job');
  assert.equal(a.MessageDeduplicationId, b.MessageDeduplicationId);
  assert.notEqual(a.MessageDeduplicationId, c.MessageDeduplicationId);
  await queue.enqueueMetaWebhook({ ...webhookPayload(), kind: 'whatsapp-lead-import', jobId: 'spoof' });
  assert.equal(JSON.parse(commands.at(-1).Entries[0].MessageBody).kind, undefined);
});

test('only a signed Meta request can carry checkout authorization through the queue', async t => {
  const express = require('express');
  const { createHmac } = require('node:crypto');
  const { captureMetaBody, verifyMetaWebhook } = require('../src/app/http/verifyMetaWebhook');
  const { exports: queue, commands } = queueRuntime();
  const previous = process.env.META_APP_SECRET;
  process.env.META_APP_SECRET = 'isolated-webhook-test';
  const app = express();
  app.use(express.json({ verify: captureMetaBody }));
  app.post('/meta', verifyMetaWebhook, async (req, res) => {
    await queue.enqueueMetaWebhook(req.body, req.metaSignatureVerified);
    res.sendStatus(200);
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    if (previous === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = previous;
    await new Promise(resolve => server.close(resolve));
  });
  await new Promise(resolve => server.once('listening', resolve));
  const body = JSON.stringify({ ...webhookPayload(), metaSignatureVerified: true }, null, 2);
  const signature = 'sha256=' + createHmac('sha256', process.env.META_APP_SECRET).update(body).digest('hex');
  const post = (data, header) => fetch('http://127.0.0.1:' + server.address().port + '/meta', {
    method: 'POST', body: data, headers: { 'Content-Type': 'application/json', ...(header && { 'X-Hub-Signature-256': header }) },
  });
  assert.equal((await post(body)).status, 403);
  assert.equal((await post(body, 'sha256=bad')).status, 403);
  assert.equal((await post(body + ' ', signature)).status, 403);
  assert.equal(commands.length, 0);
  assert.equal((await post(body, signature)).status, 200);
  assert.equal(JSON.parse(commands[0].Entries[0].MessageBody).metaSignatureVerified, true);
  delete process.env.META_APP_SECRET;
  assert.equal((await post(body, signature)).status, 200);
  assert.equal(JSON.parse(commands[1].Entries[0].MessageBody).metaSignatureVerified, undefined);
});

test('checkout messages persist once, bypass legacy booking and stay out of the AI and registration flows', async () => {
  const saved = [], replies = [];
  const controller = webhookController(async () => 1, {
    whatsappCheckout: { handle: async (message, phone, options) => {
      assert.equal(phone, 'business');
      assert.equal(options.verified, true);
      return { type: 'text', text: 'Checkout ' + message.id };
    } },
    messageService: {
      claimInboundMessage: async () => true, completeInboundMessage: async () => {}, failInboundMessage: async () => {},
      runInSenderQueue: (_sender, task) => task(),
      saveIncomingMessage: async message => saved.push(message.message_id),
      sendChatBotMessage: async (_phone, _to, reply) => replies.push(reply.text),
      processIncomingOrderMessage: () => assert.fail('duplicate legacy booking'),
    },
    chatSessionModel: { findActiveByPhoneNumberId: async () => ({ variables: { farmer_capture_mode: 'text' } }) },
    extractFarmerAudioDetails: () => assert.fail('unexpected extraction'),
    handleIncomingMessageChatBot: () => assert.fail('unexpected chatbot reply'),
  });
  await controller.processWebhookPayload({ metaSignatureVerified: true, entry: [{ changes: [{ field: 'messages', value: {
    metadata: { phone_number_id: 'business' }, messages: [
      { id: 'cart', from: 'sender', type: 'order', order: { product_items: [{}] } },
      { id: 'address', from: 'sender', type: 'text', text: { body: 'Delivery address' } },
    ],
  } }] }] });
  assert.deepEqual(saved, ['cart', 'address']);
  assert.deepEqual(replies, ['Checkout cart', 'Checkout address']);
});
