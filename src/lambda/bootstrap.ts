import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import axios from 'axios';

const secrets = new SecretsManagerClient({ maxAttempts: 3 });
let initialized: Promise<void> | undefined;

export function initializeEnvironment(): Promise<void> {
  if (!initialized) initialized = loadEnvironment().catch(error => {
    initialized = undefined;
    throw error;
  });
  return initialized;
}

async function loadEnvironment() {
  // Lambda cannot keep BullMQ workers or post-response work running between
  // invocations. Select SQS before importing any application/queue modules.
  if (process.env.QUEUE_BACKEND && process.env.QUEUE_BACKEND !== 'sqs') {
    throw new Error('Lambda requires QUEUE_BACKEND=sqs; deploy the queues and worker from template.json');
  }
  process.env.QUEUE_BACKEND = 'sqs';

  if (process.env.APP_SECRET_ARN) {
    const response = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.APP_SECRET_ARN }));
    const values = JSON.parse(response.SecretString || '{}');
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('App secret must be a JSON object');
    for (const [key, value] of Object.entries(values)) {
      if (typeof value !== 'string') throw new Error('App secret values must be strings: ' + key);
      // Infrastructure configuration and AWS credentials take precedence.
      if (!/^(AWS_|LAMBDA_|NODE_OPTIONS$)/.test(key) && process.env[key] === undefined) process.env[key] = value;
    }
  }
  for (const key of ['DATABASE_URL', 'JWT_SECRET', 'FIREBASE_PROJECT_ID', 'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'FIREBASE_BUCKET']) {
    if (!process.env[key]) throw new Error('Missing required configuration: ' + key);
  }
  const missingQueueSettings = [
    'JOB_STATE_TABLE', 'JOB_PAYLOAD_BUCKET', 'WEBHOOK_QUEUE_URL',
    'CONTACT_IMPORT_QUEUE_URL', 'CAMPAIGN_QUEUE_URL', 'BULK_MESSAGE_QUEUE_URL',
  ].filter(key => !process.env[key]);
  if (missingQueueSettings.length) {
    throw new Error('Missing Lambda queue configuration: ' + missingQueueSettings.join(', ')
      + '. Deploy template.json to configure SQS, S3, DynamoDB and the worker.');
  }
  axios.defaults.timeout = 15000;
}
