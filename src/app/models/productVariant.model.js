const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');
const { rankProductMatches, getDidYouMeanSuggestions, generateSearchSuggestions } = require('../services/productSearch.logic');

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

// Compound indexes for common search patterns
productVariantSchema.index({ catalog_id: 1, deleted_at: 1, meta_status: 1, source: 1 });
productVariantSchema.index({ catalog_id: 1, category: 1, deleted_at: 1 });
productVariantSchema.index({ catalog_id: 1, brand: 1, deleted_at: 1 });
productVariantSchema.index({ product_id: 1, deleted_at: 1 });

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

  async findByProductName(productName, catalog_id, filters = {}) {
    if (!productName?.trim() || !catalog_id) return [];
    const query = {
      catalog_id, deleted_at: null, source: 'marketplace', meta_status: 'synced',
    };
    // Add optional filters
    if (filters.category) query.category = filters.category;
    if (filters.sub_category) query.sub_category = filters.sub_category;
    if (filters.brand) query.brand = filters.brand;

    const candidates = await this.model.find(query)
      .select('retailer_id name description brand category sub_category size color product_id meta_status variant_id price')
      .lean().exec();
    console.log(`📦 Product search: "${productName}" in catalog "${catalog_id}" → ${candidates.length} candidates fetched`);
    if (candidates.length > 0 && candidates.length <= 10) {
      console.log(`📦 Sample product names: ${candidates.map(p => p.name).join(', ')}`);
    } else if (candidates.length > 10) {
      console.log(`📦 Sample product names (first 5): ${candidates.slice(0, 5).map(p => p.name).join(', ')}`);
    }
    const ranked = rankProductMatches(candidates, productName, undefined, filters);
    console.log(`📦 Ranked results: ${ranked.length} products (matching: ${ranked.filter(r => r.matchType === 'matching').length}, recommended: ${ranked.filter(r => r.matchType === 'recommended').length})`);
    return ranked.map(({ product, matchType }) => ({
      ...product, search_match_type: matchType,
    }));
  }

  async getSearchSuggestions(prefix, catalog_id, maxSuggestions = 5) {
    if (!prefix?.trim() || !catalog_id) return [];
    const candidates = await this.model.find({
      catalog_id, deleted_at: null, source: 'marketplace', meta_status: 'synced',
    })
      .select('name brand category')
      .lean().exec();
    return generateSearchSuggestions(candidates, prefix, maxSuggestions);
  }

  async getDidYouMeanSuggestions(searchTerm, catalog_id, maxSuggestions = 3) {
    if (!searchTerm?.trim() || !catalog_id) return [];
    const candidates = await this.model.find({
      catalog_id, deleted_at: null, source: 'marketplace', meta_status: 'synced',
    })
      .select('name')
      .lean().exec();
    return getDidYouMeanSuggestions(candidates, searchTerm, maxSuggestions);
  }
}

module.exports = new productVariantModel();
module.exports.default = module.exports;
