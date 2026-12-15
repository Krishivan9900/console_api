const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const userPlanSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  active: { type: Boolean, default: null },
  status: { type: String, default: null },
  plan_name: { type: String, default: null },
  price: { type: Number, default: 0 },
  billing_cycle: { type: String, default: null },
  start_date: { type: Date, default: null },
  end_date: { type: Date, default: null },
  duration_days: { type: Number, default: null },
  usage: { type: mongoose.Schema.Types.Mixed, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const UserPlan = mongoose.model('UserPlan', userPlanSchema, 'user_plans');

class userPlansModel extends MongooseBaseModel {
  constructor() {
    super(UserPlan);
  }

  async getPlanByUserId(userId) {
    return this.model.findOne({ user_id: userId, status: 'COMPLETED' }).lean().exec();
  }

  async findPlanByUserId(userId) {
    return this.model.findOne({ user_id: userId }).lean().exec();
  }

  _parseUsage(usage) {
    if (!usage) return {};
    if (typeof usage === 'object') return usage;
    try { return JSON.parse(usage); } catch { return {}; }
  }

  async incrementUsage(userId, feature, count = 1) {
    const plan = await this.model.findOne({ user_id: userId }).lean().exec();
    if (!plan) return 0;
    const usage = this._parseUsage(plan.usage);
    usage[feature] = (Number(usage[feature]) || 0) + count;
    await this.model.updateOne({ user_id: userId }, { $set: { usage: JSON.stringify(usage) } }).exec();
    return usage[feature];
  }

  async resetUsage(userId, type) {
    const column = `${type}s_used`;
    await this.model.updateOne({ user_id: userId }, { $set: { [column]: 0 } }).exec();
  }

  async updatePlan(userId, data) {
    const docs = await this.model.find({ user_id: userId }).lean().exec();
    await this.model.updateMany({ user_id: userId }, { $set: data }).exec();
    return docs;
  }

  async getUserPlan(userId) {
    const userPlan = await this.model.findOne({ user_id: userId, active: true }).lean().exec();
    if (!userPlan) return null;
    const durationInDays = Math.ceil((new Date(userPlan.end_date).getTime() - new Date(userPlan.start_date).getTime())
      / (1000 * 60 * 60 * 24));
    await this.update(userPlan.id, { duration_days: durationInDays });
    return this.model.findOne({ user_id: userId, active: true }).lean().exec();
  }

  async findCompanyActiveSubscriptions(userId, companyId, role) {
    const isSuperAdmin = role === 'superadmin';
    if (!isSuperAdmin && !companyId) {
      throw new Error('company_id is required for non-superadmin');
    }
    const { getCollectionModel } = require('../../database/mongo.database');
    const baseFilter = isSuperAdmin ? {} : { company_id: companyId };
    const now = new Date();
    const [totalSubscriptions, activeSubscriptions, inactiveSubscriptions, expiredSubscriptions, revenueAgg, plans] = await Promise.all([
      this.model.countDocuments(baseFilter).exec(),
      this.model.countDocuments({ ...baseFilter, active: true }).exec(),
      this.model.countDocuments({ ...baseFilter, active: false }).exec(),
      this.model.countDocuments({ ...baseFilter, end_date: { $lt: now } }).exec(),
      this.model.aggregate([
        { $match: { ...baseFilter, active: true } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$price', 0] } } } },
      ]).exec(),
      this.model.find(baseFilter).lean().exec(),
    ]);
    const userIds = [...new Set(plans.map((p) => p.user_id).filter(Boolean))];
    const users = userIds.length
      ? await getCollectionModel('users').find({ id: { $in: userIds } }).lean().exec()
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));
    const distinctUsers = new Set(plans.map((p) => p.user_id).filter(Boolean));
    const latest = plans.reduce((max, p) => {
      const d = p.created_at ? new Date(p.created_at) : null;
      return d && (!max || d > max) ? d : max;
    }, null);
    const subscriptions = plans.map((plan) => {
      const user = userById.get(plan.user_id);
      return {
        id: plan.id,
        user_id: plan.user_id,
        plan_name: plan.plan_name,
        price: plan.price,
        billing_cycle: plan.billing_cycle,
        active: plan.active,
        status: plan.status,
        start_date: plan.start_date,
        end_date: plan.end_date,
        user_name: user?.name ?? null,
        user_email: user?.email ?? null,
        user_role: user?.role ?? null,
      };
    });
    const result = {
      total_subscriptions: totalSubscriptions,
      active_subscriptions: activeSubscriptions,
      inactive_subscriptions: inactiveSubscriptions,
      expired_subscriptions: expiredSubscriptions,
      total_revenue: revenueAgg[0]?.total || 0,
      total_users_with_plans: distinctUsers.size,
      latest_subscription_date: latest,
      subscriptions,
    };
    return {
      ...result,
      total_revenue: Number(result.total_revenue || 0),
      total_subscriptions: Number(result.total_subscriptions || 0),
      active_subscriptions: Number(result.active_subscriptions || 0),
      inactive_subscriptions: Number(result.inactive_subscriptions || 0),
      expired_subscriptions: Number(result.expired_subscriptions || 0),
      total_users_with_plans: Number(result.total_users_with_plans || 0),
    };
  }
}

module.exports = new userPlansModel();
module.exports.default = module.exports;
