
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

let proxyPromise = initializeProxy();

export const handler = async (event, context) => {
  const initialization = proxyPromise || (proxyPromise = initializeProxy());
  let proxy;

  try {
    proxy = await initialization;
  } catch (error) {
    if (proxyPromise === initialization) {
      proxyPromise = undefined;
    }
    throw error;
  }

  return proxy(event, context);
};
