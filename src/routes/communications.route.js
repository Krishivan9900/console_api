'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const Controller_1 = require('../../library/surefy/src/utils/Controller.js');
const HTTP400Error_1 = __importDefault(require('../../library/surefy/src/exceptions/HTTP400Error.js'));
const communications_logic_1 = require('../app/services/communications.logic');
const { getCollectionModel } = require('../database/mongo.database');
const route = (0, express_1.Router)();
const scoped = (table, req) =>
  getCollectionModel(table).find({ user_id: req.userId, company_id: req.companyId, deleted_at: null });
route.get(
  '/config',
  (0, Controller_1.tryCatchAsync)(async (req, res) => {
    const [templates, phones, contacts] = await Promise.all([
      scoped('templates', req)
        .where({ status: 'APPROVED' })
        .select('id', 'name', 'language', 'components', 'waba_id')
        .lean()
        .exec(),
      scoped('phone_numbers', req)
        .where({ status: 'active' })
        .select('id', 'phone_number_id', 'display_phone_number', 'waba_id')
        .lean()
        .exec(),
      getCollectionModel('contacts')
        .countDocuments({ user_id: req.userId, company_id: req.companyId, is_valid: true, deleted_at: null })
        .exec(),
    ]);
    return (0, Controller_1.successResponse)(req, res, 'WhatsApp configuration', {
      templates,
      phones,
      contacts: Number(contacts || 0),
      schedulingEnabled: process.env.QUEUE_BACKEND !== 'sqs' || process.env.CAMPAIGN_SCHEDULER_ENABLED === 'true',
    });
  }),
);
route.get(
  '/analytics',
  (0, Controller_1.tryCatchAsync)(async (req, res) => {
    let range;
    try {
      range = (0, communications_logic_1.analyticsRange)(req.query);
    } catch (error) {
      throw new HTTP400Error_1.default({ message: error.message });
    }
    const match = {
      user_id: req.userId,
      company_id: req.companyId,
      created_at: { $gte: range.from, $lt: range.until },
    };
    const [summaryRow] = await getCollectionModel('messages')
      .aggregate([
        { $match: match },
        {
          $group: {
            _id: null,
            sent: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$direction', 'outbound'] }, { $in: ['$status', ['sent', 'delivered', 'read']] }] },
                  1,
                  0,
                ],
              },
            },
            delivered: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ['$direction', 'outbound'] }, { $in: ['$status', ['delivered', 'read']] }] },
                  1,
                  0,
                ],
              },
            },
            read: {
              $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'outbound'] }, { $eq: ['$status', 'read'] }] }, 1, 0] },
            },
            failed: {
              $sum: { $cond: [{ $and: [{ $eq: ['$direction', 'outbound'] }, { $eq: ['$status', 'failed'] }] }, 1, 0] },
            },
            received: { $sum: { $cond: [{ $eq: ['$direction', 'inbound'] }, 1, 0] } },
            phones: {
              $addToSet: {
                $cond: [
                  { $and: [{ $eq: ['$direction', 'inbound'] }, { $ne: ['$from_phone', null] }] },
                  '$from_phone',
                  null,
                ],
              },
            },
          },
        },
        {
          $project: {
            _id: 0,
            sent: 1,
            delivered: 1,
            read: 1,
            failed: 1,
            received: 1,
            conversations: { $size: { $filter: { input: '$phones', cond: { $ne: ['$$this', null] } } } },
          },
        },
      ])
      .exec();
    const summary = summaryRow || { sent: 0, delivered: 0, read: 0, failed: 0, received: 0, conversations: 0 };
    const daily = await getCollectionModel('messages')
      .aggregate([
        { $match: match },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: 'Asia/Kolkata' } },
            outbound: { $sum: { $cond: [{ $eq: ['$direction', 'outbound'] }, 1, 0] } },
            inbound: { $sum: { $cond: [{ $eq: ['$direction', 'inbound'] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, day: '$_id', outbound: 1, inbound: 1 } },
      ])
      .exec();
    const campaigns = await scoped('campaigns', req)
      .where({ created_at: { $gte: range.from, $lt: range.until } })
      .select('id', 'name', 'status', 'total_recipients', 'created_at')
      .sort({ created_at: -1 })
      .lean()
      .exec();
    const ids = campaigns.map((row) => row.id);
    let stats = [];
    let replies = [];
    if (ids.length) {
      const cms = await getCollectionModel('campaign_messages')
        .find({ campaign_id: { $in: ids } })
        .select('campaign_id message_id contact_id status')
        .lean()
        .exec();
      const messageIds = [...new Set(cms.map((cm) => cm.message_id).filter(Boolean))];
      const messages = messageIds.length
        ? await getCollectionModel('messages')
            .find({ id: { $in: messageIds } })
            .select('id status wamid')
            .lean()
            .exec()
        : [];
      const messageById = new Map(messages.map((m) => [m.id, m]));
      const statusOf = (cm) => messageById.get(cm.message_id)?.status ?? cm.status;
      const byCampaign = new Map();
      for (const cm of cms) {
        if (!byCampaign.has(cm.campaign_id)) {
          byCampaign.set(cm.campaign_id, {
            campaign_id: cm.campaign_id,
            recipients: 0,
            sent: 0,
            delivered: 0,
            read: 0,
            failed: 0,
          });
        }
        const row = byCampaign.get(cm.campaign_id);
        const status = statusOf(cm);
        row.recipients += 1;
        if (['sent', 'delivered', 'read'].includes(status)) row.sent += 1;
        if (['delivered', 'read'].includes(status)) row.delivered += 1;
        if (status === 'read') row.read += 1;
        if (status === 'failed') row.failed += 1;
      }
      stats = [...byCampaign.values()];

      const wamids = [...new Set(messages.map((m) => m.wamid).filter(Boolean))];
      const children = wamids.length
        ? await getCollectionModel('messages')
            .find({
              context: { $in: wamids },
              user_id: req.userId,
              company_id: req.companyId,
              direction: 'inbound',
            })
            .select('context')
            .lean()
            .exec()
        : [];
      const replyContexts = new Set(children.map((c) => c.context));
      const replyContacts = new Map();
      for (const cm of cms) {
        const parent = messageById.get(cm.message_id);
        if (!parent?.wamid || !replyContexts.has(parent.wamid)) continue;
        if (!replyContacts.has(cm.campaign_id)) replyContacts.set(cm.campaign_id, new Set());
        replyContacts.get(cm.campaign_id).add(cm.contact_id);
      }
      replies = [...replyContacts.entries()].map(([campaign_id, contacts]) => ({
        campaign_id,
        replies: contacts.size,
      }));
    }
    return (0, Controller_1.successResponse)(req, res, 'WhatsApp communication analytics', {
      summary: {
        ...(0, communications_logic_1.deliveryMetrics)(summary),
        received: Number(summary.received),
        conversations: Number(summary.conversations),
      },
      daily,
      campaigns: campaigns.map((row) =>
        (0, communications_logic_1.deliveryMetrics)({
          ...row,
          ...(stats.find((item) => item.campaign_id === row.id) || {}),
          replies: replies.find((item) => item.campaign_id === row.id)?.replies || 0,
        }),
      ),
    });
  }),
);
exports.default = route;
