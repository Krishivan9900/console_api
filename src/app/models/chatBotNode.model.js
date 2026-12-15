const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const chatBotNodeSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  chatBotId: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ChatBotNode = mongoose.model('ChatBotNode', chatBotNodeSchema, 'chat_bot_node');

class chatBotNodeModel extends MongooseBaseModel {
  constructor() {
    super(ChatBotNode);
  }

  async createChatBot(data) {
    const docs = await this.model.create(data);
    return Array.isArray(docs) ? docs.map(d => d.toObject()) : docs.toObject();
  }

  async findByChatBotId(id) {
    return this.model.find({ chatBotId: id }).lean().exec();
  }

  async createNodes(data) {
    const docs = await this.model.create(data);
    return Array.isArray(docs) ? docs.map(d => d.toObject()) : docs.toObject();
  }

  async deleteChatBotNode(chatBotId) {
    const result = await this.model.deleteMany({ chatBotId }).exec();
    return result.deletedCount;
  }
}

module.exports = new chatBotNodeModel();
module.exports.default = module.exports;
