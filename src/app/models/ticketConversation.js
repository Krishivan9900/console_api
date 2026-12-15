const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const ticketConversationSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  ticket_id: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const TicketConversation = mongoose.model('TicketConversation', ticketConversationSchema, 'ticket_conversation');

class conversationTicketModel extends MongooseBaseModel {
  constructor() {
    super(TicketConversation);
  }

  async findByTicketId(ticketId) {
    return this.model.find({ ticket_id: ticketId }).lean().exec();
  }

  async findConversationByTicketId(conversationId) {
    return this.model.findOne({ ticket_id: conversationId }).lean().exec();
  }
}

module.exports = new conversationTicketModel();
module.exports.default = module.exports;
