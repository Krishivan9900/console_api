const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const campaignSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  name: { type: String, default: null },
  description: { type: String, default: null },
  status: { type: String, default: null, index: true },
  phone_number_id: { type: String, default: null },
  template_id: { type: String, default: null },
  scheduled_at: { type: Date, default: null },
  started_at: { type: Date, default: null },
  completed_at: { type: Date, default: null },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Campaign = mongoose.model('Campaign', campaignSchema, 'campaigns');

class CampaignModel extends MongooseBaseModel {
  constructor() {
    super(Campaign);
  }

  async createWithRecipients(data, recipients) {
    const session = await mongoose.startSession();
    try {
      let campaign;
      await session.withTransaction(async () => {
        campaign = await this.model.create([data], { session }).then(docs => docs[0].toObject());
        const BATCH_SIZE = 200;
        for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
          const batch = recipients.slice(i, i + BATCH_SIZE)
            .map(row => ({ ...row, campaign_id: campaign.id }));
          await this.model.db.collection('campaign_messages').insertMany(batch, { session });
        }
      });
      return campaign;
    } finally {
      await session.endSession();
    }
  }

  async findByCompany(userId, filters = {}) {
    const filter = { user_id: userId, deleted_at: null };
    if (filters.status) filter.status = filters.status;
    if (filters.phone_number_id) filter.phone_number_id = filters.phone_number_id;
    if (filters.search) {
      const escaped = String(filters.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      filter.$or = [{ name: pattern }, { description: pattern }];
    }
    return this.model.find(filter).sort({ created_at: -1 }).lean().exec();
  }

  async getUserCampaigns(userId) {
    return this.model.find({ user_id: userId }).lean().exec();
  }

  async updateStatus(campaignId, status, additionalData = {}) {
    const updateData = { status, ...additionalData };
    if (status === 'running' && !additionalData.started_at) {
      updateData.started_at = new Date();
    }
    if ((status === 'completed' || status === 'failed') && !additionalData.completed_at) {
      updateData.completed_at = new Date();
    }
    return this.update(campaignId, updateData);
  }

  async updateCounts(campaignId, counts) {
    return this.update(campaignId, counts);
  }

  async incrementCount(campaignId, field, amount = 1) {
    return this.model.findOneAndUpdate(
      { id: campaignId },
      { $inc: { [field]: amount } },
      { new: true },
    ).lean().exec();
  }

  async getScheduledCampaigns() {
    return this.model.find({
      status: 'scheduled',
      scheduled_at: { $lte: new Date() },
      deleted_at: null,
    }).lean().exec();
  }

  async getRunningCampaigns() {
    return this.model.find({ status: 'running', deleted_at: null }).lean().exec();
  }
}

module.exports = new CampaignModel();
module.exports.default = module.exports;
