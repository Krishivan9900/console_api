import { createHash } from 'node:crypto';
import { createQueue } from './factory';

const queue = createQueue<any>('meta-webhook', { attempts: 5 });

/** Split deliveries so one message/status is bounded by one worker invocation. */
export async function enqueueWebhook(payload: any) {
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue;
      const value = change.value;
      for (const [field, items] of [['statuses', value.statuses || []], ['messages', value.messages || []]] as const) {
        for (const item of items) {
          const data = { entry: [{ ...entry, changes: [{ ...change, value: {
            ...value, messages: [], statuses: [], [field]: [item],
          } }] }] };
          const identity = JSON.stringify([value.metadata?.phone_number_id, field, item.id, item.status, item.timestamp]);
          await queue.add('meta-webhook', data, { jobId: createHash('sha256').update(identity).digest('hex') });
        }
      }
    }
  }
}
