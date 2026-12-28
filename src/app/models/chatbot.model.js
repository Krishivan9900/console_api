const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');
const { normalizeTriggerText, selectTriggeredBot } = require('../services/chatbot/trigger.logic');

const chatBotSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  status: { type: String, default: null },
  published: { type: Boolean, default: false },
  deleted_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ChatBot = mongoose.model('ChatBot', chatBotSchema, 'chat_bot');

class chatBotModel extends MongooseBaseModel {
  constructor() {
    super(ChatBot);
  }

  async createChatBot(data) {
    const doc = await this.model.create(data);
    return doc.toObject();
  }

  async findById(id) {
    return this.model.findOne({ id }).lean().exec();
  }

  async findByUserId(userId) {
    return this.model.find({ user_id: userId }).lean().exec();
  }

  async getPublishedBotByUser(userId) {
    return this.model.findOne({ user_id: userId, status: 'published', published: true }).lean().exec();
  }

  async _publishedBotsWithTriggers(phoneNumberId, chatBotId = null) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const triggerFilter = { phone_number_id: phoneNumberId, active: true };
    const triggers = await getCollectionModel('chatbot_triggers')
      .find(triggerFilter).lean().exec();
    if (!triggers.length) {
      const fallbackBotFilter = {
        phoneNumberId,
        published: true,
        deleted_at: null,
      };
      if (chatBotId) fallbackBotFilter.id = chatBotId;
      const fallbackBots = await getCollectionModel('chat_bot')
        .find(fallbackBotFilter).lean().exec();
      const rows = [];
      for (const bot of fallbackBots) {
        const nodes = await getCollectionModel('chat_bot_node')
          .find({ chatBotId: bot.id }).lean().exec();
        const triggerWords = nodes.flatMap(node => {
          let data = {};
          try {
            data = typeof node.data === 'string'
              ? JSON.parse(node.data || '{}')
              : node.data || {};
          } catch {
            data = {};
          }
          return data.type === 'trigger' && Array.isArray(data.attributes?.keywords)
            ? data.attributes.keywords
            : [];
        });
        for (const triggerWord of triggerWords) {
          rows.push({ ...bot, trigger_word: triggerWord });
        }
      }
      return rows;
    }
    const botFilter = {
      id: { $in: [...new Set(triggers.map(t => t.chatbot_id))] },
      published: true,
      deleted_at: null,
    };
    if (chatBotId) botFilter.id = chatBotId;
    const bots = await getCollectionModel('chat_bot').find(botFilter).lean().exec();
    const triggerByBot = new Map();
    for (const t of triggers) {
      if (!triggerByBot.has(t.chatbot_id)) triggerByBot.set(t.chatbot_id, []);
      triggerByBot.get(t.chatbot_id).push(t.trigger_word);
    }
    const rows = [];
    for (const bot of bots) {
      const words = triggerByBot.get(bot.id) || [];
      for (const word of words) {
        rows.push({ ...bot, trigger_word: word });
      }
    }
    return rows;
  }

  async getPublishedBotByTrigger(phoneNumberId, text) {
    const triggerWord = normalizeTriggerText(text);
    if (!triggerWord) return null;
    const candidates = await this._publishedBotsWithTriggers(phoneNumberId);
    return selectTriggeredBot(candidates, triggerWord);
  }

  async setPublishedState(chatBotId, published) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await this.model.updateOne(
          { id: chatBotId },
          { $set: { status: published ? 'published' : 'draft', published, updated_at: new Date() } },
          { session },
        ).exec();
        await this.model.db.collection('chatbot_triggers').updateMany(
          { chatbot_id: chatBotId },
          { $set: { active: published } },
          { session },
        );
        if (!published) {
          await this.model.db.collection('chat_sessions').updateMany(
            { chatbot_id: chatBotId, active: true },
            { $set: { active: false, current_node_id: null, completed_at: new Date(), updated_at: new Date() } },
            { session },
          );
        }
      });
    } finally {
      await session.endSession();
    }
  }

  async getPublishedBotByPhoneNumber(phoneNumberId, chatBotId) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const triggers = await getCollectionModel('chatbot_triggers')
      .find({ phone_number_id: phoneNumberId, active: true }).lean().exec();
    if (!triggers.length) {
      const fallbackFilter = {
        phoneNumberId,
        published: true,
        deleted_at: null,
      };
      if (chatBotId) fallbackFilter.id = chatBotId;
      return getCollectionModel('chat_bot')
        .find(fallbackFilter)
        .sort({ updated_at: -1, id: 1 })
        .limit(1)
        .lean()
        .exec()
        .then(rows => rows[0]);
    }
    const botFilter = {
      id: { $in: [...new Set(triggers.map(t => t.chatbot_id))] },
      published: true,
      deleted_at: null,
    };
    if (chatBotId) {
      botFilter.id = chatBotId;
    }
    return getCollectionModel('chat_bot')
      .find(botFilter)
      .sort({ updated_at: -1, id: 1 })
      .limit(1)
      .lean()
      .exec()
      .then(rows => rows[0]);
  }
}

module.exports = new chatBotModel();
module.exports.default = module.exports;
