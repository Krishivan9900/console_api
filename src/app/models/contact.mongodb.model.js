const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');
const { connectMongo, getCollectionModel } = require('../../database/mongo.database');
const { getPhoneNumberVariants } = require('../../phone.utils');

const contactSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  phone_number_id: { type: String, default: null },
  phone_number: { type: String, default: null, index: true },
  name: { type: String, default: null },
  email: { type: String, default: null },
  is_valid: { type: Boolean, default: true },
  invalid_reason: { type: String, default: null },
  last_invalid_at: { type: Date, default: null },
  message_count: { type: Number, default: 0 },
  failed_count: { type: Number, default: 0 },
  last_contacted_at: { type: Date, default: null },
  attributes: { type: mongoose.Schema.Types.Mixed, default: null },
  assigned_to: { type: String, default: null },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Contact = mongoose.model('Contact', contactSchema, 'contacts');

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class ContactModel extends MongooseBaseModel {
  constructor() {
    super(Contact);
  }

  async findByPhone(userId, phoneNumber) {
    return this.findOne({ user_id: userId, phone_number: phoneNumber, deleted_at: null });
  }

  async findByUserPhoneNumber(phoneNumber) {
    return this.findOne({
      phone_number: { $in: getPhoneNumberVariants(phoneNumber) },
      deleted_at: null,
    });
  }

  async findByCompany(companyId, filters = {}) {
    await connectMongo();
    return this.model.find({
      company_id: companyId,
      deleted_at: null,
      ...(filters.is_valid !== undefined ? { is_valid: filters.is_valid } : {}),
      ...(filters.search ? {
        $or: [
          { name: { $regex: escapeRegex(filters.search), $options: 'i' } },
          { phone_number: { $regex: escapeRegex(filters.search) } },
          { email: { $regex: escapeRegex(filters.search), $options: 'i' } },
        ],
      } : {}),
    }).sort({ created_at: -1 }).select('-_id -__v').lean().exec();
  }

  async findByTags(companyId, tagIds) {
    await connectMongo();
    const relations = await getCollectionModel('contact_tag_relations')
      .find({ tag_id: { $in: tagIds } }).select('contact_id').lean().exec();
    return this.model.find({
      company_id: companyId,
      deleted_at: null,
      id: { $in: relations.map(relation => relation.contact_id) },
    }).select('-_id -__v').lean().exec();
  }

  async findByLists(companyId, listIds) {
    await connectMongo();
    const relations = await getCollectionModel('contact_list_relations')
      .find({ list_id: { $in: listIds } }).select('contact_id').lean().exec();
    return this.model.find({
      company_id: companyId,
      deleted_at: null,
      id: { $in: relations.map(relation => relation.contact_id) },
    }).select('-_id -__v').lean().exec();
  }

  async markAsInvalid(contactId, reason) {
    return this.update(contactId, {
      is_valid: false,
      invalid_reason: reason,
      last_invalid_at: new Date(),
    });
  }

  async incrementMessageCount(contactId) {
    return this.increment(contactId, 'message_count', 1, { last_contacted_at: new Date() });
  }

  async incrementFailedCount(contactId) {
    return this.increment(contactId, 'failed_count', 1);
  }

  async increment(id, field, amount, extra = {}) {
    await connectMongo();
    return this.model.findOneAndUpdate(
      { id },
      { $inc: { [field]: amount }, $set: { ...extra, updated_at: new Date() } },
      { new: true },
    ).select('-_id -__v').lean().exec();
  }

  async bulkCreate(contacts) {
    await connectMongo();
    const records = contacts.map(contact => ({
      ...contact,
      id: contact.id || randomUUID(),
      created_at: contact.created_at || new Date(),
      updated_at: contact.updated_at || new Date(),
    }));
    const documents = await this.model.insertMany(records);
    return documents.map(document => {
      const result = document.toObject();
      delete result._id;
      delete result.__v;
      return result;
    });
  }

  async bulkUpsert(userId, contacts) {
    return Promise.all(contacts.map(async contact => {
      const existing = await this.findByPhone(userId, contact.phone_number);
      if (existing) {
        return this.update(existing.id, {
          ...contact,
          attributes: { ...existing.attributes, ...contact.attributes },
        });
      }
      return this.create({ ...contact, user_id: userId });
    }));
  }

  async findWithFilters(userId, filters = {}, options = {}) {
    await connectMongo();
    const query = {
      user_id: userId,
      deleted_at: null,
      ...(options.companyId ? { company_id: options.companyId } : {}),
      ...(options.phoneNumberId ? { phone_number_id: options.phoneNumberId } : {}),
    };
    const and = [];
    if (filters.is_valid !== undefined) and.push({ is_valid: filters.is_valid });
    if (filters.exclude_invalid === true) and.push({ is_valid: true });
    if (filters.search) {
      const search = escapeRegex(filters.search);
      and.push({ $or: [
        { name: { $regex: search, $options: 'i' } },
        { phone_number: { $regex: search } },
        { email: { $regex: search, $options: 'i' } },
      ] });
    }
    if (options.ids) query.id = { $in: options.ids };
    if (filters.contactNumber?.length) query.phone_number = { $in: filters.contactNumber };
    if (filters.attributes) {
      for (const [key, value] of Object.entries(filters.attributes)) {
        if (['string', 'number', 'boolean'].includes(typeof value)) {
          query[`attributes.${key}`] = value;
        }
      }
    }
    if (and.length) query.$and = [...(query.$and || []), ...and];

    const page = Math.max(1, Number(options.page) || 1);
    const limit = Math.max(1, Number(options.limit) || 20);
    const [contacts, total] = await Promise.all([
      this.model.find(query).sort({ created_at: -1 })
        .skip(options.paginate ? (page - 1) * limit : 0)
        .limit(options.paginate ? limit : 0).select('-_id -__v').lean().exec(),
      this.model.countDocuments(query).exec(),
    ]);
    return { contacts, total, page, limit };
  }

  async getAssignedUser(userId) {
    await connectMongo();
    return this.model.find({
      $or: [{ user_id: userId }, { assigned_to: userId }],
    }).select('-_id -__v').lean().exec();
  }
}

module.exports = new ContactModel();
module.exports.default = module.exports;
