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

function moduleFrom(file, mocks, env = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText, {
    exports,
    process: { env },
    console: { log() {}, error() {} },
    require: createRequire(file, mocks),
  });
  return exports;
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
      'Farmer details\nName: Ramesh Kumar\nVillage: Shankarpally\nLand: 5 acres',
      'Crop details\nPaddy: 3 acres\nCotton: 2 acres',
      'Requirements\nPaddy seeds: 50 kg\nDAP: 4 bags',
      'Required by: Next week',
    ].join('\n\n'),
  );
  assert.equal(formatFarmerAudioPreview(null), null);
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
      ChatSessionModel: { findActiveByPhoneNumberId: async () => null },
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

test('audio containing farmer details gets a structured preview and does not create farmer records', async () => {
  const savedMessages = [];
  const previews = [];
  const chatbotCalls = [];
  const details = {
    farmer_name: 'Ramesh Kumar',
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
    env: { WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED: 'true' },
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
            id: 'wamid.audio-preview',
            from: 'sender',
            type: 'audio',
            audio: { id: 'audio-media-id', mime_type: 'audio/ogg' },
          }],
        },
      }],
    }],
  });

  assert.deepEqual(
    JSON.parse(JSON.stringify(savedMessages[0].content.transcription.extracted_data)),
    details,
  );
  assert.equal(previews.length, 1);
  assert.equal(previews[0][2].type, 'text');
  assert.match(previews[0][2].text, /Name: Ramesh Kumar/);
  assert.match(previews[0][2].text, /Paddy seeds: 50 kg/);
  assert.doesNotMatch(previews[0][2].text, /mobile number/i);
  assert.equal(chatbotCalls.length, 0);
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
