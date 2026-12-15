"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const company_repository_1 = __importDefault(require("../repository/company.repository.js"));
const auth_middleware_1 = require("../../../library/surefy/src/middleware/auth.middleware.js");
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const HTTP403Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP403Error.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const auth_service_1 = __importDefault(require("./auth.service"));
const user_model_1 = __importDefault(require("../models/user.model"));
const company_model_1 = __importDefault(require("../models/company.model"));
const subscription_model_1 = __importDefault(require("../models/subscription.model"));
const userPlans_model_1 = __importDefault(require("../models/userPlans.model"));
const utils_1 = require("../../utils");
class CompanyService {
    /**
     * Onboard new company with initial user
     */
    async onboardCompany(data) {
        // Check if email already exists
        const existingCompany = await company_repository_1.default.findByEmail(data.email);
        if (existingCompany) {
            throw new HTTP400Error_1.default({ message: 'Company with this email already exists' });
        }
        // Extract user data before creating company
        const userData = data.user;
        const { user, ...companyData } = data;
        // Create company (without user field)
        const company = await company_repository_1.default.create(companyData);
        // Generate company key for secure authentication
        const companyKey = (0, auth_middleware_1.generateCompanyKey)(company.id, process.env.API_KEY_SALT || '');
        // Create initial user if user data is provided
        let createdUser = null;
        if (userData) {
            createdUser = await auth_service_1.default.register({
                name: userData.name,
                company_id: company.id,
                email: userData.email,
                phone: userData.phone,
                password: userData.password,
                role: 'admin',
            });
        }
        // const freePlan = await subscriptionModel.createFreePlan(createdUser.id, company.id);
        // Return company with key and user (only returned once during onboarding)
        return {
            company: {
                ...company,
            },
            user: createdUser,
            apiKey: company.api_key,
            companyKey: companyKey,
            // freePlan: freePlan,
        };
    }
    async getCompanyDetails(companyId) {
        const companyDetails = await company_model_1.default.findById(companyId);
        return companyDetails;
    }
    /**
     * Get Notification Stats for User
     */
    // async getNotificationStats(userId: string) {
    //   const stats = await userModel.getNotificationStats(userId);
    //   return stats;
    // }
    /**
     * Get company details
     */
    async getCompanyById(id) {
        const company = await company_repository_1.default.findById(id);
        if (!company) {
            throw new HTTP404Error_1.default({ message: 'Company not found' });
        }
        return company;
    }
    async getUserStats(userId) {
        const userStats = await company_repository_1.default.getUserStats(userId);
        return userStats;
    }
    /**
     * Update company
     */
    async updateCompany(companyId, data) {
        const company = await this.getCompanyById(companyId);
        if (company) {
            return company_repository_1.default.update(companyId, data);
        }
    }
    /**
     * Delete company
     */
    async deleteCompany(companyId) {
        await this.getCompanyById(companyId);
        return company_repository_1.default.delete(companyId);
    }
    /**
     * Get all companies
     */
    async getAllCompanies(filters = {}) {
        return company_repository_1.default.getAll(filters);
    }
    /**
     * Regenerate company API keys
     */
    async regenerateKeys(companyId, user) {
        // Authorization check
        if (user.role === 'company' && user.company_id !== companyId) {
            throw new HTTP403Error_1.default({ message: 'Unauthorized access to company credentials' });
        }
        // Get company details
        const company = await this.getCompanyById(companyId);
        // Generate company key using the same deterministic HMAC function
        const companyKey = (0, auth_middleware_1.generateCompanyKey)(company.id, process.env.API_KEY_SALT || '');
        // Return both keys
        return {
            apiKey: company.api_key,
            companyKey: companyKey,
        };
    }
    async getDashboardStats(companyId, userId) {
        console.log('Fetching dashboard stats for companyId:', companyId); // Debug log
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        const stats = await company_model_1.default.getDashboardStats(companyId, userId, user.role);
        return stats;
    }
    async getAllUsers(userId, companyId, role) {
        console.log('Fetching users for companyId:', companyId, 'with role filter:', role); // Debug log
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        const users = await user_model_1.default.findAllUserByCompanyId(companyId, user.role, role);
        return users;
    }
    async getUserById(userId) {
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        else {
            return user;
        }
    }
    // async updateCompanyUser(userId: string, data: any) {
    //   const { assigned_plan } = data;
    //   //1. check if user have existing plans
    //   //2. check if user have exists subscription plan match the subscriptonPlanId === planId
    //   //3. if user have existingPlans want to add newPlan then calculate the existing days in the existing plan and in new plan to set endDate startDate
    //   const user = await userModel.findById(userId);
    //   if (!user) {
    //     throw new HTTP404Error({ message: 'User not found' });
    //   }
    //   // Handle assigned_plan update if provided
    //   if (assigned_plan) {
    //     const existingPlan = await userPlansModel.findPlanByUserId(userId);
    //     // Settle
    //     // if (existingPlan) {
    //     //   throw new HTTP400Error({ message: 'Active plan already exists for this user' });
    //     // }
    //     if (existingPlan && existingPlan.subscription_id === assigned_plan) {
    //       throw new HTTP400Error({ message: 'User is already assigned to this subscription plan' });
    //     }
    //     const subscriptionPlanDetails = assigned_plan ? await subscriptionModel.findPlans(assigned_plan, true) : null;
    //     if (assigned_plan && !subscriptionPlanDetails) {
    //       throw new HTTP400Error({ message: 'Assigned subscription plan not found or not active' });
    //     }
    //     let userPlan = null;
    //     if (!existingPlan) {
    //       userPlan = await this.activateUserPlan(userId, subscriptionPlanDetails);
    //     }
    //     if (existingPlan.billing_cycle !== 'Free' && subscriptionPlanDetails) {
    //       // Settle existing plan if it's not a free trial
    //       userPlan = await this.settleUserPlan(existingPlan.id, subscriptionPlanDetails, existingPlan, user.company_id);
    //     } else if (subscriptionPlanDetails || existingPlan.billing_cycle === 'Free') {
    //       //Assigned new plan if existing plan is free trial or new assigned plan is free trial
    //       userPlan = await this.activateUserPlan(userId, subscriptionPlanDetails);
    //     }
    //     console.log("UserPlan",userPlan)
    //     // 🔥 CRITICAL FIX
    //     if (userPlan) {
    //       data.assigned_plan = userPlan.id;
    //     }
    //     const updatedUserPlan = await userModel.update(userId, data);
    //     return updatedUserPlan;
    //   }
    //   const updatedUser = await userModel.update(userId, data);
    //   return updatedUser;
    // }
    // async updateCompanyUser(userId: string, data: any) {
    //   const { assigned_plan } = data;
    //   const user = await userModel.findById(userId);
    //   if (!user) {
    //     throw new HTTP404Error({ message: 'User not found' });
    //   }
    //   if (!assigned_plan) {
    //     return await userModel.update(userId, data);
    //   }
    //   // 1. Get existing plan
    //   const existingPlan = await userPlansModel.findPlanByUserId(userId);
    //   // 2. Prevent same plan reassignment
    //   if (existingPlan && existingPlan.subscription_id === assigned_plan) {
    //     throw new HTTP400Error({
    //       message: 'User is already assigned to this subscription plan',
    //     });
    //   }
    //   // 3. Get new plan details
    //   const subscriptionPlanDetails = await subscriptionModel.findPlans(assigned_plan, true);
    //   if (!subscriptionPlanDetails) {
    //     throw new HTTP400Error({
    //       message: 'Assigned subscription plan not found or not active',
    //     });
    //   }
    //   let userPlan = null;
    //   // =========================
    //   // 🎯 CASE HANDLING
    //   // =========================
    //   // ✅ Case 1: No existing plan
    //   if (!existingPlan) {
    //     userPlan = await this.activateUserPlan(userId, subscriptionPlanDetails, null, user.company_id);
    //   }
    //   // ✅ Case 2: Existing FREE plan → replace directly
    //   else if (existingPlan.billing_cycle === 'Free') {
    //     userPlan = await this.activateUserPlan(userId, subscriptionPlanDetails, existingPlan, user.company_id);
    //   }
    //   // ✅ Case 3: Existing PAID plan → settle (carry forward)
    //   else {
    //     userPlan = await this.settleUserPlan(existingPlan.id, subscriptionPlanDetails, existingPlan, user.company_id);
    //   }
    //   // =========================
    //   console.log('UserPlan', userPlan);
    //   if (userPlan) {
    //     data.assigned_plan = userPlan.id;
    //   }
    //   return await userModel.update(userId, data);
    // }
    async updateCompanyUser(userId, data) {
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        return await user_model_1.default.update(userId, data);
    }
    async createUserPlan(userId, companyId, planData, razorPayDetails) {
        const { plan_name, price, billing_cycle, features } = planData;
        const { limits, usage } = (0, utils_1.transformFeatures)(features);
        console.log('Transformed limits:', limits);
        console.log('Transformed usage:', usage);
        const durationDays = billing_cycle === 'Monthly' ? 30 : billing_cycle === 'Yearly' ? 365 : 3;
        const startDate = new Date();
        const endDate = new Date(startDate);
        if (billing_cycle === 'Monthly') {
            endDate.setMonth(endDate.getMonth() + 1);
        }
        else if (billing_cycle === 'Yearly') {
            endDate.setFullYear(endDate.getFullYear() + 1);
        }
        else if (billing_cycle === 'Free') {
            endDate.setDate(endDate.getDate() + 3);
        }
        const newUserPlan = await userPlans_model_1.default.create({
            user_id: userId,
            company_id: companyId,
            plan_name,
            price,
            billing_cycle,
            razorpayOrderId: razorPayDetails.id,
            status: 'pending',
            start_date: startDate,
            end_date: endDate,
            limits: JSON.stringify(limits), // JSONB
            usage: JSON.stringify(usage), // JSONB
            active: false,
            duration_days: durationDays,
        });
        return newUserPlan;
    }
    async activateUserPlan(userId, planData, existingUserPlan, companyId) {
        console.log('Activing Plan', userId, planData);
        if (!planData) {
            console.error('planData is undefined ❌');
            throw new Error('planData is required');
        }
        const { plan_name, price, billing_cycle, features } = planData;
        if (existingUserPlan) {
            await userPlans_model_1.default.update(existingUserPlan.id, { active: false });
        }
        const durationDays = billing_cycle === 'Monthly' ? 30 : billing_cycle === 'Yearly' ? 365 : 3;
        const { limits, usage } = (0, utils_1.transformFeatures)(features);
        console.log('Transformed limits:', limits);
        console.log('Transformed usage:', usage);
        const startDate = new Date();
        const endDate = new Date(startDate);
        if (billing_cycle === 'Monthly') {
            endDate.setMonth(endDate.getMonth() + 1);
        }
        else if (billing_cycle === 'Yearly') {
            endDate.setFullYear(endDate.getFullYear() + 1);
        }
        else if (billing_cycle === 'Free') {
            endDate.setDate(endDate.getDate() + 3);
        }
        const newUserPlan = await userPlans_model_1.default.create({
            user_id: userId,
            company_id: companyId,
            plan_name,
            price,
            billing_cycle,
            status: 'COMPLETED',
            start_date: startDate,
            end_date: endDate,
            subscription_id: planData.id,
            active: true,
            limits: JSON.stringify(limits), // JSONB
            usage: JSON.stringify(usage), // JSONB
            duration_days: durationDays,
        });
        await user_model_1.default.update(userId, { assigned_plan: newUserPlan.id });
        return newUserPlan;
    }
    //   async settleUserPlan(
    //   userPlanId: string,
    //   planData: any,
    //   existingUserPlan: any,
    //   companyId: string
    // ) {
    //   const now = new Date();
    //   // 1. Calculate remaining days
    //   const endDate = new Date(existingUserPlan.end_date);
    //   let remainingDays = 0;
    //   if (endDate > now) {
    //     remainingDays = Math.ceil(
    //       (endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
    //     );
    //   }
    //   // 2. Calculate remaining value from old plan
    //   const oldPlanDuration = existingUserPlan.duration_days;
    //   const oldPlanPrice = existingUserPlan.price;
    //   const oldPerDayPrice = oldPlanPrice / oldPlanDuration;
    //   const remainingValue = remainingDays * oldPerDayPrice;
    //   // 3. Convert value into new plan days
    //   const newPlanDuration = planData.duration_days;
    //   const newPlanPrice = planData.price;
    //   const newPerDayPrice = newPlanPrice / newPlanDuration;
    //   const extraDays = Math.floor(remainingValue / newPerDayPrice);
    //   const finalDays = newPlanDuration + extraDays;
    //   // 4. Deactivate old plan
    //   await userPlansModel.query().patch({
    //     is_active: false,
    //     ended_at: now,
    //   }).where({ id: userPlanId });
    //   // 5. Create new plan
    //   const newStartDate = now;
    //   const newEndDate = new Date();
    //   newEndDate.setDate(newEndDate.getDate() + finalDays);
    //   const newUserPlan = await userPlansModel.query().insert({
    //     user_id: existingUserPlan.user_id,
    //     company_id: companyId,
    //     subscription_id: planData.id,
    //     start_date: newStartDate,
    //     end_date: newEndDate,
    //     duration_days: finalDays,
    //     price: planData.price,
    //     is_active: true,
    //   });
    //   return newUserPlan;
    // }
    async settleUserPlan(userPlanId, planData, existingUserPlan, companyId) {
        const now = new Date();
        // Calculate remaining days
        const endDate = new Date(existingUserPlan.end_date);
        let remainingDays = 0;
        if (endDate > now) {
            remainingDays = Math.ceil((endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        }
        const { limits, usage } = (0, utils_1.transformFeatures)(planData.features);
        const finalDays = planData.billing_cycle === 'Monthly'
            ? 30 + remainingDays
            : planData.billing_cycle === 'Yearly'
                ? 365 + remainingDays
                : remainingDays;
        // ✅ Calculate end date
        const newEndDate = new Date(now);
        newEndDate.setDate(newEndDate.getDate() + finalDays);
        // (Optional but recommended) deactivate old plan
        await userPlans_model_1.default.update(existingUserPlan.id, { active: false, end_date: now });
        const newUserPlan = await userPlans_model_1.default.create({
            user_id: existingUserPlan.user_id,
            company_id: companyId,
            plan_name: planData.plan_name,
            price: planData.price,
            billing_cycle: planData.billing_cycle,
            status: 'COMPLETED',
            subscription_id: planData.id,
            active: true,
            limits: JSON.stringify(limits),
            usage: JSON.stringify(usage),
            start_date: now,
            end_date: newEndDate,
            duration_days: finalDays,
        });
        return newUserPlan;
    }
    async getcompanySubscriptions(userId, companyId) {
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP404Error_1.default({ message: 'User not found' });
        }
        const companySubscritions = await userPlans_model_1.default.findCompanyActiveSubscriptions(userId, companyId, user.role);
        return companySubscritions;
    }
    /**
     * Create user under company
     */
    async createUser(companyId, userData) {
        const existingUser = await user_model_1.default.findByEmail(userData.email);
        if (existingUser) {
            throw new HTTP400Error_1.default({ message: 'User with this email already exists' });
        }
        if (!companyId) {
            throw new HTTP400Error_1.default({ message: 'Company ID is required to create user' });
        }
        // const newUserPlan = await this.createU
        let createdUser = null;
        if (userData) {
            createdUser = await auth_service_1.default.register({
                name: userData.name,
                company_id: companyId,
                email: userData.email,
                phone: userData.phone,
                password: userData.password,
                role: userData.role,
                user_role: userData.user_role
            });
        }
        //Company Subscription Plan
        if (userData.assigned_plan) {
            const subscriptionPlanDetails = userData.assigned_plan
                ? await subscription_model_1.default.findPlans(userData.assigned_plan, true)
                : null;
            if (!subscriptionPlanDetails) {
                throw new HTTP400Error_1.default({ message: 'Assigned subscription plan not found' });
            }
            const activatedUserPlan = await this.activateUserPlan(createdUser.id, subscriptionPlanDetails, companyId);
            if (!activatedUserPlan) {
                throw new HTTP400Error_1.default({ message: 'Failed to activate subscription plan for the user' });
            }
            await user_model_1.default.update(createdUser.id, { assigned_plan: activatedUserPlan.id });
        }
        // if (subscriptionPlanDetails) {
        //   const activatedUserPlan = await this.activateUserPlan(createdUser.id, subscriptionPlanDetails, companyId);
        //   if (!activatedUserPlan) {
        //     throw new HTTP400Error({ message: 'Failed to activate subscription plan for the user' });
        //   }
        //   await userModel.update(createdUser.id, { assigned_plan: activatedUserPlan.id });
        // }
        return createdUser;
    }
    async deleteUserById(userId) {
        const deleteUser = await user_model_1.default.delete(userId);
        return deleteUser;
    }
    async updateUser(userId, data) {
        const updateUser = await user_model_1.default.update(userId, data);
        return updateUser;
    }
}
exports.default = new CompanyService();
