import { randomUUID, createHash } from 'node:crypto';
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { JobQueue, JobStatus } from './factory';
import type { JobsOptions } from 'bullmq';

const sqs = new SQSClient({ maxAttempts: 3 });
const s3 = new S3Client({ maxAttempts: 3 });
const stateStore = DynamoDBDocumentClient.from(new DynamoDBClient({ maxAttempts: 3 }), {
  marshallOptions: { removeUndefinedValues: true },
});
const queueVariables: Record<string, string> = {
  'contact-import': 'CONTACT_IMPORT_QUEUE_URL',
  'campaign-execution': 'CAMPAIGN_QUEUE_URL',
  'bulk-message-send': 'BULK_MESSAGE_QUEUE_URL',
  'meta-webhook': 'WEBHOOK_QUEUE_URL',
};

export interface QueueEnvelope { queue: string; id: string; token: string }
export interface JobState extends QueueEnvelope {
  pk: string;
  name: string;
  payloadKey: string;
  status: 'pending-send' | 'waiting' | 'active' | 'completed' | 'failed';
  progress: number;
  checkpoint: Record<string, any>;
  expiresAt: number;
}
export const jobKey = (queue: string, id: string) => queue + ':' + id;
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');

function required(key: string) {
  const value = process.env[key];
  if (!value) throw new Error('Missing queue configuration: ' + key);
  return value;
}

export async function readJob(queue: string, id: string): Promise<JobState | undefined> {
  const result = await stateStore.send(new GetCommand({
    TableName: required('JOB_STATE_TABLE'), Key: { pk: jobKey(queue, id) }, ConsistentRead: true,
  }));
  return result.Item as JobState | undefined;
}

export async function updateJob(queue: string, id: string, changes: Partial<JobState>) {
  const entries = Object.entries(changes);
  await stateStore.send(new UpdateCommand({
    TableName: required('JOB_STATE_TABLE'), Key: { pk: jobKey(queue, id) },
    UpdateExpression: 'SET ' + entries.map((_, i) => '#k' + i + ' = :v' + i).join(', '),
    ExpressionAttributeNames: Object.fromEntries(entries.map(([key], i) => ['#k' + i, key])),
    ExpressionAttributeValues: Object.fromEntries(entries.map(([, value], i) => [':v' + i, value])),
    ConditionExpression: 'attribute_exists(pk)',
  }));
}

export async function publishJob(state: JobState) {
  const variable = queueVariables[state.queue];
  if (!variable) throw new Error('Unknown job queue');
  await sqs.send(new SendMessageCommand({
    QueueUrl: required(variable),
    MessageBody: JSON.stringify({ queue: state.queue, id: state.id, token: state.token }),
    // Serial delivery per queue preserves campaign and chatbot ordering.
    MessageGroupId: state.queue,
    MessageDeduplicationId: digest(jobKey(state.queue, state.id) + ':' + state.token),
  }));
  try {
    await stateStore.send(new UpdateCommand({
      TableName: required('JOB_STATE_TABLE'), Key: { pk: state.pk },
      UpdateExpression: 'SET #status = :waiting',
      ConditionExpression: '#status = :pending AND #token = :token',
      ExpressionAttributeNames: { '#status': 'status', '#token': 'token' },
      ExpressionAttributeValues: { ':waiting': 'waiting', ':pending': 'pending-send', ':token': state.token },
    }));
  } catch (error: any) {
    // A consumer or another producer may already have advanced this job.
    if (error.name !== 'ConditionalCheckFailedException') throw error;
  }
}

export async function loadJobData<T>(state: JobState): Promise<T> {
  const response = await s3.send(new GetObjectCommand({ Bucket: required('JOB_PAYLOAD_BUCKET'), Key: state.payloadKey }));
  if (!response.Body) throw new Error('Job payload is missing');
  return JSON.parse(await response.Body.transformToString()) as T;
}

export async function continueJob(state: JobState) {
  const token = randomUUID();
  // Persist the send intent first. A retry of the old SQS record repairs a failed send.
  await updateJob(state.queue, state.id, { token, status: 'pending-send' });
  await publishJob({ ...state, token, status: 'pending-send' });
}

export class SqsJobQueue<T> implements JobQueue<T> {
  constructor(private readonly name: string) {}
  on() { return this; }

  async add(name: string, data: T, options: JobsOptions & { restart?: boolean } = {}): Promise<JobStatus> {
    const id = options.jobId || randomUUID();
    let state = await readJob(this.name, id);
    if (state && options.restart && ['completed', 'failed'].includes(state.status)) {
      const changes: Partial<JobState> = { token: randomUUID(), status: 'pending-send', checkpoint: {}, progress: 0 };
      await updateJob(this.name, id, changes);
      state = { ...state, ...changes };
    }
    if (!state) {
      const token = randomUUID();
      const payloadKey = 'jobs/' + digest(jobKey(this.name, id)) + '/' + token + '.json';
      // Payloads (including spreadsheets) live in S3, never inside an SQS message.
      await s3.send(new PutObjectCommand({
        Bucket: required('JOB_PAYLOAD_BUCKET'), Key: payloadKey,
        Body: JSON.stringify(data), ContentType: 'application/json', ServerSideEncryption: 'AES256',
      }));
      state = { pk: jobKey(this.name, id), queue: this.name, id, name, token, payloadKey,
        status: 'pending-send', progress: 0, checkpoint: {}, expiresAt: Math.floor(Date.now() / 1000) + 30 * 86400 };
      try {
        await stateStore.send(new PutCommand({
          TableName: required('JOB_STATE_TABLE'), Item: state, ConditionExpression: 'attribute_not_exists(pk)',
        }));
      } catch (error: any) {
        if (error.name !== 'ConditionalCheckFailedException') throw error;
        state = await readJob(this.name, id);
        if (!state) throw error;
      }
    }
    if (state.status === 'pending-send') await publishJob(state);
    return { id, getState: async () => (await readJob(this.name, id))?.status || 'unknown' };
  }

  async getJob(id: string): Promise<JobStatus | undefined> {
    const state = await readJob(this.name, id);
    return state ? { id, progress: state.progress, getState: async () => state.status } : undefined;
  }
}
