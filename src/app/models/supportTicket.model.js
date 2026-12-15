const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const supportTicketSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const SupportTicket = mongoose.model('SupportTicket', supportTicketSchema, 'support_tickets');

class suppportTicketModel extends MongooseBaseModel {
  constructor() {
    super(SupportTicket);
  }

  async findAllTicketByCompanyId(companyId) {
    return this.model.find({ company_id: companyId })
      .sort({ created_at: -1 }).lean().exec();
  }
}

module.exports = new suppportTicketModel();
module.exports.default = module.exports;
