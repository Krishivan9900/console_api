const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const productGroupSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  user_id: { type: String, default: null, index: true },
  catalog_id: { type: String, default: null, index: true },
  categories: { type: mongoose.Schema.Types.Mixed, default: null },
  product_group_id: { type: String, default: null },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ProductGroup = mongoose.model('ProductGroup', productGroupSchema, 'product_groups');

class productGroupModel extends MongooseBaseModel {
  constructor() {
    super(ProductGroup);
  }

  async getCatalogGroups(company_id, user_id) {
    return this.model.find({ company_id, deleted_at: null })
      .sort({ created_at: -1 }).lean().exec();
  }

  async getGroupVariants(company_id, user_id, groupId) {
    return this.model.find({ company_id, product_group_id: groupId, deleted_at: null })
      .sort({ created_at: -1 }).lean().exec();
  }

  async findGroupByCategory(category, catalog_id) {
    const escaped = String(category).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.model.findOne({
      $or: [
        { categories: category },
        { categories: { $regex: `"${escaped}"` } },
        { catalog_id },
      ],
    }).lean().exec();
  }
}

module.exports = new productGroupModel();
module.exports.default = module.exports;
