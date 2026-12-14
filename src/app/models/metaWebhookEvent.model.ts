import { BaseModel } from '@surefy/models/base.model';

class MetaWebhookEventModel extends BaseModel {
  constructor() {
    super('meta_webhook_events');
  }

  async claim(eventKey: string, leaseExpiresAt: Date): Promise<boolean> {
    const result = await this.db.raw(
      `INSERT INTO meta_webhook_events
        (event_key, status, attempt_count, lease_expires_at, created_at, updated_at)
       VALUES (?, 'processing', 1, ?, NOW(), NOW())
       ON CONFLICT (event_key) DO UPDATE
         SET status = 'processing',
             attempt_count = meta_webhook_events.attempt_count + 1,
             lease_expires_at = EXCLUDED.lease_expires_at,
             processed_at = NULL,
             last_error = NULL,
             updated_at = NOW()
       WHERE meta_webhook_events.status = 'failed'
          OR meta_webhook_events.lease_expires_at <= NOW()
       RETURNING event_key`,
      [eventKey, leaseExpiresAt]
    );

    return result.rows.length > 0;
  }

  async markProcessed(eventKey: string): Promise<void> {
    const updated = await this.query()
      .where({ event_key: eventKey, status: 'processing' })
      .update({
        status: 'completed',
        processed_at: new Date(),
        lease_expires_at: null,
        last_error: null,
        updated_at: new Date(),
      });

    if (updated !== 1) {
      throw new Error('Webhook event processing claim was lost before completion.');
    }
  }

  async markFailed(eventKey: string, errorName: string): Promise<void> {
    await this.query()
      .where({ event_key: eventKey, status: 'processing' })
      .update({
        status: 'failed',
        lease_expires_at: null,
        last_error: errorName.slice(0, 120),
        updated_at: new Date(),
      });
  }
}

export default new MetaWebhookEventModel();
