
import { createRequire } from 'node:module';
import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';

const require = createRequire(import.meta.url);
const secretsManager = new SecretsManagerClient({});

process.env.LAMBDA_MODE = 'true';

const serverlessExpressModule = require('@codegenie/serverless-express');
const serverlessExpress =
  serverlessExpressModule.default ?? serverlessExpressModule;

let configPromise;

const loadAppConfig = () => {
  configPromise ||= (async () => {
    const secretArn = process.env.APP_CONFIG_SECRET_ARN;
    if (!secretArn) {
      console.warn('APP_CONFIG_SECRET_ARN not set; using Lambda environment variables directly.');
      return;
    }

    const secret = await secretsManager.send(
      new GetSecretValueCommand({ SecretId: secretArn })
    );
    if (!secret.SecretString) {
      throw new Error('The Lambda application secret must contain a JSON string.');
    }

    const configuration = JSON.parse(secret.SecretString);
    if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration)) {
      throw new Error('The Lambda application secret must be a JSON object of string values.');
    }

    for (const [key, value] of Object.entries(configuration)) {
      if (!/^[A-Z][A-Z0-9_]*$/.test(key) || typeof value !== 'string') {
        throw new Error(`Invalid Lambda application secret entry: ${key}`);
      }
      if (['APP_CONFIG_SECRET_ARN', 'LAMBDA_MODE', 'UPLOADS_BUCKET'].includes(key)) {
        continue;
      }
      process.env[key] = value;
    }
  })();

  return configPromise;
};

// Lambda function URLs must carry spreadsheet bytes as base64 to avoid
// decoding ZIP entries as UTF-8. Retain image support and normal JSON output.
export const createHttpProxy = app => serverlessExpress({
  app,
  binarySettings: {
    contentTypes: ['image/*', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
});

const initializeProxy = async () => {
  const { default: createBaseApp } = require('./dist/library/surefy/src/server.js');
  const { default: ApiRoute } = require('./dist/src/routes/api.route.js');

  const app = await createBaseApp([
    { basePath: '/v1', route: ApiRoute },
  ]);

  return createHttpProxy(app);
};

let proxyPromise;

export const handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;

  await loadAppConfig();

  if (
    Array.isArray(event?.Records) &&
    event.Records.length > 0 &&
    event.Records.every(record => record.eventSource === 'aws:sqs')
  ) {
    const { default: messageController } = require(
      './dist/src/app/http/controllers/message.controller.js'
    );
    const { processMetaWebhookRecords } = require(
      './dist/src/app/services/metaWebhookQueue.service.js'
    );
    return processMetaWebhookRecords(
      event.Records,
      (payload, attempt) => payload?.kind === 'whatsapp-lead-import'
        ? require('./dist/src/app/services/whatsappLeadImport.service.js')
            .processUpload(payload.jobId, attempt, () => context.getRemainingTimeInMillis())
        : messageController.processWebhookPayload(payload)
    );
  }

  const initialization = proxyPromise || (proxyPromise = initializeProxy());
  let proxy;
  try {
    proxy = await initialization;
  } catch (error) {
    if (proxyPromise === initialization) proxyPromise = undefined;
    throw error;
  }
  return proxy(event, context);
};
