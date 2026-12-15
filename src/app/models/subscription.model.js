const mongoose = require('mongoose');
const { randomUUID } = require('node:crypto');
const MongooseBaseModel = require('./mongooseBase.model');

const subscriptionPlanSchema = new mongoose.Schema({
  id: { type: String, default: randomUUID, required: true, immutable: true },
  user_id: { type: String, default: null, index: true },
  company_id: { type: String, default: null, index: true },
  active: { type: Boolean, default: null },
  razorpayOrderId: { type: String, default: null },
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
  strict: false,
});

const SubscriptionPlan = mongoose.model('SubscriptionPlan', subscriptionPlanSchema, 'subscription_plans');

class SubscriptionModel extends MongooseBaseModel {
  constructor() {
    super(SubscriptionPlan);
  }

  async findSubscriptionsPlans(userId, companyId, active, role) {
    const isSuperAdmin = role === 'superadmin';
    const filter = {};
    if (!isSuperAdmin) {
      if (!companyId) {
        throw new Error('company_id is required for non-superadmin');
      }
      filter.company_id = companyId;
    }
    if (active !== undefined) {
      filter.active = active;
    }
    return this.model.find(filter).lean().exec();
  }

  async findCompanyActiveSubscriptions(companyId) {
    const { getCollectionModel } = require('../../database/mongo.database');
    const plans = await getCollectionModel('user_plans')
      .find({ company_id: companyId, active: true })
      .lean()
      .exec();
    const userIds = [...new Set(plans.map((p) => p.user_id).filter(Boolean))];
    const users = userIds.length
      ? await getCollectionModel('users').find({ id: { $in: userIds } }).lean().exec()
      : [];
    const userById = new Map(users.map((u) => [u.id, u]));
    return plans.map((plan) => {
      const user = userById.get(plan.user_id);
      return {
        ...plan,
        user_name: user?.name ?? null,
        user_role: user?.role ?? null,
      };
    });
  }

  async getUserPlan(userId) {
    return this.model.findOne({ user_id: userId }).lean().exec();
  }

  async findDefaultPlan() {
    return this.model.find({ user_id: '6691cc2c-faa0-4151-92be-d220320958b0' }).lean().exec();
  }

  async findByOrderId(razorpayOrderId) {
    return this.model.findOne({ razorpayOrderId }).lean().exec();
  }

  async findFreeTrial(planId) {
    return this.model.findOne({ id: planId, active: true }).lean().exec();
  }

  async createFreePlan(userId, companyId) {
    const data = {
      plan_name: 'Free Trial',
      price: 0,
      billing_cycle: 'Free',
      active: false,
      features: {
        Campaign: { limit_type: 'Campaign', limit_value: null },
        Contact: { limit_type: 'Contact', limit_value: null },
        Chatbot: { limit_type: 'Chatbot', limit_value: null },
      },
    };
    return this.create({ ...data, user_id: userId, company_id: companyId });
  }

  async findPlans(id, active) {
    return this.model.findOne({ id, active }).lean().exec();
  }
}

module.exports = new SubscriptionModel();
module.exports.default = module.exports;
