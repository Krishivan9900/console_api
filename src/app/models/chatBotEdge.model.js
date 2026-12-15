const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const chatBotEdgeSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  chatBotId: { type: String, default: null, index: true },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const ChatBotEdge = mongoose.model('ChatBotEdge', chatBotEdgeSchema, 'chat_bot_edge');

class chatBotEdgeModel extends MongooseBaseModel {
  constructor() {
    super(ChatBotEdge);
  }

  async createChatBot(data) {
    const docs = await this.model.create(data);
    return Array.isArray(docs) ? docs.map(d => d.toObject()) : docs.toObject();
  }

  async findByChatBotId(id) {
    return this.model.find({ chatBotId: id }).lean().exec();
  }

  async createEdges(data) {
    const docs = await this.model.create(data);
    return Array.isArray(docs) ? docs.map(d => d.toObject()) : docs.toObject();
  }

  async deleteChatBotEdge(chatBotId) {
    const result = await this.model.deleteMany({ chatBotId }).exec();
    return result.deletedCount;
  }
}

module.exports = new chatBotEdgeModel();
module.exports.default = module.exports;
