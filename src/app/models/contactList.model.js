const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const contactListSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  name: { type: String, default: null },
  total_contacts: { type: Number, default: 0 },
  valid_contacts: { type: Number, default: 0 },
  invalid_contacts: { type: Number, default: 0 },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ContactList = mongoose.model('ContactList', contactListSchema, 'contact_lists');

class ContactListModel extends MongooseBaseModel {
  constructor() {
    super(ContactList);
  }

  async findByUserId(userId) {
    return this.model.find({ user_id: userId, deleted_at: null })
      .sort({ created_at: -1 }).lean().exec();
  }

  async findByName(userId, name) {
    return this.model.findOne({ user_id: userId, name, deleted_at: null }).lean().exec();
  }

  async updateCounts(listId, counts) {
    const updateData = {};
    if (counts.total !== undefined) updateData.total_contacts = counts.total;
    if (counts.valid !== undefined) updateData.valid_contacts = counts.valid;
    if (counts.invalid !== undefined) updateData.invalid_contacts = counts.invalid;
    return this.update(listId, updateData);
  }

  async incrementCounts(listId, field, amount = 1) {
    return this.model.findOneAndUpdate(
      { id: listId },
      { $inc: { [field]: amount } },
      { new: true },
    ).lean().exec();
  }
}

module.exports = new ContactListModel();
module.exports.default = module.exports;
