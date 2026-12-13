import { Router } from 'express';
import db from '@surefy/database';
import { AuthRequest } from '@surefy/middleware/auth.middleware';
import { tryCatchAsync, successResponse } from '@surefy/utils/Controller';
import HTTP400Error from '@surefy/exceptions/HTTP400Error';
import { analyticsRange, deliveryMetrics } from '../app/services/communications.logic';
const route = Router();
const scoped = (table: string, req: AuthRequest) => db(table).where({ user_id: req.userId, company_id: req.companyId });
route.get(
  '/config',
  tryCatchAsync(async (req: AuthRequest, res: any) => {
    const [templates, phones, contacts] = await Promise.all([
      scoped('templates', req)
        .where({ status: 'APPROVED' })
        .whereNull('deleted_at')
        .select('id', 'name', 'language', 'components', 'waba_id'),
      scoped('phone_numbers', req)
        .where({ status: 'active' })
        .whereNull('deleted_at')
        .select('id', 'phone_number_id', 'display_phone_number', 'waba_id'),
      scoped('contacts', req).where({ is_valid: true }).whereNull('deleted_at').count('* as total').first(),
    ]);
    return successResponse(req, res, 'WhatsApp configuration', {
      templates,
      phones,
      contacts: Number(contacts?.total || 0),
      schedulingEnabled: process.env.QUEUE_BACKEND !== 'sqs' || process.env.CAMPAIGN_SCHEDULER_ENABLED === 'true',
    });
  }),
);
route.get(
  '/analytics',
  tryCatchAsync(async (req: AuthRequest, res: any) => {
    let range;
    try {
      range = analyticsRange(req.query);
    } catch (error: any) {
      throw new HTTP400Error({ message: error.message });
    }
    const base = scoped('messages', req).where('created_at', '>=', range.from).where('created_at', '<', range.until);
    const [summary] = await base.clone().select(
      db.raw(`
    COUNT(*) FILTER (WHERE direction = 'outbound' AND status IN ('sent','delivered','read')) AS sent,
    COUNT(*) FILTER (WHERE direction = 'outbound' AND status IN ('delivered','read')) AS delivered,
    COUNT(*) FILTER (WHERE direction = 'outbound' AND status = 'read') AS read,
    COUNT(*) FILTER (WHERE direction = 'outbound' AND status = 'failed') AS failed,
    COUNT(*) FILTER (WHERE direction = 'inbound') AS received,
    COUNT(DISTINCT from_phone) FILTER (WHERE direction = 'inbound') AS conversations`),
    );
    const daily = await base
      .clone()
      .select(db.raw("TO_CHAR(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day"))
      .select(
        db.raw(
          "COUNT(*) FILTER (WHERE direction = 'outbound') AS outbound, COUNT(*) FILTER (WHERE direction = 'inbound') AS inbound",
        ),
      )
      .groupBy('day')
      .orderBy('day');
    const campaigns = await scoped('campaigns', req)
      .whereNull('deleted_at')
      .where('created_at', '>=', range.from)
      .where('created_at', '<', range.until)
      .select('id', 'name', 'status', 'total_recipients', 'created_at')
      .orderBy('created_at', 'desc');
    const ids = campaigns.map((row) => row.id);
    const stats = ids.length
      ? await db('campaign_messages as cm')
          .leftJoin('messages as m', 'm.id', 'cm.message_id')
          .whereIn('cm.campaign_id', ids)
          .groupBy('cm.campaign_id')
          .select('cm.campaign_id')
          .select(
            db.raw(`COUNT(*) AS recipients,
    COUNT(*) FILTER (WHERE COALESCE(m.status,cm.status) IN ('sent','delivered','read')) AS sent,
    COUNT(*) FILTER (WHERE COALESCE(m.status,cm.status) IN ('delivered','read')) AS delivered,
    COUNT(*) FILTER (WHERE COALESCE(m.status,cm.status) = 'read') AS read,
    COUNT(*) FILTER (WHERE COALESCE(m.status,cm.status) = 'failed') AS failed`),
          )
      : [];
    const replies = ids.length
      ? await db('campaign_messages as cm')
          .join('messages as parent', 'parent.id', 'cm.message_id')
          .join('messages as child', 'child.context', 'parent.wamid')
          .whereIn('cm.campaign_id', ids)
          .where({ 'child.user_id': req.userId, 'child.company_id': req.companyId, 'child.direction': 'inbound' })
          .groupBy('cm.campaign_id')
          .select('cm.campaign_id')
          .countDistinct('cm.contact_id as replies')
      : [];
    return successResponse(req, res, 'WhatsApp communication analytics', {
      summary: {
        ...deliveryMetrics(summary),
        received: Number(summary.received),
        conversations: Number(summary.conversations),
      },
      daily,
      campaigns: campaigns.map((row) =>
        deliveryMetrics({
          ...row,
          ...(stats.find((item) => item.campaign_id === row.id) || {}),
          replies: replies.find((item) => item.campaign_id === row.id)?.replies || 0,
        }),
      ),
    });
  }),
);
export default route;
