"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const subscription_service_1 = __importDefault(require("../../services/subscription.service"));
const crypto_1 = __importDefault(require("crypto"));
// planName:string;
// price:string;
// billingCycle: "Monthly" | "Yearly";
// description:string;
// active: boolean;
// featureLabel:string;
// limitType:string;
// limitValue:string;
class SubscriptionController {
    constructor() {
        /**
         * Create Subscription Plans
         */
        this.createSubscription = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { plan_name, price, billing_cycle, description, active, features } = req.body;
            const newSubscription = await subscription_service_1.default.createSubscriptionPlan(req.userId, req.companyId, {
                plan_name,
                price,
                billing_cycle,
                description,
                active,
                features,
            });
            return (0, Controller_1.successResponse)(req, res, 'New Subscription created successfully', newSubscription, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        this.getDeafultSubscritionPlan = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const subscriptionPlans = await subscription_service_1.default.getDeafultSubscritionPlan(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'New Subscription created successfully', subscriptionPlans, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        this.getSubscription = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { active } = req.query;
            // if(active === 'true'){
            //     const subscription = await subscriptionService.getActiveSubscriptionPlan(req.companyId!)
            //     return successResponse(req, res, 'Active Subscription retrieved successfully', subscription, HttpStatusCode.OK);
            // }
            console.log('Active:', active);
            const subscription = await subscription_service_1.default.getSubscriptionPlans(req.userId, req.companyId, active);
            return (0, Controller_1.successResponse)(req, res, 'Subscription retrieved successfully', subscription, HttpStatusCode_1.HttpStatusCode.OK);
        });
        this.getActiveSubscriptionPlans = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const subscription = await subscription_service_1.default.getActiveSubscriptionPlan(req.companyId);
            return (0, Controller_1.successResponse)(req, res, 'Active Subscription retrieved successfully', subscription, HttpStatusCode_1.HttpStatusCode.OK);
        });
        this.updateSubscriptionPlan = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { plan_name, price, billing_cycle, description, active, features } = req.body;
            console.log('Body', req.body);
            const updatedSubscription = await subscription_service_1.default.updateSubscriptionPlan(id, {
                plan_name,
                price,
                billing_cycle,
                description,
                active,
                features,
            });
            return (0, Controller_1.successResponse)(req, res, 'Subscription Plan updated successfully', updatedSubscription, HttpStatusCode_1.HttpStatusCode.OK);
        });
        this.subscribePlan = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { planId } = req.params;
            console.log('Subscription Plan', req.body);
            const subscribedUserPlan = await subscription_service_1.default.subscribeUserPlan(req.userId, req.companyId, planId);
            console.log('UserPlan', subscribedUserPlan);
            return (0, Controller_1.successResponse)(req, res, 'User Plan get Activated', subscribedUserPlan);
        });
        //     const generatedSignature = crypto
        //   .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
        //   .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        //   .digest("hex");
        // if (generatedSignature !== razorpaySignature) {
        //   return res.status(400).json({
        //     success: false,
        //     message: "Invalid payment signature",
        //   });
        // }
        this.activateUserPlanAfterPayment = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { razorpayOrderId, razorpaymentId, razorpaySignature } = req.body;
            console.log('Payment verification data:', req.body); // Debug log
            const generatedSignature = crypto_1.default
                .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                .update(`${razorpayOrderId}|${razorpaymentId}`)
                .digest('hex');
            if (generatedSignature !== razorpaySignature) {
                console.log('Generated Signature:', generatedSignature); // Debug log
                console.log('Received Signature:', razorpaySignature);
                return res.status(400).json({
                    success: false,
                    message: 'Invalid payment signature',
                });
            }
            const updateUserSubscriptionPlan = await subscription_service_1.default.activateUserPlanAfterPayment(req.userId, razorpayOrderId, razorpaymentId, razorpaySignature);
            return (0, Controller_1.successResponse)(req, res, 'User Plan Activated after payment', updateUserSubscriptionPlan);
        });
        this.handleRazorWebhook = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
            const signature = req.headers['x-razorpay-signature'];
            const body = JSON.stringify(req.body);
            const hash = crypto_1.default.createHmac('sha256', webhookSecret).update(body).digest('hex');
            if (hash !== signature) {
                console.log('Invalid signature. Hash:', hash, 'Signature:', signature);
                return res.status(400).json({ success: false, message: 'Invalid signature' });
            }
            const payload = JSON.parse(body);
            console.log('Razorpay Webhook Payload:', payload);
            if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
                const payment = payload.payload.payment?.entity;
                if (payment) {
                    const orderId = payment.order_id;
                    const razorpayPaymentId = payment.id;
                    const razorpaySignature = signature;
                    const method = payment.method;
                    const fee = payment.fee ? payment.fee / 100 : 0;
                    const tax = payment.tax ? payment.tax / 100 : 0;
                    const rrn = payment.acquirer_data?.rrn || payment.acquirer_data?.bank_transaction_id;
                    const updateUserPlan = await subscription_service_1.default.activeUserPlan(orderId, { razorpayPaymentId, razorpaySignature, method, fee, tax, rrn });
                    console.log('User plan updated from webhook:', updateUserPlan);
                    if (updateUserPlan.status === 'verified' || updateUserPlan.status === 'completed' && updateUserPlan.active === true) {
                        console.log(`Order ${orderId} already processed by Verification API`);
                        return res.status(200).json({ success: true, message: 'Webhook processed successfully' });
                    }
                }
            }
        });
        //     try {
        //     const body = await request.text();
        //     const signature = request.headers.get("x-razorpay-signature")!;
        //     // Verify signature
        //     const hash = crypto
        //       .createHmac("sha256", RAZORPAY_KEY_SECRET)
        //       .update(body)
        //       .digest("hex");
        //     if (hash !== signature) {
        //       return NextResponse.json(
        //         { error: "Invalid signature" },
        //         { status: 400 }
        //       );
        //     }
        //     const payload = JSON.parse(body);
        //     if(payload.event === "payment.captured" || payload.event === "order.paid"){
        //       const payment = payload.payload.payment?.entity;
        //       if (!payment) return NextResponse.json({ received: true }, { status: 200 });
        //       const orderId = payment.order_id;
        //       const method = payment.method;
        //       const fee = payment.fee ? payment.fee/100 : 0;
        //       const tax = payment.tax ? payment.tax/100 : 0;
        //       const rrn = payment.acquirer_data?.rrn || payment.acquirer_data?.bank_transaction_id;
        //       await prisma.$transaction(async (tx)=>{
        //         const subscription = await tx.subscription.findUnique({
        //           where:{
        //             razorpayOrderId: orderId
        //           },
        //           include: {
        //             user: true
        //           }
        //         })
        //         if(!subscription){
        //           throw new Error("Subscription not found");
        //         }
        //         if(subscription.status === "completed"){
        //           console.log(`Order ${orderId} already processed by Verification API`);
        //           return;
        //         }
        //         const plan = await prisma.subscription_plans.findFirst({
        //           where: { name: subscription.planType },
        //         });
        //         if (!plan) {
        //           throw new Error("Subscription plan not found");
        //         }
        //         const planDays = plan.billingCycle === "YEARLY" ? 365 : 30;
        //         const user = subscription.user;
        //         let finalEndDate = new Date();
        //         finalEndDate.setDate(finalEndDate.getDate() + planDays);
        //         if(user?.isPremium && user?.subscriptionEnd && new Date(user.subscriptionEnd) > new Date()){
        //         const oldPlan = await prisma.subscription_plans.findFirst({
        //           where: {
        //             name: {
        //               equals: user.subscriptionPlan!,
        //               mode: "insensitive",
        //             },
        //           },
        //         });
        //         if(oldPlan){
        //           const oldDays = oldPlan.billingCycle === "YEARLY" ? 365 : 30;
        //           const today = new Date();
        //           const end = new Date(user.subscriptionEnd);
        //           const remainingDays = (end.getTime() - today.getTime()) / (24 * 60 * 60 * 1000);
        //           const dailyRateOld = oldPlan.price / oldDays;
        //           const remainingValue = dailyRateOld * remainingDays;
        //           const dailyRateNew = plan.price / planDays;
        //           const creditDays = Math.floor(remainingValue/dailyRateNew);
        //           finalEndDate.setDate(finalEndDate.getDate() + creditDays);
        //         }
        //       }
        //       await tx.subscription.update({
        //         where: {
        //           id: subscription.id
        //         },
        //         data: {
        //           razorpayPaymentId: payment.id,
        //           razorpaySignature: signature,
        //           status: "completed",
        //           paymentMethod: method,
        //           vpa: payment.vpa || null,
        //           bank: payment.bank || null,
        //           wallet: payment.wallet || null,
        //           last4: payment.card?.last4 || null,
        //           rrn: rrn || null,
        //           razorpayFee: fee,
        //           razorpayTax: tax,
        //           endDate: finalEndDate,
        //           startDate: new Date()
        //         }
        //       });
        //       const startDate = new Date();
        //       await tx.user.update({
        //         where: {
        //           id: subscription.userId,
        //         },
        //         data: {
        //           isPremium: true,
        //           plan: plan.name,
        //           subscriptionPlan: plan.name,
        //           subscriptionStart: startDate,
        //           subscriptionEnd: finalEndDate,
        //           razorpayCustomerId: payment.customer_id,
        //         },
        //       });
        //       // Unify with admin/verify flow: create UserSubscription
        //       await tx.userSubscription.deleteMany({ where: { userId: subscription.userId } });
        //       await tx.userSubscription.create({
        //         data: {
        //           userId: subscription.userId,
        //           companyId: plan.companyId,
        //           planId: plan.id,
        //           startDate,
        //           endDate: finalEndDate,
        //           status: "ACTIVE",
        //           autoRenew: true,
        //           updatedAt: startDate,
        //         },
        //       });
        //       });
        //     }
        //     return NextResponse.json({ received: true }, { status: 200 });
        //   } catch (error) {
        //     console.error("Webhook error:", error);
        //     return NextResponse.json(
        //       { error: "Webhook processing failed" },
        //       { status: 500 }
        //     );
        //   }
        this.deleteSubscriptionPlan = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const deleteSubscription = await subscription_service_1.default.deleteSubscriptionPlan(id);
            return (0, Controller_1.successResponse)(req, res, 'Subscription Plan deleted successfully', deleteSubscription, HttpStatusCode_1.HttpStatusCode.OK);
        });
        this.getSubscriptionPlanById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const subscriptionPlan = await subscription_service_1.default.getSubscriptionPlanById(id);
            return (0, Controller_1.successResponse)(req, res, 'Subscription Plan retrieved successfully', subscriptionPlan, HttpStatusCode_1.HttpStatusCode.OK);
        });
        this.activateFreeTrial = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { planId } = req.params;
            const activatedTrial = await subscription_service_1.default.activateFreeTrial(req.userId, planId);
            return (0, Controller_1.successResponse)(req, res, 'Free trial activated successfully', activatedTrial, HttpStatusCode_1.HttpStatusCode.OK);
        });
    }
}
exports.default = new SubscriptionController();
