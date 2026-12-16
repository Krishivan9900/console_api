const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');
const { rankProductMatches } = require('../services/productSearch.logic');

const productVariantSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  user_id: { type: String, default: null, index: true },
  catalog_id: { type: String, default: null, index: true },
  product_group_id: { type: String, default: null, index: true },
  retailer_id: { type: String, default: null, index: true },
  product_id: { type: String, default: null },
  variant_id: { type: String, default: null },
  name: { type: String, default: null },
  description: { type: String, default: null },
  brand: { type: String, default: null },
  category: { type: String, default: null },
  sub_category: { type: String, default: null },
  size: { type: String, default: null },
  color: { type: String, default: null },
  meta_status: { type: String, default: null },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ProductVariant = mongoose.model('ProductVariant', productVariantSchema, 'product_variants');

class productVariantModel extends MongooseBaseModel {
  constructor() {
    super(ProductVariant);
  }

  async getGroupVariants(groupId) {
    return this.model.find({ product_group_id: groupId, deleted_at: null })
      .sort({ created_at: -1 }).lean().exec();
  }

  async findByRetailerId(retailer_id, catalog_id) {
    const scope = catalog_id ? { catalog_id, source: 'marketplace', meta_status: 'synced' } : {};
    return this.model.findOne({ retailer_id, deleted_at: null, ...scope }).lean().exec();
  }

  async findByCategory(category, catalog_id) {
    return this.model.find({ catalog_id, category, deleted_at: null }).lean().exec();
  }

  async findByProductId(product_id) {
    return this.model.findOne({ product_id, deleted_at: null }).lean().exec();
  }

  async findByVariantId(variant_id, catalog_id) {
    const filter = { variant_id, deleted_at: null };
    if (catalog_id) filter.catalog_id = catalog_id;
    return this.model.findOne(filter).lean().exec();
  }

  async findByProductName(productName, catalog_id) {
    if (!productName?.trim() || !catalog_id) return [];
    const candidates = await this.model.find({
      catalog_id, deleted_at: null, source: 'marketplace', meta_status: { $in: ['synced', 'image_required'] },
    })
      .select('retailer_id price name description brand category sub_category size color product_id meta_status')
      .lean().exec();
    return rankProductMatches(candidates, productName).map(({ product, matchType }) => ({
      ...product, search_match_type: matchType,
    }));
  }
}

module.exports = new productVariantModel();
module.exports.default = module.exports;
