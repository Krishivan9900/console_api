const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const chatSessionSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  phone_number: { type: String, default: null, index: true },
  phoneNumberId: { type: String, default: null, index: true },
  chatbot_id: { type: String, default: null, index: true },
  active: { type: Boolean, default: true },
  current_node_id: { type: String, default: null },
  completed_at: { type: Date, default: null },
  variables: { type: mongoose.Schema.Types.Mixed, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ChatSession = mongoose.model('ChatSession', chatSessionSchema, 'chat_sessions');

class chatSessionModel extends MongooseBaseModel {
  constructor() {
    super(ChatSession);
  }

  async createChatBot(data) {
    const doc = await this.model.create(data);
    return doc.toObject();
  }

  async findById(id) {
    return this.model.findOne({ id }).lean().exec();
  }

  async findByPhoneandBot(phoneNumber, botId) {
    return this.model.findOne({ phone_number: phoneNumber, chatbot_id: botId, active: true }).lean().exec();
  }

  async findActiveByPhoneNumberId(phone, phoneNumberId) {
    return this.model.findOne({ phone_number: phone, phoneNumberId, active: true })
      .sort({ updated_at: -1 }).lean().exec();
  }

  async deactivateOtherBots(phone, phoneNumberId, chatbotId) {
    return this.model.updateMany(
      { phone_number: phone, phoneNumberId, active: true, chatbot_id: { $ne: chatbotId } },
      { $set: { active: false, current_node_id: null, completed_at: new Date(), updated_at: new Date() } },
    ).exec();
  }

  async findByPhoneNumber(phone_number) {
    return this.model.findOne({ phone_number, active: true }).lean().exec();
  }

  async deactivateSessions(existing_session) {
    return this.model.updateOne({ id: existing_session.id }, { $set: { active: false } }).exec();
  }

  async findActiveSession({ phoneNumber, chatbotId, phoneNumberId }) {
    return this.model.findOne({
      phone_number: phoneNumber,
      chatbot_id: chatbotId,
      phoneNumberId,
      active: true,
    }).lean().exec();
  }

  async deactivateActiveSession({ phoneNumber, chatbotId, phoneNumberId }) {
    return this.model.updateMany(
      { phone_number: phoneNumber, chatbot_id: chatbotId, phoneNumberId, active: true },
      { $set: { active: false, current_node_id: null, completed_at: new Date(), updated_at: new Date() } },
    ).exec();
  }
}

module.exports = new chatSessionModel();
module.exports.default = module.exports;
