const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const contactListRelationSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  contact_id: { type: String, default: null, index: true },
  list_id: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ContactListRelation = mongoose.model('ContactListRelation', contactListRelationSchema, 'contact_list_relations');

class ContactListRelationModel extends MongooseBaseModel {
  constructor() {
    super(ContactListRelation);
  }

  async findByContact(contactId) {
    return this.model.find({ contact_id: contactId }).lean().exec();
  }

  async findByList(listId) {
    return this.model.find({ list_id: listId }).lean().exec();
  }

  async addContactToList(contactId, listId) {
    const existing = await this.model.findOne({ contact_id: contactId, list_id: listId }).lean().exec();
    if (existing) return existing;
    return this.create({ contact_id: contactId, list_id: listId });
  }

  async removeContactFromList(contactId, listId) {
    const result = await this.model.deleteOne({ contact_id: contactId, list_id: listId }).exec();
    return result.deletedCount;
  }

  async bulkAddContacts(listId, contactIds) {
    const relations = contactIds.map((contactId) => ({
      contact_id: contactId,
      list_id: listId,
    }));
    const ops = relations.map((row) => ({
      updateOne: {
        filter: { contact_id: row.contact_id, list_id: row.list_id },
        update: { $setOnInsert: row },
        upsert: true,
      },
    }));
    return this.model.bulkWrite(ops);
  }

  async getContactsInList(listId, filters = {}) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const relations = await this.model.find({ list_id: listId }).select('contact_id').lean().exec();
    const contactIds = relations.map((r) => r.contact_id);
    if (!contactIds.length) return [];
    const contactFilter = { id: { $in: contactIds }, deleted_at: null };
    if (filters.is_valid !== undefined) {
      contactFilter.is_valid = filters.is_valid;
    }
    return getCollectionModel('contacts')
      .find(contactFilter)
      .sort({ created_at: -1 })
      .lean()
      .exec();
  }

  async getContactIdsByLists(listIds) {
    const rows = await this.model.find({ list_id: { $in: listIds } })
      .select('contact_id').lean().exec();
    return rows.map((r) => r.contact_id);
  }

  async deleteByListId(listId) {
    const result = await this.model.deleteMany({ list_id: listId }).exec();
    return result.deletedCount;
  }
}

module.exports = new ContactListRelationModel();
module.exports.default = module.exports;
