const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const templateSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  waba_id: { type: String, default: null, index: true },
  name: { type: String, default: null },
  language: { type: String, default: null },
  status: { type: String, default: null },
  category: { type: String, default: null },
  deleted_at: { type: Date, default: null },
  synced_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Template = mongoose.model('Template', templateSchema, 'templates');

class TemplateModel extends MongooseBaseModel {
  constructor() {
    super(Template);
  }

  async findByCompanyId(userId, companyId, filters = {}) {
    const query = this.model.find({
      $or: [
        { user_id: userId, deleted_at: null },
        { company_id: companyId },
      ],
    });
    if (filters.status) query.where({ status: filters.status });
    if (filters.category) query.where({ category: filters.category });
    return query.lean().exec();
  }

  async findByWabaId(wabaId) {
    return this.model.find({ waba_id: wabaId, deleted_at: null }).lean().exec();
  }

  async findByNameAndLanguage(userId, name, language) {
    return this.model.findOne({ user_id: userId, name, language, deleted_at: null }).lean().exec();
  }

  async findByTemplateId(templateId) {
    const id = String(templateId);
    return this.model.findOne({
      $or: [
        { template_id: id },
        { 'meta_data.id': id },
      ],
      deleted_at: null,
    }).lean().exec();
  }

  async updateSyncTimestamp(id) {
    return this.update(id, { synced_at: new Date() });
  }
}

module.exports = new TemplateModel();
module.exports.default = module.exports;
