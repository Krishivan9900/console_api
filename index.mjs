
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

process.env.LAMBDA_MODE = 'true';

const serverlessExpressModule = require('@codegenie/serverless-express');
const serverlessExpress =
  serverlessExpressModule.default ?? serverlessExpressModule;

const initializeProxy = async () => {
  const { default: createBaseApp } = require('./dist/library/surefy/src/server.js');
  const { default: ApiRoute } = require('./dist/src/routes/api.route.js');

  const app = await createBaseApp([
    { basePath: '/v1', route: ApiRoute },
  ]);

  return serverlessExpress({ app });
};

let proxyPromise;

export const handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;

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
      payload => messageController.processWebhookPayload(payload)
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
