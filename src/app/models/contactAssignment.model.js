const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const contactAssignmentSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  contact_id: { type: String, default: null, index: true },
  assigned_to: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ContactAssignment = mongoose.model('ContactAssignment', contactAssignmentSchema, 'contact_assignments');

class ContactModel extends MongooseBaseModel {
  constructor() {
    super(ContactAssignment);
  }

  async findByAssignedId(assigned_to) {
    return this.model.findOne({ assigned_to }).lean().exec();
  }

  async findByContactId(contactId) {
    return this.model.find({ contact_id: contactId }).lean().exec();
  }

  async findContactAssigned(assigned_to, contactId) {
    return this.model.findOne({ contact_id: contactId, assigned_to }).lean().exec();
  }
}

module.exports = new ContactModel();
module.exports.default = module.exports;
