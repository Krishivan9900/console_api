const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const webhookLogSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  webhook_id: { type: String, default: null, index: true },
  status: { type: String, default: null, index: true },
  attempt_count: { type: Number, default: 0 },
  sent_at: { type: Date, default: null },
  response_status_code: { type: Number, default: null },
  response_body: { type: mongoose.Schema.Types.Mixed, default: null },
  duration_ms: { type: Number, default: null },
  error_message: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const WebhookLog = mongoose.model('WebhookLog', webhookLogSchema, 'webhook_logs');

class WebhookLogModel extends MongooseBaseModel {
  constructor() {
    super(WebhookLog);
  }

  async findByWebhookId(webhookId, limit = 100) {
    return this.model.find({ webhook_id: webhookId })
      .sort({ created_at: -1 }).limit(limit).lean().exec();
  }

  async findPendingLogs(limit = 100) {
    return this.model.find({ status: { $in: ['pending', 'retry'] } })
      .sort({ created_at: 1 }).limit(limit).lean().exec();
  }

  async updateAttempt(id, status, responseData = {}) {
    const updateData = { status, updated_at: new Date() };
    if (status === 'success' || status === 'failed') {
      updateData.sent_at = new Date();
      updateData.response_status_code = responseData.statusCode;
      updateData.response_body = responseData.body;
      updateData.duration_ms = responseData.duration;
      if (status === 'failed') {
        updateData.error_message = responseData.error;
      }
    }
    const doc = await this.model.findOneAndUpdate(
      { id },
      { $set: updateData, $inc: { attempt_count: 1 } },
      { new: true },
    ).lean().exec();
    return doc;
  }
}

module.exports = new WebhookLogModel();
module.exports.default = module.exports;
