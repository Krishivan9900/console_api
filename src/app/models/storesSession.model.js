const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const storedSessionSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  phone_number: { type: String, default: null, index: true },
  status: { type: String, default: null },
  data: { type: mongoose.Schema.Types.Mixed, default: null },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const StoredSession = mongoose.model('StoredSession', storedSessionSchema, 'stored_session_data');

class storedSessionModel extends MongooseBaseModel {
  constructor() {
    super(StoredSession);
  }

  async findByPhoneNumber(phone_number) {
    return this.model.findOne({ phone_number }).lean().exec();
  }

  async getSessionsByCompanyId(company_id, filters) {
    const page = Number(filters.page) || 1;
    const limit = Number(filters.limit) || 10;
    const offset = (page - 1) * limit;
    const filter = { company_id, deleted_at: null };
    if (filters.status) filter.status = filters.status;
    if (filters.phone_number) filter.phone_number = filters.phone_number;
    if (filters.search) {
      const escaped = String(filters.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      filter.$or = [
        { phone_number: pattern },
        { 'data.name': pattern },
        { 'data.address': pattern },
        { 'data.complaint': pattern },
      ];
    }
    const [count, data] = await Promise.all([
      this.model.countDocuments(filter).exec(),
      this.model.find(filter).sort({ created_at: -1 }).skip(offset).limit(limit).lean().exec(),
    ]);
    return {
      data,
      pagination: {
        page,
        limit,
        total: Number(count),
        totalPages: Math.ceil(Number(count) / limit),
      },
    };
  }
}

module.exports = new storedSessionModel();
module.exports.default = module.exports;
