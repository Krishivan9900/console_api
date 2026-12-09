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

const proxyPromise = (async () => {
  const secretArn = process.env.APP_CONFIG_SECRET_ARN;
  if (!secretArn) {
    throw new Error('APP_CONFIG_SECRET_ARN must be configured for Lambda.');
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
      throw new Error(`The Lambda application secret cannot set ${key}.`);
    }
    process.env[key] = value;
  }

  const { default: createBaseApp } = require('./dist/library/surefy/src/server.js');
  const { default: ApiRoute } = require('./dist/src/routes/api.route.js');
  const app = await createBaseApp([{ basePath: '/v1', route: ApiRoute }]);
  return serverlessExpress({ app });
})();

export const handler = async (event, context) => {
  const proxy = await proxyPromise;
  return proxy(event, context);
};

