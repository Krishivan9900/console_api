import serverless from 'serverless-http';
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import { initializeEnvironment } from './bootstrap';
import { withTemporaryFiles } from '../runtime/temporaryFiles';

let application: Promise<ReturnType<typeof serverless>> | undefined;

export async function handler(event: APIGatewayProxyEventV2, context: Context) {
  context.callbackWaitsForEmptyEventLoop = false;
  await initializeEnvironment();
  if (!application) application = import('../app').then(({ default: createApp }) => serverless(createApp(), {
    binary: ['image/*', 'audio/*', 'video/*', 'application/pdf', 'application/octet-stream',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'],
  })).catch(error => { application = undefined; throw error; });
  const app = await application;
  return withTemporaryFiles(() => app(event, context));
}
