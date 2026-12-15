"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const axios_1 = __importDefault(require("axios"));
const HTTP500Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP500Error.js"));
const subscription_model_1 = __importDefault(require("../models/subscription.model"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const company_service_1 = __importDefault(require("./company.service"));
const userPlans_model_1 = __importDefault(require("../models/userPlans.model"));
const user_model_1 = __importDefault(require("../models/user.model"));
class subscriptionService {
    /**
     * Create Subscription Plans
     */
    async razorpayOrderRequest(userData) {
        try {
            const { amount, currency = 'INR', receipt, notes = {} } = userData;
            const orderData = {
                amount: amount * 100, // ✅ convert to paise
                currency,
                receipt,
                notes,
            };
            const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
            const response = await axios_1.default.post('https://api.razorpay.com/v1/orders', orderData, // ✅ correct payload
            {
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Basic ${auth}`,
                },
                timeout: 10000, // ✅ timeout for better error handling
            });
            console.log('✅ Razorpay Order Created:', response.data);
            return {
                success: true,
                order: response.data,
            };
        }
        catch (error) {
            console.error('❌ Razorpay Error');
            if (error.response) {
                console.error('Status:', error.response.status);
                console.error('Data:', JSON.stringify(error.response.data, null, 2));
                return {
                    success: false,
                    error: error.response.data?.error?.description || 'Razorpay API error',
                };
            }
            console.error('Message:', error.message);
            return {
                success: false,
                error: error.message || 'Something went wrong',
            };
        }
    }
    async createSubscriptionPlan(userId, companyId, data) {
        console.log('Creating subscription plan with data:', data);
        const newSubscriptionPlan = await subscription_model_1.default.create({ ...data, user_id: userId, company_id: companyId });
        return newSubscriptionPlan;
    }
    async getActiveSubscriptionPlan(companyId) {
        const subscription = await subscription_model_1.default.findCompanyActiveSubscriptions(companyId);
        return subscription;
    }
    async getSubscriptionPlans(userId, companyId, active) {
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        const subscription = await subscription_model_1.default.findSubscriptionsPlans(userId, companyId, active, user.role);
        return subscription;
    }
    async updateSubscriptionPlan(id, data) {
        const updatedSubscriptionPlan = await subscription_model_1.default.update(id, {
            plan_name: data.plan_name,
            price: data.price,
            billing_cycle: data.billing_cycle,
            description: data.description,
            active: data.active,
            features: JSON.stringify(data.features), // important
        });
        return updatedSubscriptionPlan;
    }
    async activateFreeTrial(userId, planId) {
        // Check if user already has an active subscription or trial
        const planData = await subscription_model_1.default.findFreeTrial(planId);
        const userActivate = await userPlans_model_1.default.getPlanByUserId(userId);
        if (userActivate) {
            throw new HTTP400Error_1.default({ message: 'User already has an active Trial' });
        }
        if (!planData) {
            throw new HTTP400Error_1.default({ message: 'Free trial already activated' });
        }
        const subscribePlan = await company_service_1.default.activateUserPlan(userId, planData);
        return subscribePlan;
    }
    async subscribeUserPlan(userId, companyId, planId) {
        try {
            // 1. Get plan
            const planData = await subscription_model_1.default.findById(planId);
            if (!planData) {
                throw new HTTP400Error_1.default({ message: 'Subscription Plan not found' });
            }
            // 2. Prepare Razorpay order
            const orderData = {
                amount: planData.price,
                currency: 'INR',
                receipt: `rcpt_${Date.now()}`, // ✅ fixed
                notes: {
                    userId: userId,
                    planId: planData.id,
                    planName: planData.plan_name, // ✅ better field
                },
            };
            // 3. Create Razorpay order (IMPORTANT: await)
            const razorPayOrder = await this.razorpayOrderRequest(orderData);
            if (!razorPayOrder.success) {
                throw new HTTP400Error_1.default({
                    message: razorPayOrder.error || 'Failed to create payment order',
                });
            }
            console.log('✅ RazorPay response', razorPayOrder.order);
            // 4. Store subscription (pending state)
            const subscribePlan = await company_service_1.default.createUserPlan(userId, companyId, planData, razorPayOrder.order);
            return {
                success: true,
                data: subscribePlan,
                razorpayOrder: razorPayOrder.order, // send to frontend
            };
        }
        catch (error) {
            console.error('🔥 Subscribe Plan Error:', error.message);
            throw new HTTP400Error_1.default({
                message: error.message || 'Failed to subscribe plan',
            });
        }
    }
    async assignedPlanToUser(userId, planId) {
    }
    async deleteSubscriptionPlan(id) {
        const subcription = await subscription_model_1.default.findById(id);
        if (!subcription) {
            throw new HTTP500Error_1.default({ message: 'Subscription Plan not found' });
        }
        await subscription_model_1.default.delete(id);
        return;
    }
    async getSubscriptionPlanById(id) {
        const subscriptionPlan = await subscription_model_1.default.findById(id);
        if (!subscriptionPlan) {
            throw new HTTP500Error_1.default({ message: 'Subscription Plan not found' });
        }
        return subscriptionPlan;
    }
    async getDeafultSubscritionPlan(userId) {
        const subscriptionPlans = await subscription_model_1.default.findDefaultPlan();
        return subscriptionPlans;
    }
    async activateUserPlanAfterPayment(userId, razorpayOrderId, razorpaymentId, razorpaySignature) {
        // 🔍 Step 2: Find existing subscription
        const subscription = await subscription_model_1.default.findByOrderId(razorpayOrderId);
        if (!subscription) {
            throw new HTTP400Error_1.default({ message: 'Subscription not found for this order' });
        }
        if (subscription.status === 'verified') {
            throw new HTTP400Error_1.default({ message: 'Subscription already activated' });
        }
        const updateSubscriptionPlan = await subscription_model_1.default.update(userId, { razorpayOrderId, razorpaymentId, razorpaySignature, status: 'verified', payment_method: "RAZORPAY" });
        return updateSubscriptionPlan;
    }
    async activeUserPlan(orderId, data) {
        const subscription = await subscription_model_1.default.findByOrderId(orderId);
        if (!subscription) {
            throw new HTTP400Error_1.default({ message: 'Subscription not found for this order' });
        }
        const updateSubscriptionPlan = await subscription_model_1.default.update(subscription.id, { ...data, active: true });
        return updateSubscriptionPlan;
    }
}
exports.default = new subscriptionService();
