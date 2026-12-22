'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const subscription_controller_1 = __importDefault(require('../app/http/controllers/subscription.controller.js'));
// companyRoute.post('/user/:planId/activate-plan', CompanyController.subscribePlan);
// companyRoute.get('/user/plan/:userId', companyController.getUserPlan)
const SubscriptionRoute = (0, express_1.Router)();
// SubscriptionRoute.get('/active-plans', SubscriptionController.getActiveSubscriptionPlans)
SubscriptionRoute.get('/plan', subscription_controller_1.default.getSubscription);
SubscriptionRoute.post('/plan', subscription_controller_1.default.createSubscription);
SubscriptionRoute.get('/default-plans', subscription_controller_1.default.getDeafultSubscritionPlan);
SubscriptionRoute.post('/:planId/activate-free-trial', subscription_controller_1.default.activateFreeTrial);
SubscriptionRoute.put('/plan/:id', subscription_controller_1.default.updateSubscriptionPlan);
SubscriptionRoute.delete('/plan/:id', subscription_controller_1.default.deleteSubscriptionPlan);
SubscriptionRoute.get('/plan/:id', subscription_controller_1.default.getSubscriptionPlanById);
SubscriptionRoute.post('/:planId/activate', subscription_controller_1.default.subscribePlan);
SubscriptionRoute.post('/verify-payment', subscription_controller_1.default.activateUserPlanAfterPayment);
exports.default = SubscriptionRoute;
