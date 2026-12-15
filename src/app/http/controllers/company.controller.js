"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const company_service_1 = __importDefault(require("../../services/company.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const userPlans_model_1 = __importDefault(require("../../models/userPlans.model"));
const company_service_2 = __importDefault(require("../../services/company.service.js"));
const utils_1 = __importDefault(require("../../../utils"));
class CompanyController {
    constructor() {
        /**
         * POST /v1/companies
         * Onboard new company
         */
        this.onboard = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, email, phone, domain, status, business_id, webhook_url, meta_config, settings, initial_credit, user } = req.body;
            if (!name || !email) {
                throw new HTTP400Error_1.default({ message: 'Name and email are required' });
            }
            if (!user || !user.name || !user.password || (!user.email && !user.phone)) {
                throw new HTTP400Error_1.default({
                    message: 'User details are required: name, password, and either email or phone'
                });
            }
            const result = await company_service_1.default.onboardCompany({
                name,
                email,
                phone,
                domain,
                status,
                business_id,
                webhook_url,
                meta_config,
                settings,
                initial_credit,
                user,
            });
            if (result) {
                await (0, utils_1.default)(email, 'Welcome to Our Platform', `Hi ${name},\n\nWelcome to our platform! Your account has been created successfully. You can now log in using your Email: ${email} or Phone: ${phone}.\n\nBest regards,\nThe Soft 7 Team`);
            }
            return (0, Controller_1.successResponse)(req, res, 'Company and user created successfully', result, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        this.getCompanyDetails = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const companyDetails = await company_service_2.default.getCompanyDetails(req.companyId);
            return (0, Controller_1.successResponse)(req, res, "Company Retrived successfully", companyDetails, HttpStatusCode_1.HttpStatusCode.ACCEPTED);
        });
        /**
         * GET /v1/companies/:id
         * Get company details
         */
        this.getById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const company = await company_service_1.default.getUserById(id);
            return (0, Controller_1.successResponse)(req, res, 'Company retrieved successfully', company);
        });
        this.getUserStats = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            console.log("User Id", req.userId);
            const userStats = await company_service_1.default.getUserStats(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'User Stats retrieved successfully', userStats);
        });
        this.getUserDetails = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            // console.log("User Id",req.userId!)
            const { userId } = req.params;
            const userStats = await company_service_1.default.getUserStats(userId);
            return (0, Controller_1.successResponse)(req, res, 'User Stats retrieved successfully', userStats);
        });
        /**
         * GET /v1/companies
         * Get all companies
         */
        this.getAll = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const companies = await company_service_1.default.getAllCompanies();
            return (0, Controller_1.successResponse)(req, res, 'Companies retrieved successfully', companies);
        });
        /**
         * PUT /v1/companies/:id
         * Update company
         */
        this.updateCompany = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const company = await company_service_1.default.updateCompany(req.companyId, req.body);
            return (0, Controller_1.successResponse)(req, res, 'Company updated successfully', company);
        });
        /**
         * DELETE /v1/companies/:id
         * Delete company
         */
        this.deleteCompany = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            await company_service_1.default.deleteCompany(req.companyId);
            return (0, Controller_1.successResponse)(req, res, 'Company deleted successfully');
        });
        /**
         * POST /v1/companies/user
         * Create user under company
         */
        this.createUser = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, email, phone, password, role, assigned_plan, user_role } = req.body;
            // console.log("Creating user with data:",{name,email,phone,role})
            if (!name || !email || !password || !user_role) {
                throw new HTTP400Error_1.default({ message: 'Name, email, and password are required' });
            }
            const createdUser = await company_service_1.default.createUser(req.companyId, { name, email, phone, password, role, assigned_plan, user_role });
            return (0, Controller_1.successResponse)(req, res, 'User created successfully', createdUser);
        });
        /**
         * GET /v1/user/notifications
         */
        // getNotifications = tryCatchAsync(async(req:AuthRequest,res:Response)=>{
        //   const notifications = await CompanyService.getNotifications(req.userId!)
        //   return successResponse(req,res, 'User notifications retrieved successfully', notifications)
        // })
        /**
         * POST /v1/companies/:id/regenerate-keys
         * Regenerate company API keys
         */
        this.regenerateKeys = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const user = {
                role: req.userRole,
                company_id: req.companyId,
            };
            const keys = await company_service_1.default.regenerateKeys(id, user);
            return (0, Controller_1.successResponse)(req, res, 'API credentials retrieved successfully', keys);
        });
        this.getdashboardStats = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            console.log("Fetching dashboard stats for companyId:", req.companyId); // Debug log
            const stats = await company_service_1.default.getDashboardStats(req.companyId, req.userId);
            return (0, Controller_1.successResponse)(req, res, 'Dashboard stats retrieved successfully', stats);
        });
        this.getAllUsers = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { role } = req.query;
            console.log("Fetching users with role filter:", role); // Debug log
            const users = await company_service_1.default.getAllUsers(req.userId, req.companyId, role);
            return (0, Controller_1.successResponse)(req, res, 'Users retrieved successfully', users);
        });
        this.getAdminUsers = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const users = await company_service_1.default.getAllUsers(req.userId, req.companyId);
            const adminUsers = users.filter((user) => user.role === 'admin');
            return (0, Controller_1.successResponse)(req, res, 'Admin users retrieved successfully', adminUsers);
        });
        this.getUser = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const user = await company_service_1.default.getUserById(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'User retrieved successfully', user);
        });
        this.updateCompanyUser = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, email, phone, permissions, assigned_plan } = req.body;
            const { id } = req.params;
            const updatedUser = await company_service_1.default.updateCompanyUser(id, { name, email, phone, permissions, assigned_plan });
            return (0, Controller_1.successResponse)(req, res, 'User updated successfully', updatedUser);
        });
        // async updateCompanyUser(req:AuthRequest,res:Response){
        //   const 
        // }
    }
    //   razorpayOrderId: "order_SgA55nIqCKdwUs"
    // razorpayPaymentId: "pay_SgA5A5oB9Btmgy"
    // razorpaySignature: "adac4d8719b1813682dfcbc4ade953903f69ab75bf7c09ca47ce9c3bd51ab17b"
    // subscribePlan = tryCatchAsync(async(req:AuthRequest,res:Response)=>{
    //   const {planId} = req.params
    //   console.log("Subscribing to plan with query:", planId) // Debug log
    //   const userPlan = await userPlansModel.getPlanByUserId(req.userId!)
    //   if(userPlan){
    //     throw new HTTP400Error({message: 'User Plan already exists'})
    //   }
    //   const planData = await subscriptionModel.findById(planId as string)
    //   if(!planData){
    //     throw new HTTP400Error({message: 'Subscription Plan not found'})
    //   }
    //   const subscribePlan = await CompanyService.createUserPlan(req.userId!, planData)
    //   return successResponse(req,res, 'Plan subscribed successfully', subscribePlan)
    // })
    async getUserPlan(req, res) {
        const { userId } = req.params;
        console.log("UserId", userId);
        const userPlan = await userPlans_model_1.default.getUserPlan(userId);
        if (!userPlan) {
            return (0, Controller_1.successResponse)(req, res, 'No active plan for user', null);
        }
        return (0, Controller_1.successResponse)(req, res, 'User plan retrieved successfully', userPlan);
    }
    async checkUserPlanStatus(req, res) {
        try {
            console.log("Checking user plan status for userId:", req.userId);
            const userPlan = await userPlans_model_1.default.getUserPlan(req.userId);
            if (!userPlan) {
                return (0, Controller_1.successResponse)(req, res, 'No Active Plan found', userPlan);
            }
            return (0, Controller_1.successResponse)(req, res, 'User has an active plan', userPlan);
        }
        catch (error) {
            return res.status(error.statusCode || 500).json({
                success: false,
                message: error.message || 'Something went wrong',
            });
        }
    }
    async getUserById(req, res) {
        const { userId } = req.params;
        const user = await company_service_1.default.getUserById(userId);
        return (0, Controller_1.successResponse)(req, res, "User retrieved successfully", user);
    }
    async deleteCompanyUser(req, res) {
        const { id } = req.params;
        const deleteUser = await company_service_1.default.deleteUserById(id);
        return (0, Controller_1.successResponse)(req, res, 'Company User deleted successfully', deleteUser);
    }
    async getReminders(req, res) {
        return (0, Controller_1.successResponse)(req, res, "No reminder for now", HttpStatusCode_1.HttpStatusCode.OK);
    }
    async getCompaniesSubscription(req, res) {
        const companySubscriptions = await company_service_2.default.getcompanySubscriptions(req.userId, req.companyId);
        return (0, Controller_1.successResponse)(req, res, "Company User Active subscriptions plans", companySubscriptions, HttpStatusCode_1.HttpStatusCode.OK);
    }
    async updateUser(req, res) {
        const { userId } = req.params;
        const company = await company_service_1.default.updateUser(userId, req.body);
        return (0, Controller_1.successResponse)(req, res, 'User updated successfully', company);
    }
    ;
}
exports.default = new CompanyController();
