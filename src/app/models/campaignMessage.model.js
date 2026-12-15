const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const campaignMessageSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  campaign_id: { type: String, default: null, index: true },
  contact_id: { type: String, default: null, index: true },
  message_id: { type: String, default: null, index: true },
  status: { type: String, default: null, index: true },
  template_variables: { type: mongoose.Schema.Types.Mixed, default: null },
  error_message: { type: String, default: null },
  sent_at: { type: Date, default: null },
  delivered_at: { type: Date, default: null },
  read_at: { type: Date, default: null },
  failed_at: { type: Date, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const CampaignMessage = mongoose.model('CampaignMessage', campaignMessageSchema, 'campaign_messages');

class CampaignMessageModel extends MongooseBaseModel {
  constructor() {
    super(CampaignMessage);
  }

  async findByCampaign(campaignId, filters = {}) {
    const filter = { campaign_id: campaignId };
    if (filters.status) filter.status = filters.status;
    return this.model.find(filter).sort({ created_at: -1 }).lean().exec();
  }

  async findByContact(contactId) {
    return this.model.find({ contact_id: contactId })
      .sort({ created_at: -1 }).lean().exec();
  }

  async findByMessageId(messageId) {
    return this.model.findOne({ message_id: messageId }).lean().exec();
  }

  async findPendingByContactId(contactId) {
    return this.model.find({ contact_id: contactId, status: 'pending' }).lean().exec();
  }

  async getPendingMessages(campaignId, limit) {
    return this.model.find({ campaign_id: campaignId, status: 'pending' })
      .limit(limit).lean().exec();
  }

  async updateStatus(id, status, data = {}) {
    const updateData = { status, ...data };
    if (status === 'sent' && !data.sent_at) updateData.sent_at = new Date();
    if (status === 'delivered' && !data.delivered_at) updateData.delivered_at = new Date();
    if (status === 'read' && !data.read_at) updateData.read_at = new Date();
    if (status === 'failed' && !data.failed_at) updateData.failed_at = new Date();
    return this.update(id, updateData);
  }

  async bulkCreate(messages) {
    const BATCH_SIZE = 200;
    const results = [];
    for (let i = 0; i < messages.length; i += BATCH_SIZE) {
      const batch = messages.slice(i, i + BATCH_SIZE);
      const docs = await this.model.create(batch);
      results.push(...(Array.isArray(docs) ? docs.map(d => d.toObject()) : [docs.toObject()]));
    }
    return results;
  }

  async _campaignMessageJoinData(campaignId) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const cms = await getCollectionModel('campaign_messages')
      .find({ campaign_id: campaignId }).lean().exec();
    if (!cms.length) return [];
    const messageIds = [...new Set(cms.map(cm => cm.message_id).filter(Boolean))];
    const contactIds = [...new Set(cms.map(cm => cm.contact_id).filter(Boolean))];
    const campaignIds = [...new Set(cms.map(cm => cm.campaign_id).filter(Boolean))];
    const [messages, contacts, campaigns] = await Promise.all([
      messageIds.length ? getCollectionModel('messages').find({ id: { $in: messageIds } }).lean().exec() : [],
      contactIds.length ? getCollectionModel('contacts').find({ id: { $in: contactIds } }).lean().exec() : [],
      campaignIds.length ? getCollectionModel('campaigns').find({ id: { $in: campaignIds } }).lean().exec() : [],
    ]);
    const messageById = new Map(messages.map(m => [m.id, m]));
    const contactById = new Map(contacts.map(c => [c.id, c]));
    const campaignById = new Map(campaigns.map(c => [c.id, c]));
    const templateIds = [...new Set(campaigns.map(c => c.template_id).filter(Boolean))];
    const templates = templateIds.length
      ? await getCollectionModel('templates').find({ id: { $in: templateIds } }).lean().exec()
      : [];
    const templateById = new Map(templates.map(t => [t.id, t]));
    return cms.map(cm => ({
      cm,
      m: messageById.get(cm.message_id) || null,
      c: contactById.get(cm.contact_id) || null,
      ca: campaignById.get(cm.campaign_id) || null,
      t: templateById.get(campaignById.get(cm.campaign_id)?.template_id) || null,
    }));
  }

  async failureMessageStats(campaignId) {
    const rows = await this._campaignMessageJoinData(campaignId);
    const groups = new Map();
    for (const { cm, m } of rows) {
      if (!m || m.status !== 'failed') continue;
      const key = m.error_message ?? cm.error_message ?? (m.error_code != null ? String(m.error_code) : null);
      groups.set(key, (groups.get(key) || 0) + 1);
    }
    return [...groups.entries()]
      .map(([error_message, total]) => ({ error_message, total }))
      .sort((a, b) => b.total - a.total);
  }

  async getCampaignStats(campaignId) {
    const rows = await this._campaignMessageJoinData(campaignId);
    const stats = {
      sent_count: 0,
      pending_count: 0,
      delivered_count: 0,
      read_count: 0,
      failed_count: 0,
      total_cost: 0,
    };
    for (const { cm, m } of rows) {
      if (m?.status === 'sent') stats.sent_count += 1;
      if (cm.status === 'pending') stats.pending_count += 1;
      if (m?.status === 'delivered') stats.delivered_count += 1;
      if (m?.status === 'read') stats.read_count += 1;
      if (m?.status === 'failed' || cm.status === 'failed') stats.failed_count += 1;
      if (typeof m?.cost === 'number') stats.total_cost += m.cost;
    }
    stats.total_cost = Math.round(stats.total_cost * 10) / 10;
    return stats;
  }

  async getCampaignMessageStatus(campaignId, status, page = 1, pageSize = 10) {
    const offset = (page - 1) * pageSize;
    const rows = (await this._campaignMessageJoinData(campaignId))
      .filter(({ cm, m }) => !status || (m?.status ?? cm.status) === status);
    const total = rows.length;
    const data = rows.slice(offset, offset + pageSize).map(({ cm, m, c, t }) => ({
      leadName: c?.attributes?.fullName ?? null,
      phoneNumber: (c?.phone_number || '').replace(/\+/g, ''),
      messageStatus: m?.status ?? null,
      fromPhone: m?.from_phone ?? null,
      toPhone: m?.to_phone ?? null,
      templateName: t?.name ?? null,
      templateVariables: cm.template_variables ?? null,
      messageCost: m?.cost ?? null,
      messageError: m?.error_message ?? null,
      campaignError: cm.error_message ?? null,
      messageErrorCode: m?.error_code ?? null,
      readAt: m?.read_at ?? null,
      deliveredAt: m?.delivered_at ?? null,
      failedAt: m?.failed_at ?? null,
      sentAt: m?.created_at ?? null,
    }));
    const totalPages = Math.ceil(total / pageSize);
    return {
      data,
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async failureMessageInfo(campaignId, error, page = 1, pageSize = 10) {
    const offset = (page - 1) * pageSize;
    const rows = await this._campaignMessageJoinData(campaignId);
    const mapRow = ({ cm, m, c }) => ({
      leadName: c?.attributes?.fullName ?? null,
      phoneNumber: (c?.phone_number || '').replace(/\+/g, ''),
      phone: m?.from_phone ?? null,
      messageStatus: m?.status ?? null,
      messageError: m?.error_message ?? null,
      messageErrorCode: m?.error_code ?? null,
      campaignError: cm.error_message ?? null,
      createdAt: m?.created_at ?? null,
    });
    const campaignFailures = rows
      .filter(({ cm }) => cm.status === 'failed' && cm.error_message === error)
      .map(mapRow);
    const messageFailures = rows
      .filter(({ m }) => m?.status === 'failed' && m.error_message === error)
      .map(mapRow);
    const all = [...campaignFailures, ...messageFailures]
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const totalNumber = all.length;
    const totalPages = Math.ceil(totalNumber / pageSize);
    return {
      data: all.slice(offset, offset + pageSize),
      pagination: {
        page,
        pageSize,
        total: totalNumber,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }

  async buttonClickRateInfo(campaignId, page = 1, pageSize = 10) {
    const offset = (page - 1) * pageSize;
    const { getCollectionModel } = require('../../database/mongo.database');
    const cms = await getCollectionModel('campaign_messages')
      .find({ campaign_id: campaignId }).lean().exec();
    const parentIds = [...new Set(cms.map(cm => cm.message_id).filter(Boolean))];
    const parents = parentIds.length
      ? await getCollectionModel('messages').find({ id: { $in: parentIds } }).lean().exec()
      : [];
    const parentById = new Map(parents.map(p => [p.id, p]));
    const wamids = [...new Set(parents.map(p => p.wamid).filter(Boolean))];
    const children = wamids.length
      ? await getCollectionModel('messages').find({ context: { $in: wamids } }).lean().exec()
      : [];
    const childrenByContext = new Map();
    for (const child of children) {
      const list = childrenByContext.get(child.context) || [];
      list.push(child);
      childrenByContext.set(child.context, list);
    }
    const combos = [];
    for (const cm of cms) {
      const parent = parentById.get(cm.message_id);
      if (!parent?.wamid) continue;
      for (const child of childrenByContext.get(parent.wamid) || []) {
        combos.push({
          fromPhone: child.from_phone ?? null,
          messageType: child.type ?? null,
          leadName: child.profile_name ?? null,
        });
      }
    }
    const total = combos.length;
    const totalPages = Math.ceil(total / pageSize);
    return {
      data: combos.slice(offset, offset + pageSize),
      pagination: {
        page,
        pageSize,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    };
  }
}

module.exports = new CampaignMessageModel();
module.exports.default = module.exports;
