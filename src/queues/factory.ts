import type { JobsOptions } from 'bullmq';

export interface JobStatus {
  id?: string;
  progress?: number | object;
  getState(): Promise<string>;
}
export interface JobQueue<T> {
  add(name: string, data: T, options?: JobsOptions & { restart?: boolean }): Promise<JobStatus>;
  getJob(id: string): Promise<JobStatus | undefined>;
  on(event: string, callback: (error: Error) => void): unknown;
}

export function createQueue<T>(name: string, defaultJobOptions: JobsOptions): JobQueue<T> {
  if (process.env.QUEUE_BACKEND === 'sqs') {
    const { SqsJobQueue } = require('./sqs.queue');
    return new SqsJobQueue(name);
  }
  if (process.env.AWS_LAMBDA_FUNCTION_NAME) {
    throw new Error('Lambda queues require QUEUE_BACKEND=sqs; initialize the Lambda environment before importing the app');
  }
  const { Queue } = require('bullmq');
  const { redisConnection } = require('@surefy/config/redis.config');
  return new Queue(name, { connection: redisConnection, defaultJobOptions });
}
