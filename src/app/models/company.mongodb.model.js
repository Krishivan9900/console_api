const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');
const { connectMongo, getCollectionModel } = require('../../database/mongo.database');

const companySchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  email: { type: String, default: null, index: true },
  api_key: { type: String, default: null, index: true },
  status: { type: String, default: null },
  credit_balance: { type: Number, default: 0 },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Company = mongoose.model('Company', companySchema, 'companies');

class CompanyModel extends MongooseBaseModel {
  constructor() {
    super(Company);
  }

  async findByApiKey(apiKey) {
    return this.findOne({ api_key: apiKey, status: 'active' });
  }

  async findByEmail(email) {
    return this.findOne({ email });
  }

  async updateCreditBalance(companyId, amount) {
    await connectMongo();
    return this.model.findOneAndUpdate(
      { id: companyId },
      { $inc: { credit_balance: amount }, $set: { updated_at: new Date() } },
      { new: true },
    ).select('-_id -__v').lean().exec();
  }

  async getUserStats(userId) {
    await connectMongo();
    const count = async (collection, conditions = {}) =>
      getCollectionModel(collection).countDocuments(conditions).exec();
    const stats = {
      campaigns_count: await count('campaigns', { user_id: userId }),
      contacts_count: await count('contacts', { user_id: userId }),
      contact_lists_count: await count('contact_lists', { user_id: userId }),
      sent_count: await count('messages', { user_id: userId, status: 'sent' }),
      failed_count: await count('messages', { user_id: userId, status: 'failed' }),
      delivered_count: await count('messages', { user_id: userId, status: 'delivered' }),
      message_template_count: await count('messages', { user_id: userId, type: 'template' }),
      templates_count: await count('templates', { user_id: userId }),
    };
    const distinct = await getCollectionModel('messages')
      .distinct('to_phone', { user_id: userId }).exec();
    stats.unique_contacts_count = distinct.length;
    stats.total_messages = (stats.sent_count || 0) + (stats.failed_count || 0) + (stats.delivered_count || 0);
    return stats;
  }

  async getDashboardStats(companyId, userId, role) {
    const isSuperAdmin = role === 'superadmin';
    if (!isSuperAdmin && !companyId) {
      throw new Error('company_id is required for non-superadmin users');
    }

    await connectMongo();
    const legacyCompanyFilter = isSuperAdmin ? {} : { company_id: companyId };
    const legacyUserFilter = isSuperAdmin ? {} : { user_id: userId };
    const count = async (collection, conditions = {}) =>
      getCollectionModel(collection).countDocuments(conditions).exec();
    const stats = {
      campaigns_count: await count('campaigns', legacyCompanyFilter),
      chatbot_count: await count('chat_bot', legacyUserFilter),
      contacts_count: await count('contacts', legacyCompanyFilter),
      contact_lists_count: await count('contact_lists', legacyCompanyFilter),
      users_count: await count('users', legacyCompanyFilter),
      contact_tags_count: await count('contact_tags', legacyCompanyFilter),
      sent_count: await count('messages', { ...legacyCompanyFilter, status: 'sent' }),
      failed_count: await count('messages', { ...legacyCompanyFilter, status: 'failed' }),
      delivered_count: await count('messages', { ...legacyCompanyFilter, status: 'delivered' }),
      message_template_count: await count('messages', { ...legacyCompanyFilter, type: 'template' }),
      templates_count: await count('templates', legacyCompanyFilter),
    };
    const distinct = await getCollectionModel('messages')
      .distinct('to_phone', legacyCompanyFilter).exec();
    stats.unique_contacts_count = distinct.length;
    stats.total_messages = (stats.sent_count || 0) + (stats.failed_count || 0) + (stats.delivered_count || 0);
    return stats;
  }
}

module.exports = new CompanyModel();
module.exports.default = module.exports;
