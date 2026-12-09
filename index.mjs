import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

process.env.LAMBDA_MODE = 'true';

const serverlessExpressModule = require('@codegenie/serverless-express');
const serverlessExpress =
  serverlessExpressModule.default ?? serverlessExpressModule;

const { default: createBaseApp } = require('./dist/library/surefy/src/server.js');
const { default: ApiRoute } = require('./dist/src/routes/api.route.js');

const appPromise = createBaseApp([{ basePath: '/v1', route: ApiRoute }]);
const proxyPromise = appPromise.then((app) => serverlessExpress({ app }));

export const handler = async (event, context) => {
  const proxy = await proxyPromise;
  return proxy(event, context);
};
