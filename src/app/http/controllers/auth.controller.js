"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const auth_service_1 = __importDefault(require("../../services/auth.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const company_service_1 = __importDefault(require("../../services/company.service"));
const firebase_config_1 = require("../../../../library/surefy/src/config/firebase.config.js");
const catalog_service_1 = __importDefault(require("../../services/catalog.service"));
const auth_service_2 = __importDefault(require("../../services/auth.service.js"));
const fs = __importStar(require("fs"));
const fpoLeadImport_service_1 = require("../../services/fpoLeadImport.service");
class AuthController {
    constructor() {
        /**
         * POST /v1/auth/login
         * Login with email or phone
         */
        this.login = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { identifier, password } = req.body;
            if (!identifier || !password) {
                throw new HTTP400Error_1.default({ message: 'Identifier (email or phone) and password are required' });
            }
            const ipAddress = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
            const result = await auth_service_1.default.login({ identifier, password }, ipAddress);
            return (0, Controller_1.successResponse)(req, res, 'Login successful', result);
        });
        /**
         * POST /v1/auth/verify-otp
         * VERIFY OTP for password Reset
         */
        this.sendOtp = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { email } = req.body;
            if (!email) {
                throw new HTTP400Error_1.default({ message: 'Email is required' });
            }
            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const verifyOtp = await auth_service_1.default.sendOtp(email, otp);
            return (0, Controller_1.successResponse)(req, res, `OTP sent successfully to ${email}`, verifyOtp);
        });
        /**
         * POST /v1/verify-otp
         * Verify OTP for password reset
         */
        this.verifyOtp = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { email, otp } = req.body;
            if (!otp && !email) {
                throw new HTTP400Error_1.default({ message: 'OTP and email are required' });
            }
            const verifyOtp = await auth_service_1.default.verifyOtp(otp, email);
            return (0, Controller_1.successResponse)(req, res, 'OTP verified successfully', verifyOtp);
        });
        /**
         * POST /v1/companies
         * Onboard new company
         */
        this.onboard = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, email, phone, user } = req.body;
            console.log('Onboarding company with data:', { name, email, phone, user });
            if (!name || !email) {
                throw new HTTP400Error_1.default({ message: 'Name and email are required' });
            }
            if (!user || !user.name || !user.password || (!user.email && !user.phone)) {
                throw new HTTP400Error_1.default({
                    message: 'User details are required: name, password, and either email or phone',
                });
            }
            const result = await company_service_1.default.onboardCompany({
                name,
                email,
                phone,
                user,
            });
            // if(result){
            //   await sendEmail(
            //     email,
            //    'Welcome to Our Platform',
            //    `Hi ${name},\n\nWelcome to our platform! Your account has been created successfully. You can now log in using your Email: ${email} or Phone: ${phone}.\n\nBest regards,\nThe Soft 7 Team`,
            //   )
            // }
            return (0, Controller_1.successResponse)(req, res, 'Company and user created successfully', result, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * POST /v1/auth/register-company
         * Register new company along with admin user
         */
        /**
         * POST /v1/auth/register
         * Register new company user
         */
        this.register = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, email, phone, password } = req.body;
            // const permissions = ["dashboard", "inbox", "contact", "campaigns", "integrations", "manage", "gallery", "faq bot", "chatbot", "ai assistant", "flows", "developers", "reminder", "settings","templates","whatsapp-flows","chatbot","knowledge-base"]
            if (!name || !password) {
                throw new HTTP400Error_1.default({ message: 'Name and password are required' });
            }
            if (!email && !phone) {
                throw new HTTP400Error_1.default({ message: 'Either email or phone is required' });
            }
            const user = await auth_service_1.default.register({
                name,
                email,
                phone,
                password,
                role: 'user'
            });
            // if(user){
            //   await sendEmail(
            //     email,
            //    'Welcome to Our Platform',
            //    `Hi ${name},\n\nWelcome to our platform! Your account has been created successfully. You can now log in using your Email: ${email} or Phone: ${phone}.\n\nBest regards,\nThe Soft 7 Team`,
            //   )
            // }
            return (0, Controller_1.successResponse)(req, res, 'User registered successfully', user, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * POST /v1/auth/create-admin
         * Create admin/superadmin user (superadmin only)
         */
        this.createAdmin = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, email, phone, password, role, company_id } = req.body;
            if (!name || !password || !role) {
                throw new HTTP400Error_1.default({ message: 'Name, password, and role are required' });
            }
            if (!email && !phone) {
                throw new HTTP400Error_1.default({ message: 'Either email or phone is required' });
            }
            if (role !== 'admin' && role !== 'superadmin') {
                throw new HTTP400Error_1.default({ message: 'Role must be either admin or superadmin' });
            }
            const user = await auth_service_1.default.createAdminUser({
                name,
                email,
                phone,
                password,
                role,
                company_id,
            }, req.userId, req.userRole);
            return (0, Controller_1.successResponse)(req, res, `${role} user created successfully`, user, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/auth/profile
         * Get current user profile
         */
        this.getProfile = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const result = await auth_service_1.default.getProfile(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'Profile retrieved successfully', result);
        });
        /**
         * POST /v1/auth/change-password
         * Change user password
         */
        this.changePassword = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { current_password, new_password } = req.body;
            if (!current_password || !new_password) {
                throw new HTTP400Error_1.default({ message: 'Current password and new password are required' });
            }
            if (new_password.length < 6) {
                throw new HTTP400Error_1.default({ message: 'New password must be at least 6 characters long' });
            }
            const result = await auth_service_1.default.changePassword(req.userId, current_password, new_password);
            return (0, Controller_1.successResponse)(req, res, result.message);
        });
        /**
         * POST /v1/auth/fpo-leads/import
         * Form-data fields: file (.xlsx/.xls/.csv), phone_number_id and fpo_phone_number.
         */
        this.importFpoLeads = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const file = req.file;
            const { phone_number_id, fpo_phone_number } = req.body;
            if (!file) {
                throw new HTTP400Error_1.default({ message: 'Excel file is required' });
            }
            if (!phone_number_id) {
                throw new HTTP400Error_1.default({ message: 'phone_number_id is required' });
            }
            try {
                if (!fpo_phone_number)
                    throw new HTTP400Error_1.default({ message: 'fpo_phone_number is required' });
                const result = await (0, fpoLeadImport_service_1.submitFpoLeadImport)({
                    file: await fs.promises.readFile(file.path), phoneNumberId: phone_number_id, uploadingFpoPhone: fpo_phone_number,
                });
                return (0, Controller_1.successResponse)(req, res, result.queued ? 'FPO leads import queued' : 'FPO leads import completed', result, result.queued ? HttpStatusCode_1.HttpStatusCode.ACCEPTED : HttpStatusCode_1.HttpStatusCode.CREATED);
            }
            finally {
                if (fs.existsSync(file.path)) {
                    fs.unlinkSync(file.path);
                }
            }
        });
        /** GET /v1/auth/fpo-leads/import/sample */
        this.downloadFpoLeadsTemplate = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const role = String(req.query.role || '').trim().toLowerCase() === 'vle' ? 'vle' : 'fpo';
            const buffer = auth_service_1.default.generateFpoLeadsTemplate(role);
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename=${role}_leads_import_sample.xlsx`);
            res.send(buffer);
        });
        this.storedChatSession = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            console.log("Requests bodies", req.body);
            const { session_data } = req.body;
            if (!session_data) {
                return res.status(200).json({ success: false, message: "Sessions required" });
            }
            console.log("Session Data", session_data);
            const result = await auth_service_1.default.storedChatSession(session_data.phone_number, session_data);
            return res.status(200).json(result);
        });
        this.checkExistUser = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const sessionData = req.body?.session_data;
            const phoneNumber = typeof sessionData === 'string'
                ? sessionData
                : sessionData?.phone_number;
            if (typeof phoneNumber !== 'string' || !phoneNumber.trim()) {
                throw new HTTP400Error_1.default({
                    message: 'session_data must be a phone number string or an object with a non-empty phone_number string',
                });
            }
            const data = await auth_service_1.default.checkExistUser(phoneNumber.trim());
            if (!data) {
                return res.status(200).json({ success: false, message: "User not found", data });
            }
            return res.status(200).json({ success: true, message: "User retrived successfully", data });
        });
    }
    async forgotPassword(req, res) {
        const { token, newPassword } = req.body;
        const result = await auth_service_1.default.resetPassword(token, newPassword);
        return (0, Controller_1.successResponse)(req, res, 'Password reset successfully', result);
    }
    async verify(req, res) {
        return res.status(200).json({
            success: false,
            message: "Service is healthy",
            data: {
                status: "UP",
                database: "Connected",
                timestamp: new Date().toISOString()
            }
        });
    }
    async uploadMedia(req, res) {
        const file = req.file;
        console.log("File", file);
        if (file) {
            const media_url = await (0, firebase_config_1.uploadImage)(file);
            console.log("Media", media_url);
            return res.status(200).json({ success: true, message: "Media upload successfully", media_url: media_url });
        }
    }
    async getVariantByCategory(req, res) {
        const { session_data } = req.body;
        const { category, catalog_id, sub_category, brand, min_price, max_price } = session_data;
        const filters = { sub_category, brand, min_price, max_price };
        // Remove undefined filters
        Object.keys(filters).forEach(key => filters[key] === undefined && delete filters[key]);
        console.log(`🔍 API check-category: category="${category}", catalog_id="${catalog_id}", filters=`, JSON.stringify(filters));
        const data = await catalog_service_1.default.getProductVariants(category, catalog_id, filters);
        console.log(`🔍 API response: success=${data.success}, data_count=${data.data?.length || 0}, did_you_mean=${data.did_you_mean?.length || 0}`);

        // Add user-friendly message if no products found
        if (!data.success && !data.did_you_mean?.length) {
            data.message = `No products found for "${category}". Try a different product name or browse categories.`;
        } else if (!data.success && data.did_you_mean?.length) {
            data.message = `No exact match. Did you mean "${data.did_you_mean[0]}"?`;
        }

        return res.status(200).json(data);
    }
    async userRegister(req, res) {
        const { session_data } = req.body;
        const data = await auth_service_2.default.registerData(session_data);
        return res.status(200).json(data);
    }
}
exports.default = new AuthController();
