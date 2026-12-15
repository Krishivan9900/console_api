const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const chatbotTriggerSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  phone_number_id: { type: String, default: null, index: true },
  chatbot_id: { type: String, default: null, index: true },
  trigger_word: { type: String, default: null },
  active: { type: Boolean, default: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ChatbotTrigger = mongoose.model('ChatbotTrigger', chatbotTriggerSchema, 'chatbot_triggers');

class ChatbotTriggerModel extends MongooseBaseModel {
  constructor() {
    super(ChatbotTrigger);
  }

  async findConflicts({ phoneNumberId, triggers, excludeChatBotId }) {
    if (!triggers.length) {
      return [];
    }
    const normalizedSet = new Set(
      triggers.map((trigger) => trigger.trim().toLowerCase().replace(/\s+/g, ' '))
    );
    const publishedBots = await this.model.db.collection('chat_bot')
      .find({ published: true }, { projection: { id: 1 } }).toArray();
    const publishedIds = publishedBots.map((bot) => bot.id);
    if (!publishedIds.length) {
      return [];
    }
    const filter = {
      phone_number_id: phoneNumberId,
      active: true,
      chatbot_id: { $in: publishedIds },
    };
    if (excludeChatBotId) {
      filter.chatbot_id.$ne = excludeChatBotId;
    }
    const rows = await this.model.find(filter)
      .select('id phone_number_id chatbot_id trigger_word').lean().exec();
    return rows.filter((row) => {
      const normalized = String(row.trigger_word || '').trim().toLowerCase().replace(/\s+/g, ' ');
      return normalizedSet.has(normalized);
    });
  }

  async deleteByChatBot(chatBotId) {
    const result = await this.model.deleteMany({ chatbot_id: chatBotId }).exec();
    return result.deletedCount;
  }

  async createMany(rows) {
    return this.model.create(rows);
  }

  async updateByChatBot(chatBotId, data) {
    return this.model.updateMany({ chatbot_id: chatBotId }, { $set: data }).exec();
  }

  async getActiveTriggers(phoneNumberId) {
    const triggers = await this.model.find({ phone_number_id: phoneNumberId, active: true })
      .select('trigger_word').lean().exec();
    return triggers.map((trigger) => trigger.trigger_word);
  }
}

module.exports = new ChatbotTriggerModel();
module.exports.default = module.exports;
