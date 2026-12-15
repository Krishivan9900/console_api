const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const phoneNumberSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  waba_id: { type: String, default: null, index: true },
  phone_number_id: { type: String, default: null, index: true },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const PhoneNumber = mongoose.model('PhoneNumber', phoneNumberSchema, 'phone_numbers');

class PhoneNumberModel extends MongooseBaseModel {
  constructor() {
    super(PhoneNumber);
  }

  async findByCompanyId(companyId) {
    return this.model.find({ company_id: companyId, deleted_at: null }).lean().exec();
  }

  async findByUserId(userId, companyId) {
    const or = [];
    if (userId) or.push({ user_id: userId });
    if (companyId) or.push({ company_id: companyId });
    const filter = { deleted_at: null };
    if (or.length) filter.$or = or;
    return this.model.find(filter).lean().exec();
  }

  async findByPhoneNumberId(phoneNumberId) {
    const isUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(phoneNumberId);
    const or = [{ phone_number_id: phoneNumberId }];
    if (isUuid) or.push({ id: phoneNumberId });
    return this.model.findOne({ $or: or, deleted_at: null }).lean().exec();
  }

  async findByPhoneId(phoneNumberId) {
    return this.model.findOne({ id: phoneNumberId }).lean().exec();
  }

  async findByWabaId(wabaId) {
    return this.model.find({ waba_id: wabaId, deleted_at: null }).lean().exec();
  }
}

module.exports = new PhoneNumberModel();
module.exports.default = module.exports;
