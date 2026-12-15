const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const creditTransactionSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  type: { type: String, default: null, index: true },
  amount: { type: Number, default: 0 },
  reference_type: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const CreditTransaction = mongoose.model('CreditTransaction', creditTransactionSchema, 'credit_transactions');

class CreditTransactionModel extends MongooseBaseModel {
  constructor() {
    super(CreditTransaction);
  }

  async findByCompanyId(companyId, limit = 100) {
    return this.model.find({ company_id: companyId })
      .sort({ created_at: -1 }).limit(limit).lean().exec();
  }

  async getTotalCredits(companyId) {
    const [result] = await this.model.aggregate([
      { $match: { company_id: companyId, type: 'credit' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]).exec();
    return parseFloat(result?.total || 0);
  }

  async getTotalDebits(companyId) {
    const [result] = await this.model.aggregate([
      { $match: { company_id: companyId, type: 'debit' } },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]).exec();
    return parseFloat(result?.total || 0);
  }

  async getBalance(companyId) {
    const credits = await this.getTotalCredits(companyId);
    const debits = await this.getTotalDebits(companyId);
    return credits - debits;
  }

  async createTransaction(data) {
    return this.create(data);
  }

  async findByCompany(companyId, filters = {}) {
    const filter = { company_id: companyId };
    if (filters.type) filter.type = filters.type;
    if (filters.reference_type) filter.reference_type = filters.reference_type;
    if (filters.start_date || filters.end_date) {
      filter.created_at = {};
      if (filters.start_date) filter.created_at.$gte = filters.start_date;
      if (filters.end_date) filter.created_at.$lte = filters.end_date;
    }
    return this.model.find(filter).sort({ created_at: -1 }).lean().exec();
  }

  async getTransactionStats(companyId, period = 'month') {
    const now = new Date();
    let startDate;
    switch (period) {
      case 'day':
        startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        break;
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        break;
      case 'year':
        startDate = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);
        break;
    }
    return this.model.aggregate([
      { $match: { company_id: companyId, created_at: { $gte: startDate } } },
      { $group: { _id: '$type', total: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]).exec();
  }
}

module.exports = new CreditTransactionModel();
module.exports.default = module.exports;
