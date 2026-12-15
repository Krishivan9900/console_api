const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const wabaSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  waba_id: { type: String, default: null, index: true },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Waba = mongoose.model('Waba', wabaSchema, 'waba_accounts');

class WabaModel extends MongooseBaseModel {
  constructor() {
    super(Waba);
  }

  async findByCompanyId(companyId) {
    return this.model.find({ company_id: companyId, deleted_at: null }).lean().exec();
  }

  async findByUserId(userId, companyId) {
    const conditions = [{ deleted_at: null }];
    const or = [];
    if (userId) or.push({ user_id: userId });
    if (companyId) or.push({ company_id: companyId });
    if (or.length) conditions.push({ $or: or });
    return this.model.find({ $and: conditions }).lean().exec();
  }

  async findByWabaId(wabaId) {
    return this.model.findOne({ waba_id: wabaId }).lean().exec();
  }

  async findByIdInternal(id) {
    return this.findById(id);
  }

  async findWABA(id) {
    return this.model.findOne({ id }).lean().exec();
  }
}

module.exports = new WabaModel();
module.exports.default = module.exports;
