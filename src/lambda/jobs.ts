import type { Context, SQSEvent, SQSBatchResponse } from 'aws-lambda';
import { initializeEnvironment } from './bootstrap';
import { withTemporaryFiles } from '../runtime/temporaryFiles';
import { ContinueJob, BackgroundJob } from '../queues/types';
import { readJob, updateJob, loadJobData, continueJob, publishJob, QueueEnvelope } from '../queues/sqs.queue';

async function processRecord(body: string, receiveCount: number, context: Context) {
  const envelope: QueueEnvelope = JSON.parse(body);
  const state = await readJob(envelope.queue, envelope.id);
  if (!state) throw new Error('Job state is missing');
  if (state.status === 'completed') return;
  if (state.token !== envelope.token) {
    if (state.status === 'pending-send') await publishJob(state);
    return;
  }
  await updateJob(state.queue, state.id, { status: 'active' });
  const job: BackgroundJob<any> = {
    id: state.id, data: undefined, opts: { attempts: 5 }, attemptsMade: receiveCount - 1,
    checkpoint: state.checkpoint,
    saveCheckpoint: async checkpoint => {
      await updateJob(state.queue, state.id, { checkpoint });
      job.checkpoint = checkpoint;
    },
    updateProgress: progress => updateJob(state.queue, state.id, { progress }),
    shouldYield: () => context.getRemainingTimeInMillis() < 180000,
  };
  try {
    job.data = await loadJobData(state);
    switch (state.queue) {
      case 'contact-import':
        await (await import('../queues/processors/contactImport.processor')).processExcelImport(job); break;
      case 'campaign-execution':
        await (await import('../queues/processors/campaignExecution.processor')).processCampaignExecution(job); break;
      case 'bulk-message-send':
        await (await import('../queues/processors/bulkMessageSend.processor')).processBulkMessageSend(job); break;
      case 'meta-webhook':
        await (await import('../app/http/controllers/message.controller')).default.processWebhookPayload(job.data); break;
      default: throw new Error('Unsupported job queue');
    }
    await updateJob(state.queue, state.id, { status: 'completed', progress: 100 });
  } catch (error) {
    if (error instanceof ContinueJob) { await continueJob(state); return; }
    await updateJob(state.queue, state.id, { status: receiveCount >= 5 ? 'failed' : 'waiting' });
    throw error;
  }
}

export async function handler(event: SQSEvent, context: Context): Promise<SQSBatchResponse> {
  context.callbackWaitsForEmptyEventLoop = false;
  await initializeEnvironment();
  const batchItemFailures: SQSBatchResponse['batchItemFailures'] = [];
  for (let index = 0; index < event.Records.length; index++) {
    const record = event.Records[index];
    try {
      await withTemporaryFiles(() => processRecord(record.body, Number(record.attributes.ApproximateReceiveCount || 1), context));
    } catch (error: any) {
      console.error('Background job failed', { messageId: record.messageId, error: error?.message });
      // FIFO ordering: do not process any later records after a failed record.
      batchItemFailures.push(...event.Records.slice(index).map(item => ({ itemIdentifier: item.messageId })));
      break;
    }
  }
  return { batchItemFailures };
}
