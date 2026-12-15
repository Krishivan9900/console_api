const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const contactTagSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  name: { type: String, default: null },
  contact_count: { type: Number, default: 0 },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ContactTag = mongoose.model('ContactTag', contactTagSchema, 'contact_tags');

class ContactTagModel extends MongooseBaseModel {
  constructor() {
    super(ContactTag);
  }

  async findByCompany(companyId) {
    return this.model.find({ company_id: companyId, deleted_at: null })
      .sort({ name: 1 }).lean().exec();
  }

  async findByName(userId, name) {
    return this.model.findOne({ user_id: userId, name, deleted_at: null }).lean().exec();
  }

  async incrementContactCount(tagId, amount = 1) {
    return this.model.findOneAndUpdate(
      { id: tagId },
      { $inc: { contact_count: amount } },
      { new: true },
    ).lean().exec();
  }

  async decrementContactCount(tagId, amount = 1) {
    return this.model.findOneAndUpdate(
      { id: tagId },
      { $inc: { contact_count: -amount } },
      { new: true },
    ).lean().exec();
  }

  async updateContactCount(tagId) {
    const count = await this.model.db.collection('contact_tag_relations')
      .countDocuments({ tag_id: tagId });
    return this.update(tagId, { contact_count: Number(count) || 0 });
  }

  async findByIds(tagIds) {
    return this.model.find({ id: { $in: tagIds } }).lean().exec();
  }

  async findByUser(userId) {
    return this.model.find({ user_id: userId, deleted_at: null })
      .sort({ name: 1 }).lean().exec();
  }

  async bulkAddTags(userId, contactId, tagIds) {
    const relations = tagIds.map((tagId) => ({
      user_id: userId,
      contact_id: contactId,
      tag_id: tagId,
    }));
    const ops = relations.map((row) => ({
      updateOne: {
        filter: { contact_id: row.contact_id, tag_id: row.tag_id },
        update: { $setOnInsert: row },
        upsert: true,
      },
    }));
    return this.model.db.collection('contact_tag_relations').bulkWrite(ops);
  }
}

module.exports = new ContactTagModel();
module.exports.default = module.exports;
