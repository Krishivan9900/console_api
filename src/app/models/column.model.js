const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const columnSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  user_id: { type: String, default: null, index: true },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Column = mongoose.model('Column', columnSchema, 'columns');

class ColumnModel extends MongooseBaseModel {
  constructor() {
    super(Column);
  }

  async findByCompany(companyId) {
    return this.model.find({ company_id: companyId, deleted_at: null })
      .sort({ created_at: 1 }).lean().exec();
  }

  async findByUser(userId) {
    return this.model.find({ user_id: userId, deleted_at: null })
      .sort({ created_at: 1 }).lean().exec();
  }
}

module.exports = new ColumnModel();
module.exports.default = module.exports;
