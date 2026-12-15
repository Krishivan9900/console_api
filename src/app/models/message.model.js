const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const messageSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  company_id: { type: String, default: null, index: true },
  user_id: { type: String, default: null, index: true },
  phone_number_id: { type: String, default: null, index: true },
  wamid: { type: String, default: null, index: true },
  direction: { type: String, default: null },
  type: { type: String, default: null },
  status: { type: String, default: null, index: true },
  from_phone: { type: String, default: null },
  to_phone: { type: String, default: null },
  content: { type: mongoose.Schema.Types.Mixed, default: null },
  template_id: { type: String, default: null },
  context: { type: String, default: null },
  profile_name: { type: String, default: null },
  cost: { type: Number, default: null },
  error_message: { type: String, default: null },
  error_code: { type: mongoose.Schema.Types.Mixed, default: null },
  sent_at: { type: Date, default: null },
  delivered_at: { type: Date, default: null },
  read_at: { type: Date, default: null },
  failed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const Message = mongoose.model('Message', messageSchema, 'messages');

class MessageModel extends MongooseBaseModel {
  constructor() {
    super(Message);
  }

  async getUserDashboard(companyId, userId) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const user = await getCollectionModel('users')
      .findOne({ id: userId, company_id: companyId }).lean().exec();
    if (!user) return undefined;

    const [campaigns, totalCampaigns, activeContacts, totalLeads, messageAgg] = await Promise.all([
      getCollectionModel('campaigns').find({ user_id: userId }).lean().exec(),
      getCollectionModel('campaigns').countDocuments({ user_id: userId }).exec(),
      getCollectionModel('contacts').countDocuments({ user_id: userId }).exec(),
      getCollectionModel('contact_lists').countDocuments({ user_id: userId }).exec(),
      getCollectionModel('messages').aggregate([
        { $match: { user_id: userId } },
        { $group: {
          _id: null,
          messages_sent: { $sum: { $cond: [{ $eq: ['$direction', 'sent'] }, 1, 0] } },
          messages_received: { $sum: { $cond: [{ $eq: ['$direction', 'received'] }, 1, 0] } },
        } },
      ]).exec(),
    ]);

    let plan = null;
    if (user.plan_id) {
      plan = await getCollectionModel('subscription_plans')
        .findOne({ id: user.plan_id }).lean().exec();
    }

    return {
      id: user.id,
      name: user.name,
      total_leads: totalLeads || 0,
      messages_sent: messageAgg[0]?.messages_sent || 0,
      messages_received: messageAgg[0]?.messages_received || 0,
      total_campaigns: totalCampaigns || 0,
      active_contacts: activeContacts || 0,
      campaigns,
      plan_id: plan?.id ?? null,
      plan_name: plan?.plan_name ?? null,
      price: plan?.price ?? null,
      billing_cycle: plan?.billing_cycle ?? null,
      features: plan?.features ?? null,
    };
  }

  _buildMessageFilter(companyId, filters = {}) {
    const filter = { company_id: companyId };
    if (filters.status) filter.status = filters.status;
    if (filters.userId) filter.user_id = filters.userId;
    if (filters.direction) filter.direction = filters.direction;
    if (filters.type) filter.type = filters.type;
    if (filters.phone_number_id) filter.phone_number_id = filters.phone_number_id;
    if (filters.from_date || filters.to_date) {
      filter.created_at = {};
      if (filters.from_date) filter.created_at.$gte = filters.from_date;
      if (filters.to_date) filter.created_at.$lte = filters.to_date;
    }
    if (filters.search) {
      const escaped = String(filters.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      filter.$or = [
        { from_phone: pattern },
        { to_phone: pattern },
        { content: pattern },
      ];
    }
    return filter;
  }

  async _paginatedMessages(filter, filters = {}) {
    const total = await this.model.countDocuments(filter).exec();
    const sortBy = filters.sort_by || 'created_at';
    const sortOrder = filters.sort_order === 'asc' ? 1 : -1;
    const page = parseInt(filters.page || '1', 10);
    const limit = parseInt(filters.limit || '20', 10);
    const offset = (page - 1) * limit;
    const messages = await this.model.find(filter)
      .sort({ [sortBy]: sortOrder })
      .skip(offset).limit(limit).lean().exec();
    const totalPages = Math.ceil(total / limit);
    return {
      data: messages,
      pagination: {
        page,
        limit,
        total,
        total_pages: totalPages,
        has_next: page < totalPages,
        has_prev: page > 1,
      },
    };
  }

  async findByCompanyId(companyId, userId, filters = {}) {
    return this._paginatedMessages(this._buildMessageFilter(companyId, filters), filters);
  }

  async findByUserId(companyId, userId, filters = {}) {
    return this._paginatedMessages(this._buildMessageFilter(companyId, filters), filters);
  }

  async findByWamid(wamid) {
    return this.model.findOne({ wamid }).lean().exec();
  }

  async updateStatus(wamid, status, additionalData = {}) {
    const updateData = { status, updated_at: new Date() };
    if (status === 'sent') {
      updateData.sent_at = new Date();
    } else if (status === 'delivered') {
      updateData.delivered_at = new Date();
    } else if (status === 'read') {
      updateData.read_at = new Date();
    } else if (status === 'failed') {
      updateData.failed_at = new Date();
      if (additionalData.error_message) {
        updateData.error_message = additionalData.error_message;
        updateData.error_code = additionalData.error_code;
      }
    }
    const docs = await this.model.find({ wamid }).lean().exec();
    await this.model.updateMany({ wamid }, { $set: updateData }).exec();
    return docs;
  }

  async getMessageStats(companyId, fromDate, toDate) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const match = { company_id: companyId };
    if (fromDate || toDate) {
      match.created_at = {};
      if (fromDate) match.created_at.$gte = new Date(fromDate);
      if (toDate) match.created_at.$lte = new Date(toDate);
    }
    const [row] = await getCollectionModel('messages').aggregate([
      { $match: match },
      { $group: {
        _id: null,
        total: { $sum: 1 },
        sent: { $sum: { $cond: [{ $eq: ['$status', 'sent'] }, 1, 0] } },
        delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
        read: { $sum: { $cond: [{ $eq: ['$status', 'read'] }, 1, 0] } },
        failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } },
      } },
    ]).exec();
    return row || { total: 0, sent: 0, delivered: 0, read: 0, failed: 0 };
  }

  _parseMessageContent(content) {
    if (content && typeof content === 'object') return content;
    if (typeof content === 'string') {
      try { return JSON.parse(content); } catch { return {}; }
    }
    return {};
  }

  async getLeadConversations(contactNumber, phone_number_id, userId, time_frame = 'all') {
    const { getCollectionModel } = require('../../database/mongo.database');
    const normalizedNumber = contactNumber.slice(-10);
    let startDate = null;
    switch (time_frame) {
      case '7days':
        startDate = new Date();
        startDate.setDate(startDate.getDate() - 7);
        break;
      case '14days':
        startDate = new Date();
        startDate.setDate(startDate.getDate() - 14);
        break;
      case '1month':
        startDate = new Date();
        startDate.setMonth(startDate.getMonth() - 1);
        break;
      case 'all':
      default:
        startDate = null;
        break;
    }
    const filter = { phone_number_id };
    if (startDate) filter.created_at = { $gte: startDate };
    const candidates = await getCollectionModel('messages')
      .find(filter).sort({ created_at: -1 }).lean().exec();
    const matchesPhone = (phone) => (phone || '').replace(/\+/g, '').slice(-10) === normalizedNumber;
    const filtered = candidates.filter(m => matchesPhone(m.from_phone) || matchesPhone(m.to_phone));
    const page = filtered.slice(0, 20);

    const templateIds = [...new Set(page.map(m => m.template_id).filter(Boolean))];
    const templateNames = [];
    const templateLangs = [];
    for (const m of page) {
      if (m.type !== 'template') continue;
      const content = this._parseMessageContent(m.content);
      const name = content?.template?.name;
      const code = content?.template?.language?.code;
      if (name) templateNames.push(name);
      if (name && code) templateLangs.push({ name, language: code });
    }
    const templateFilter = { $or: [] };
    if (templateIds.length) templateFilter.$or.push({ id: { $in: templateIds } });
    if (templateLangs.length) {
      templateFilter.$or.push({ $or: templateLangs.map(t => ({ name: t.name, language: t.language })) });
    }
    const templates = templateFilter.$or.length
      ? await getCollectionModel('templates').find(templateFilter).lean().exec()
      : [];
    const templateById = new Map(templates.map(t => [t.id, t]));
    const templateByNameLang = new Map(templates.map(t => [`${t.name}::${t.language}`, t]));

    const result = page.map(m => {
      const content = this._parseMessageContent(m.content);
      let templateComponents = null;
      if (m.type === 'template') {
        const own = content?.template?.components;
        const hasOwn = Array.isArray(own) && own.length > 0;
        let matched = templateById.get(m.template_id) || null;
        if (!matched) {
          const name = content?.template?.name;
          const code = content?.template?.language?.code;
          if (name && code) matched = templateByNameLang.get(`${name}::${code}`) || null;
        }
        templateComponents = hasOwn ? own : (matched?.components ?? []);
      }
      return {
        id: m.id,
        phone_number_id: m.phone_number_id,
        direction: m.direction,
        type: m.type,
        from_phone: (m.from_phone || '').replace(/\+/g, ''),
        to_phone: (m.to_phone || '').replace(/\+/g, ''),
        status: m.status,
        created_at: m.created_at,
        content: m.content,
        templateComponents,
      };
    });

    const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    let isWindowOpen = false;
    if (result.length > 0) {
      const lastMessage = result[0];
      const messageTime = new Date(lastMessage.created_at).getTime();
      isWindowOpen =
        lastMessage.type === 'template' &&
          lastMessage.direction === 'inbound' &&
          now - messageTime <= TWENTY_FOUR_HOURS;
    }
    return {
      isWindowOpen,
      messages: result.reverse(),
    };
  }

  async getMessagesConversation(userId, phone_number_id) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const messages = await getCollectionModel('messages')
      .find({ phone_number_id, user_id: userId })
      .sort({ created_at: -1 })
      .lean()
      .exec();
    const digitsOnly = (phone) => (phone || '').replace(/[^0-9]/g, '');
    const groups = new Map();
    for (const m of messages) {
      const key = digitsOnly(m.to_phone);
      if (!key) continue;
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, { latest: m, total: 1 });
      } else {
        existing.total += 1;
      }
    }
    const rows = [...groups.values()]
      .map(({ latest, total }) => {
        const content = this._parseMessageContent(latest.content);
        let lastMessageContent;
        if (latest.type === 'template') {
          lastMessageContent = content?.template?.name ?? null;
        } else if (latest.type === 'text') {
          lastMessageContent = content?.text?.body ?? null;
        } else {
          lastMessageContent = typeof latest.content === 'string'
            ? latest.content
            : JSON.stringify(latest.content ?? null);
        }
        return {
          phone_number_id: latest.phone_number_id,
          direction: latest.direction,
          lastMessageType: latest.type,
          lastMessageStatus: latest.status,
          from_phone: digitsOnly(latest.from_phone),
          to_phone: digitsOnly(latest.to_phone),
          lastMessageContent,
          created_at: latest.created_at,
          updated_at: latest.updated_at,
          totalMessages: total,
        };
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return rows;
  }
}

module.exports = new MessageModel();
module.exports.default = module.exports;
