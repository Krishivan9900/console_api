const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const contactTagRelationSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  contact_id: { type: String, default: null, index: true },
  tag_id: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ContactTagRelation = mongoose.model('ContactTagRelation', contactTagRelationSchema, 'contact_tag_relations');

class ContactTagRelationModel extends MongooseBaseModel {
  constructor() {
    super(ContactTagRelation);
  }

  async findByContact(contactId) {
    return this.model.find({ contact_id: contactId }).lean().exec();
  }

  async findByTag(tagId) {
    return this.model.find({ tag_id: tagId }).lean().exec();
  }

  async addTagToContact(contactId, tagId) {
    const existing = await this.model.findOne({ contact_id: contactId, tag_id: tagId }).lean().exec();
    if (existing) return existing;
    return this.create({ contact_id: contactId, tag_id: tagId });
  }

  async removeTagFromContact(contactId, tagId) {
    const result = await this.model.deleteOne({ contact_id: contactId, tag_id: tagId }).exec();
    return result.deletedCount;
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
    return this.model.bulkWrite(ops);
  }

  async bulkRemoveTags(contactId, tagIds) {
    const result = await this.model.deleteMany({ contact_id: contactId, tag_id: { $in: tagIds } }).exec();
    return result.deletedCount;
  }

  async getContactsWithTags(contactIds) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const relations = await this.model.find({ contact_id: { $in: contactIds } })
      .select('contact_id tag_id').lean().exec();
    const tagIds = [...new Set(relations.map((r) => r.tag_id))];
    const tags = tagIds.length
      ? await getCollectionModel('contact_tags').find({ id: { $in: tagIds } }).lean().exec()
      : [];
    const tagById = new Map(tags.map((t) => [t.id, t]));
    const grouped = new Map();
    for (const relation of relations) {
      const tag = tagById.get(relation.tag_id);
      if (!tag) continue;
      if (!grouped.has(relation.contact_id)) grouped.set(relation.contact_id, []);
      grouped.get(relation.contact_id).push(tag);
    }
    return [...grouped.entries()].map(([contact_id, tagList]) => ({
      contact_id,
      tags: tagList,
    }));
  }

  async getContactIdsByTags(tagIds) {
    const rows = await this.model.find({ tag_id: { $in: tagIds } })
      .select('contact_id').lean().exec();
    return rows.map((r) => r.contact_id);
  }

  async deleteByTagId(tagId) {
    const result = await this.model.deleteMany({ tag_id: tagId }).exec();
    return result.deletedCount;
  }
}

module.exports = new ContactTagRelationModel();
module.exports.default = module.exports;
