const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const webhookSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  status: { type: String, default: null },
  events: { type: mongoose.Schema.Types.Mixed, default: null },
  deleted_at: { type: Date, default: null },
  last_triggered_at: { type: Date, default: null },
  last_success_at: { type: Date, default: null },
  last_failure_at: { type: Date, default: null },
  retry_count: { type: Number, default: 0 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Webhook = mongoose.model('Webhook', webhookSchema, 'webhooks');

class WebhookModel extends MongooseBaseModel {
  constructor() {
    super(Webhook);
  }

  async findByCompanyId(companyId) {
    return this.model.find({ company_id: companyId, deleted_at: null }).lean().exec();
  }

  async findActiveWebhooks(companyId, eventType) {
    const escaped = String(eventType).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.model.find({
      company_id: companyId,
      status: 'active',
      deleted_at: null,
      $or: [
        { events: eventType },
        { events: { $regex: `"${escaped}"` } },
      ],
    }).lean().exec();
  }

  async updateLastTriggered(id, success) {
    const updateData = { last_triggered_at: new Date(), updated_at: new Date() };
    if (success) {
      updateData.last_success_at = new Date();
      updateData.retry_count = 0;
    } else {
      updateData.last_failure_at = new Date();
    }
    return this.update(id, updateData);
  }
}

module.exports = new WebhookModel();
module.exports.default = module.exports;
