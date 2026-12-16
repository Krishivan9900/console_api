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
const user_model_1 = __importDefault(require("../models/user.model"));
const company_model_1 = __importDefault(require("../models/company.model"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const HTTP401Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP401Error.js"));
const bcrypt = __importStar(require("bcrypt"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const utils_1 = __importDefault(require("../../utils"));
const passwordReset_model_1 = __importDefault(require("../models/passwordReset.model"));
const crypto_1 = __importDefault(require("crypto"));
const storesSession_model_1 = __importDefault(require("../models/storesSession.model"));
const chatSession_model_1 = __importDefault(require("../models/chatSession.model"));
const user_model_2 = __importDefault(require("../models/user.model"));
const phoneNumber_model_1 = __importDefault(require("../models/phoneNumber.model"));
const productGroup_model_1 = __importDefault(require("../models/productGroup.model"));
const productVariant_model_1 = __importDefault(require("../models/productVariant.model"));
const axios_1 = __importDefault(require("axios"));
const contact_model_1 = __importDefault(require("../models/contact.model"));
const utils_2 = require("../../utils");
const XLSX = __importStar(require("xlsx"));
const fpoLeadImportFormat_1 = require("./fpoLeadImportFormat");
const { findDashboardUploader } = require('./dashboardUploader');
class AuthService {
    constructor() {
        this.JWT_SECRET = process.env.JWT_SECRET || '1234';
        this.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
    }
    /**
     * Login with email or phone number
     */
    async login(credentials, ipAddress) {
        // const { identifier, password } = credentials;
        const { identifier, password } = credentials;
        if (!identifier || !password) {
            throw new HTTP400Error_1.default({ message: 'Identifier and password are required' });
        }
        // Find user by email or phone
        const user = await user_model_1.default.findByEmailOrPhone(identifier);
        if (!user) {
            throw new HTTP401Error_1.default({ message: 'Invalid credentials' });
        }
        // Check if user is active
        if (user.status !== 'active') {
            throw new HTTP401Error_1.default({ message: 'Account is not active' });
        }
        // Verify password
        const isPasswordValid = await bcrypt.compare(password, user.password);
        if (!isPasswordValid) {
            throw new HTTP401Error_1.default({ message: 'Invalid credentials' });
        }
        // Get company details if user has company_id
        let company = null;
        if (user.company_id) {
            company = await company_model_1.default.findById(user.company_id);
        }
        // Update last login
        await user_model_1.default.updateLastLogin(user.id, ipAddress);
        // Generate JWT token
        const token = this.generateToken({
            userId: user.id,
            email: user.email,
            phone: user.phone,
            role: user.role,
            companyId: user.company_id,
        });
        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        return {
            // user: userWithoutPassword,
            // company,
            token,
            expiresIn: this.JWT_EXPIRES_IN,
        };
    }
    // {
    // "id": "4e9c6c07-d5c5-4257-a4a6-3f301bdbc2ac",
    // "name": "parth",
    // "role": "farmer",
    // "email": "parthvichare8@gmail.com",
    // "photo": "https://storage.googleapis.com/krishione-dashboard.appspot.com/2276414856464447_1784090816741.jpg",
    // "location": {
    //   "latitude": 19.0234466,
    //   "longitude": 72.8644724
    // },
    // "phone_number": "919372597458",
    //   POST:https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/register-user
    // {
    //   "_id": {
    //     "$oid": "639d60ae2c2da10008d775ec"
    //   },
    //   "farming_mode": "Agriculture",
    //   "created_by": "micro-entrepreneur",
    //   "userType": "farmer",
    //   "full_address": "XP29+QG Gangadevi Pally, Telangana, India",
    //   "pincode": "506330",
    //   "village": "machapur",
    //   "sub_distric": "Gangadevi Pally",
    //   "district": "Warangal",
    //   "state": "Telangana",
    //   "mobile_number": "9908863390",
    //   "photo": "https://firebasestorage.googleapis.com/v0/b/krishivan-app.appspot.com/o/users%2FzUBZiGjUldguExYs6QQAIwnJwgv1.jpg?alt=media&token=9bd1fa82-1ec0-47e3-8b2e-8b842aabc283",
    //   "role": "farmer",
    //   "dob": "1998-07-14 0:00:00",
    //   "gender": "Male",
    //   "last_name": "anil",
    //   "first_name": "singireddy",
    //   "user_id": "zUBZiGjUldguExYs6QQAIwnJwgv1",
    //   "coordinates": {
    //     "type": "type",
    //     "coordinates": [
    //       79.7187787,
    //       17.9519822
    //     ]
    //   },
    //   "created_at": {
    //     "$numberLong": "1671258286932"
    //   },
    //   "isDeleted": false,
    //   "id": "FR48314814",
    //   "createdById": "QVgmybHDDghAZZtWBj6mL7eyRbu2",
    //   "sequence_value": 0,
    //   "isMigrated": true,
    //   "languages": [
    //     "te",
    //     "hi",
    //     "en"
    //   ],
    //   "primary_language": "te"
    // }
    /**
     * REGISTER krishivan user
     */
    async registerkrishivanUser(data) {
        const location = (0, utils_2.getRegistrationLocation)(data);
        const address = {
            full_address: location.full_address,
            state: location.state,
            district: location.district,
            sub_distric: location.subdistrict,
            village: location.village,
            pincode: location.pincode,
        };
        const hasAddress = Object.values(address).some(value => value !== null);
        const payload = {
            ...data,
            mobile_number: (0, utils_2.normalizeRegistrationPhoneNumber)(data.mobile_number) || null,
            ...(hasAddress ? address : {}),
            ...(hasAddress && data.kyc_data && typeof data.kyc_data === 'object' ? {
                kyc_data: { ...data.kyc_data, address: { ...data.kyc_data.address, ...address } },
            } : {}),
            ...(location.latitude !== null && location.longitude !== null ? {
                coordinates: { type: 'Point', coordinates: [location.longitude, location.latitude] },
            } : {}),
        };
        const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
        if (!internalApiKey) {
            throw new Error('KRISHIVAN_INTERNAL_API_KEY must be configured.');
        }
        const requestConfig = {
            timeout: 10000,
            headers: {
                'X-Internal-Api-Key': internalApiKey,
                'Content-Type': 'application/json'
            }
        };
        try {
            const response = await axios_1.default.post('https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/register-user', payload, requestConfig);
            return response.data;
        }
        catch (error) {
            if (error.response?.status === 409 && payload.mobile_number) {
                const existingResponse = await axios_1.default.post('https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/check-user', { mobile_number: payload.mobile_number }, requestConfig);
                const existingUser = existingResponse.data?.data;
                if (!existingUser?.user_id) {
                    throw new HTTP400Error_1.default({ message: 'Mobile number is already registered, but Krishivan did not return its user_id' });
                }
                return {
                    success: true,
                    alreadyRegistered: true,
                    message: error.response.data.message,
                    data: existingUser,
                };
            }
            throw error; // only throw unexpected errors
        }
    }
    /**
     * REGISTER user
     */
    // async registerUser(
    //   companyDetails: any,
    //   data: any,
    //   parent_user_id?: any
    // ) {
    //   console.log("User register",data,companyDetails)
    //   const company = data.company_details || {};
    //   const role = data.role || "FPO";
    //   const name =
    //     data.name ||
    //     company.trade_name ||
    //     company.legal_name;
    //   const phone_number = data.phone_number;
    //   const state =
    //     company.state || null;
    //   const state_info =
    //     company.state_info || null;
    //   const location =
    //     data.location || {};
    //   const native_language =
    //     data.native_language || null;
    //   const photo =
    //     data.photo || null;
    //   const email =
    //     data.email || null;
    //   const rolePrefix = role
    //     .toUpperCase()
    //     .slice(0, 3);
    //   const randomNumber =
    //     Math.floor(
    //       100000 + Math.random() * 900000
    //     );
    //   const roleCode =
    //     `${rolePrefix}${randomNumber}`;
    //   const krishivanResponse =
    //     await this.registerkrishivanUser({
    //       farming_mode: "Agriculture",
    //       userType: role,
    //       role,
    //       coordinates: {
    //         type: "Point",
    //         coordinates: [
    //           location?.longitude || 0,
    //           location?.latitude || 0
    //         ]
    //       },
    //       id: roleCode,
    //       createdById:
    //         "QVgmybHDDghAZZtWBj6mL7eyRbu2",
    //       primary_language:
    //         native_language,
    //       gender: "Male",
    //       photo,
    //       first_name: name,
    //       last_name: name,
    //       mobile_number: phone_number,
    //       user_id:
    //         parent_user_id || null,
    //       password: "123456"
    //     });
    //   console.log(
    //     "Krishivan Response",
    //     krishivanResponse
    //   );
    //   const krishivanUserId =
    //     krishivanResponse?.user_id ||
    //     krishivanResponse?.id ||
    //     null;
    //   let user =
    //     await userModel.findByPhone(
    //       phone_number
    //     );
    //   const userPayload = {
    //     company_id:
    //       companyDetails.company_id,
    //     user_id: krishivanUserId,
    //     name,
    //     email,
    //     phone: phone_number,
    //     password: "123456",
    //     role,
    //     role_id: roleCode,
    //     native_language,
    //     image_url: photo,
    //     location,
    //     state,
    //     state_info,
    //     company_details: company
    //   };
    //   if (user) {
    //     return await userModel.update(
    //       user.id,
    //       {
    //         ...userPayload
    //       }
    //     );
    //   }
    //   return await userModel.create(
    //     userPayload
    //   );
    // }
    async registerUser(companyDetails, data, parent_user_id, options = {}) {
        data = (0, utils_2.normalizeRegistrationData)(data);
        // const isFPO = !!data.company_details;
        const role = [data.role, data.details?.role].find(value => typeof value === 'string' && value.trim());
        if (!role) {
            throw new HTTP400Error_1.default({ message: 'Please select a role before registering' });
        }
        const normalizedRole = (0, utils_2.normalizeRole)(role);
        const rolePrefix = normalizedRole
            .toUpperCase()
            .slice(0, 3);
        const randomNumber = Math.floor(100000 + Math.random() * 900000);
        const roleCode = `${rolePrefix}${randomNumber}`;
        const company = data.details || {};
        const location = (0, utils_2.getRegistrationLocation)(data);
        // const fpo_info = await userModel.findByPhone(data.phone_number)
        const mappedFpoId = data.parent_user_id || data.details?.parent_user_id;
        const vleId = options.vleUploaderId;
        if (vleId && (normalizedRole !== 'farmer' || mappedFpoId || data.fpo_id)) {
            throw new Error('VLE uploads can only create farmers.');
        }
        let createdById = vleId || data.fpo_id || null;
        // Older payloads may omit fpo_id or use the local FPO ID instead.
        if (mappedFpoId && (!createdById || createdById === mappedFpoId)) {
            const mappedFpo = await user_model_2.default.findById(mappedFpoId);
            createdById = mappedFpo?.user_id || null;
        }
        if (mappedFpoId && !createdById) {
            throw new HTTP400Error_1.default({ message: 'Mapped FPO is missing its Krishivan user_id' });
        }
        const registrationPhone = (0, utils_2.normalizeRegistrationPhoneNumber)(data.phone_number) || null;
        // Mapped Excel imports may create any supported role without a phone or email.
        const allowMissingContact = options.allowMissingPhone === true &&
            fpoLeadImportFormat_1.FPO_LEAD_IMPORT_ROLES.includes(normalizedRole) && !!(mappedFpoId || vleId) && !!createdById;
        if (!registrationPhone && !data.email && !allowMissingContact) {
            throw new HTTP400Error_1.default({ message: 'Either email or phone is required' });
        }
        if (options.newLeadOnly && registrationPhone && await user_model_2.default.findByPhone(registrationPhone)) {
            throw new Error('This phone is already registered.');
        }
        const initialPassword = options.newLeadOnly ? crypto_1.default.randomBytes(24).toString('hex') : "123456";
        const payload = {
            farming_mode: "Agriculture",
            userType: normalizedRole,
            created_by: vleId ? "micro-entrepreneur" : "fpo",
            ...(options.newLeadOnly ? { creationSource: "whatsapp_excel" } : {}),
            createdById,
            role: normalizedRole,
            full_address: location.full_address,
            state: location.state,
            district: location.district,
            sub_distric: location.subdistrict,
            village: location.village,
            pincode: location.pincode,
            kyc_data: company
                ? {
                    gst_no: data.gstin || null,
                    pan_no: company.pan || null,
                    company_name: company.trade_name ||
                        company.legal_name,
                    address: {
                        full_address: location.full_address,
                        state: location.state,
                        district: location.district,
                        sub_distric: location.subdistrict,
                        village: location.village,
                        pincode: location.pincode,
                    },
                }
                : null,
            coordinates: {
                type: "Point",
                coordinates: [
                    location.longitude,
                    location.latitude,
                ],
            },
            id: roleCode,
            primary_language: data.native_language || null,
            gender: "Male",
            photo: data.photo || null,
            first_name: data.name ||
                company.trade_name ||
                company.legal_name,
            last_name: data.name ||
                company.trade_name ||
                company.legal_name,
            mobile_number: registrationPhone,
            user_id: parent_user_id || null,
            password: initialPassword,
        };
        const krishivanResponse = await this.registerkrishivanUser(payload);
        if (options.newLeadOnly && krishivanResponse?.alreadyRegistered)
            throw new Error('This phone is already registered.');
        const krishivanUserId = krishivanResponse?.user_id ||
            krishivanResponse?.data?.user_id ||
            null;
        if (!krishivanUserId) {
            throw new HTTP400Error_1.default({ message: 'Krishivan registration did not return a user_id' });
        }
        const user = registrationPhone ? await user_model_2.default.findByPhone(data.phone_number) : null;
        const userPayload = {
            company_id: companyDetails.company_id,
            // native_language:data.native_language,
            name: data.name ||
                company.trade_name ||
                company.legal_name,
            email: data.email || null,
            phone: registrationPhone,
            password: initialPassword,
            role: normalizedRole,
            role_id: roleCode,
            native_language: data.native_language || null,
            image_url: data.photo || null,
            location: data.location || {},
            state: location.state,
            state_info: company.state_info || null,
            parent_user_id: data.parent_user_id,
            ...(vleId ? { vle_user_id: vleId } : {}),
            // company_details: company,
            role_type: normalizedRole,
            user_id: krishivanUserId
        };
        if (user) {
            if (options.newLeadOnly) throw new Error('This phone is already registered.');
            // Registration retries must preserve the existing password hash.
            const { password: _, ...updatePayload } = userPayload;
            const updatedUser = await user_model_2.default.update(user.id, updatePayload);
            const existingContact = await contact_model_1.default.findByUserPhoneNumber(userPayload.phone);
            if (existingContact) {
                await contact_model_1.default.update(existingContact.id, {
                    role_type: normalizedRole,
                    reference_id: krishivanUserId,
                    role_id: roleCode,
                });
            }
            return updatedUser;
        }
        // return await userModel.create(
        //   userPayload
        // );
        return await this.registerUserDetails(userPayload, { allowMissingContact });
    }
    async sendOtp(email, otp) {
        // Generate OTP
        const existUser = await user_model_1.default.findByEmail(email);
        if (!existUser) {
            throw new HTTP400Error_1.default({ message: 'User with this email does not exist' });
        }
        const otpHash = crypto_1.default.createHash('sha256').update(otp).digest('hex');
        // Save OTP to database with expiration (e.g., 10 minutes)
        // await passwordResetModel.create(existUser.id, { otp, expiresAt: new Date(Date.now() + 10 * 60 * 1000), email });
        await passwordReset_model_1.default.create({
            user_id: existUser.id,
            otp_hash: otpHash,
            expires_at: new Date(Date.now() + 10 * 60 * 1000),
            email: email,
        });
        // Send OTP via email (implement your email service)
        await (0, utils_1.default)(email, 'Your Password Reset OTP', `Your OTP is: ${otp}`);
        return { message: 'OTP sent to email' };
    }
    async verifyOtp(otp, email) {
        const record = await passwordReset_model_1.default.findLatestByEmail(email);
        if (!record) {
            throw new HTTP400Error_1.default({ message: 'Invalid request' });
        }
        const otpHash = crypto_1.default.createHash('sha256').update(otp).digest('hex');
        if (otpHash !== record.otp_hash) {
            throw new HTTP400Error_1.default({ message: 'Invalid OTP' });
        }
        if (record.expires_at < new Date()) {
            throw new HTTP400Error_1.default({ message: 'OTP expired' });
        }
        // ✅ Mark verified
        await passwordReset_model_1.default.update(record.id, { verified: true });
        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not defined');
        }
        // ✅ Generate reset token
        const resetToken = jsonwebtoken_1.default.sign({ userId: record.user_id }, process.env.JWT_SECRET, { expiresIn: '10m' });
        return { resetToken };
    }
    /**
   * Register new user (company role)
   */
    async register(data) {
        const { name, email, phone, company_id, password, user_role } = data;
        // Validate
        if (!email && !phone) {
            throw new HTTP400Error_1.default({ message: 'Either email or phone is required' });
        }
        // Check existing
        if (email) {
            const existingUser = await user_model_1.default.findByEmail(email);
            if (existingUser) {
                throw new HTTP400Error_1.default({ message: 'Email already registered' });
            }
        }
        if (phone) {
            const existingUser = await user_model_1.default.findByPhone(phone);
            if (existingUser) {
                throw new HTTP400Error_1.default({ message: 'Phone number already registered' });
            }
        }
        // Hash password
        const hashedPassword = await this.hashPassword(password);
        // Create user
        const user = await user_model_1.default.create({
            name,
            email,
            phone,
            company_id,
            password: hashedPassword,
            role: data.role,
            user_role,
            status: 'active'
        });
        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }
    async registerUserDetails(data, options = {}) {
        const { company_id, name, email, phone, password, role, role_id, role_type, native_language, image_url, location, state, state_info, parent_user_id, user_id, user_role, } = data;
        // Validate
        if (!email && !phone && !options.allowMissingContact) {
            throw new HTTP400Error_1.default({
                message: "Either email or phone is required",
            });
        }
        // Check existing email
        if (email) {
            const existingUser = await user_model_1.default.findByEmail(email);
            if (existingUser) {
                throw new HTTP400Error_1.default({
                    message: "Email already registered",
                });
            }
        }
        // Check existing phone
        if (phone) {
            const existingUser = await user_model_1.default.findByPhone(phone);
            if (existingUser) {
                throw new HTTP400Error_1.default({
                    message: "Phone number already registered",
                });
            }
        }
        // Hash password
        const hashedPassword = await this.hashPassword(password);
        // Create user
        const user = await user_model_1.default.create({
            company_id,
            name,
            email: email || null,
            phone: phone || null,
            password: hashedPassword,
            role,
            role_id,
            role_type,
            user_role,
            native_language: native_language || null,
            image_url: image_url || null,
            location: location || {},
            state: state || null,
            state_info: state_info || null,
            parent_user_id: parent_user_id || null,
            ...(data.vle_user_id ? { vle_user_id: data.vle_user_id } : {}),
            user_id: user_id || null,
            status: "active",
        });
        const existingContact = phone ? await contact_model_1.default.findByUserPhoneNumber(phone) : null;
        if (existingContact) {
            await contact_model_1.default.update(existingContact.id, {
                role_type: role_type,
                reference_id: user_id,
                role_id: role_id,
            });
        }
        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }
    /**
     * Create admin or superadmin user (restricted)
     */
    async createAdminUser(data, createdBy, creatorRole) {
        // Only superadmin can create other admins
        if (creatorRole !== 'superadmin') {
            throw new HTTP401Error_1.default({ message: 'Unauthorized to create admin users' });
        }
        const { name, email, phone, password, role, company_id } = data;
        // Validate at least email or phone is provided
        if (!email && !phone) {
            throw new HTTP400Error_1.default({ message: 'Either email or phone is required' });
        }
        // Check if user already exists
        if (email) {
            const existingUser = await user_model_1.default.findByEmail(email);
            if (existingUser) {
                throw new HTTP400Error_1.default({ message: 'Email already registered' });
            }
        }
        if (phone) {
            const existingUser = await user_model_1.default.findByPhone(phone);
            if (existingUser) {
                throw new HTTP400Error_1.default({ message: 'Phone number already registered' });
            }
        }
        // Hash password
        const hashedPassword = await this.hashPassword(password);
        // Create user
        const user = await user_model_1.default.create({
            name,
            email,
            phone,
            password: hashedPassword,
            role,
            company_id,
            status: 'active',
        });
        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        return userWithoutPassword;
    }
    /**
     * Verify JWT token
     */
    verifyToken(token) {
        try {
            return jsonwebtoken_1.default.verify(token, this.JWT_SECRET);
        }
        catch (error) {
            throw new HTTP401Error_1.default({ message: 'Invalid or expired token' });
        }
    }
    /**
     * Generate JWT token
     */
    generateToken(payload) {
        return jsonwebtoken_1.default.sign(payload, this.JWT_SECRET, {
            expiresIn: this.JWT_EXPIRES_IN,
        });
    }
    /**
     * Hash password
     */
    async hashPassword(password) {
        const saltRounds = 10;
        return bcrypt.hash(password, saltRounds);
    }
    /**
     * Change password
     */
    async changePassword(userId, currentPassword, newPassword) {
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP400Error_1.default({ message: 'User not found' });
        }
        // Verify current password
        const isPasswordValid = await bcrypt.compare(currentPassword, user.password);
        if (!isPasswordValid) {
            throw new HTTP401Error_1.default({ message: 'Current password is incorrect' });
        }
        // Hash new password
        const hashedPassword = await this.hashPassword(newPassword);
        // Update password
        await user_model_1.default.changePassword(userId, hashedPassword);
        return { message: 'Password changed successfully' };
    }
    /**
     * Get user profile
     */
    async getProfile(userId) {
        const user = await user_model_1.default.findById(userId);
        if (!user) {
            throw new HTTP400Error_1.default({ message: 'User not found' });
        }
        // Get company details if user has company_id
        let company = null;
        if (user.company_id) {
            company = await company_model_1.default.findById(user.company_id);
        }
        // Remove password from response
        const { password: _, ...userWithoutPassword } = user;
        return {
            user: userWithoutPassword,
            company,
        };
    }
    async resetPassword(token, newPassword) {
        let decoded;
        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not defined');
        }
        try {
            decoded = jsonwebtoken_1.default.verify(token, this.JWT_SECRET);
        }
        catch {
            throw new HTTP400Error_1.default({ message: 'Invalid or expired token' });
        }
        const { userId } = decoded;
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        await user_model_1.default.update(userId, { password: hashedPassword });
        // cleanup
        await passwordReset_model_1.default.deleteByUserId(userId);
        return { message: 'Password reset successful' };
    }
    async storedChatSession(phone_number, data) {
        try {
            if (typeof phone_number !== 'string' || !phone_number.trim()) {
                throw new HTTP400Error_1.default({ message: 'A registration phone number is required' });
            }
            data = (0, utils_2.normalizeRegistrationData)(data);
            const existingSession = await chatSession_model_1.default.findByPhoneNumber(phone_number);
            if (!existingSession?.phoneNumberId) {
                throw new HTTP400Error_1.default({ message: 'No active registration session found. Send menu to restart registration.' });
            }
            const companyDetails = await phoneNumber_model_1.default.findByPhoneNumberId(existingSession.phoneNumberId);
            if (!companyDetails) {
                return {
                    success: false,
                    message: "Company details not found"
                };
            }
            const storedSession = await storesSession_model_1.default.create({
                user_id: companyDetails.user_id,
                company_id: companyDetails.company_id,
                phone_number,
                data
            });
            const userRegistration = await this.registerUser(companyDetails, data);
            if (!userRegistration?.id) {
                throw new HTTP400Error_1.default({ message: 'Registration did not return a saved user' });
            }
            const { password: _, ...user } = userRegistration;
            return {
                success: true,
                data: storedSession,
                user,
            };
        }
        catch (error) {
            console.error('storedChatSession failed:', error instanceof Error ? error.name : 'Unknown error');
            throw error;
        }
    }
    /**
     * Import FPO leads from an Excel/CSV file and store each row in the same
     * shape used by storedChatSession.
     */
    async importFpoLeads(file, phoneNumberId, uploadingFpoPhone, checkpoint) {
        const { rows } = (0, fpoLeadImportFormat_1.parseFpoLeadImport)(file);
        const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(phoneNumberId);
        if (!phoneNumber) {
            throw new HTTP400Error_1.default({
                message: 'Invalid phone_number_id',
            });
        }
        const getValue = (row, ...keys) => {
            const normalizeHeader = (value) => value.trim().toLowerCase().replace(/[\s_-]+/g, '');
            for (const key of keys) {
                for (const [header, value] of Object.entries(row)) {
                    if (normalizeHeader(header) === normalizeHeader(key) && value != null && String(value).trim()) {
                        return String(value).trim();
                    }
                }
            }
            return '';
        };
        const normalisePhone = (value) => {
            return value.replace(/\D/g, '');
        };
        // Only the WhatsApp worker supplies an authenticated dashboard owner.
        // The legacy HTTP endpoint is restricted to local FPOs.
        const uploader = checkpoint?.uploader || (uploadingFpoPhone &&
            await user_model_2.default.findByPhone(normalisePhone(uploadingFpoPhone)));
        const isVle = checkpoint?.uploader?.role === 'vle';
        if (!uploader || (!isVle && uploader.role !== 'fpo') || uploader.deleted_at ||
            (!checkpoint?.uploader && uploader.dashboard_linked) ||
            (uploader.status && uploader.status !== 'active') ||
            (uploader.company_id && uploader.company_id !== phoneNumber.company_id)) {
            throw new HTTP400Error_1.default({ message: 'An active registered uploader is required.' });
        }
        if (!uploader.user_id)
            throw new HTTP400Error_1.default({ message: 'Uploading FPO is missing its Krishivan user_id' });
        const imported = [...(checkpoint?.imported || [])];
        const failed = [...(checkpoint?.failed || [])];
        const role_counts = {};
        const processedRows = new Set([...imported, ...failed].map(entry => entry.row));
        for (const entry of imported)
            role_counts[entry.role] = (role_counts[entry.role] || 0) + 1;
        for (const [index, row] of rows.entries()) {
            const rowNumber = index + 2;
            if (processedRows.has(rowNumber))
                continue;
            if (checkpoint?.shouldPause?.(processedRows.size, imported.length + failed.length))
                break;
            try {
                const phoneValue = getValue(row, 'Phone');
                const leadPhone = phoneValue ? (0, utils_2.normalizeRegistrationPhoneNumber)(phoneValue) : null;
                if (phoneValue && (!leadPhone || leadPhone.length !== 10)) {
                    throw new Error('Invalid mobile number');
                }
                const name = getValue(row, 'Name');
                if (!name) {
                    throw new Error('Name is required');
                }
                const roleValue = getValue(row, 'Role') || (isVle ? 'farmer' : '');
                if (!roleValue)
                    throw new Error('Role is required');
                const role = (0, utils_2.normalizeRole)(roleValue);
                if (isVle && role !== 'farmer')
                    throw new Error('VLE uploads can only create farmers. Set role to farmer.');
                if (checkpoint?.uploader && leadPhone && leadPhone === (0, utils_2.normalizeRegistrationPhoneNumber)(uploadingFpoPhone))
                    throw new Error('The uploader cannot add their own phone.');
                if (!fpoLeadImportFormat_1.FPO_LEAD_IMPORT_ROLES.includes(role)) {
                    throw new Error(`Unsupported role: ${roleValue}. Use one of: ${fpoLeadImportFormat_1.FPO_LEAD_IMPORT_ROLES.join(', ')}`);
                }
                const state = getValue(row, 'State');
                if (!state)
                    throw new Error('State is required');
                const location = {
                    village: getValue(row, 'Village') || null,
                    district: getValue(row, 'District') || null,
                    state,
                };
                const sessionData = (0, utils_2.normalizeRegistrationData)({
                    phone_number: leadPhone,
                    name,
                    role,
                    email: null,
                    native_language: null,
                    location,
                    details: {
                        village: location.village,
                        district: location.district,
                        state: location.state,
                    },
                    ...(isVle ? {
                        vle_user_id: uploader.user_id,
                        created_by: 'vle_excel_import',
                    } : {
                        fpo_id: uploader.user_id,
                        parent_user_id: uploader.id,
                        fpo_phone_number: uploader.phone,
                        created_by: 'fpo_excel_import',
                    }),
                });
                const registeredUser = await this.registerUser(phoneNumber, sessionData, undefined, {
                    allowMissingPhone: true,
                    newLeadOnly: !!checkpoint?.uploader,
                    vleUploaderId: isVle ? uploader.user_id : undefined,
                });
                const storedSession = await storesSession_model_1.default.create({
                    user_id: phoneNumber.user_id,
                    company_id: phoneNumber.company_id,
                    phone_number: leadPhone,
                    data: sessionData,
                });
                imported.push({
                    row: rowNumber,
                    phone_number: leadPhone,
                    role,
                    stored_session_id: storedSession.id,
                    user_id: registeredUser.id,
                });
                role_counts[role] = (role_counts[role] || 0) + 1;
            }
            catch (error) {
                const response = error?.response;
                const apiMessage = [
                    response?.data?.message, response?.data?.error?.message,
                    response?.data?.error, response?.data?.data?.message,
                    typeof response?.data === 'string' ? response.data : undefined,
                ].find(message => typeof message === 'string' && message.trim());
                const failure = {
                    row: rowNumber,
                    error: String(apiMessage || error?.message || 'Unable to import lead').slice(0, 500),
                    ...(typeof response?.status === 'number' ? {
                        code: 'REGISTRATION_API_ERROR',
                        http_status: response.status,
                        phone_missing: !getValue(row, 'Phone'),
                    } : {}),
                };
                failed.push(failure);
                // Keep the service's validation reason, without logging Axios headers or payloads.
                console.error('FPO lead import row failed:', {
                    row: failure.row,
                    code: failure.code || 'ROW_VALIDATION_ERROR',
                    http_status: failure.http_status,
                });
            }
            // Persist outside the row catch: a checkpoint failure must stop the job,
            // rather than turn a successfully registered farmer into a failed row.
            if (checkpoint)
                await checkpoint.onProgress({
                    total_rows: rows.length, imported_count: imported.length, failed_count: failed.length,
                    role_counts, imported, failed,
                });
        }
        return {
            success: failed.length === 0,
            total_rows: rows.length,
            imported_count: imported.length,
            failed_count: failed.length,
            role_counts,
            imported,
            failed,
        };
    }
    generateFpoLeadsTemplate(role = 'fpo') {
        const rows = [
            {
                name: 'Ramesh Kumar',
                phone: '919876543210',
                role: 'farmer',
                village: 'Kheda',
                state: 'Madhya Pradesh',
                district: 'Indore',
            },
            {
                name: 'Sita Devi',
                phone: '',
                role: 'trader',
                village: 'Rau',
                state: 'Madhya Pradesh',
                district: 'Indore',
            },
            {
                name: 'Ravi Kumar',
                phone: '',
                role: 'vle',
                village: '',
                state: 'Madhya Pradesh',
                district: '',
            },
        ];
        const examples = role === 'vle' ? rows.slice(0, 2).map(row => ({ ...row, role: 'farmer' })) : rows;
        const worksheet = XLSX.utils.json_to_sheet(examples, { header: [...fpoLeadImportFormat_1.FPO_LEAD_IMPORT_COLUMNS] });
        worksheet['!cols'] = Object.keys(rows[0]).map((key) => ({ wch: Math.max(key.length + 2, 18) }));
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, `${role.toUpperCase()} Leads`);
        return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    }
    async checkExistUser(phone_number) {
        const existUser = await user_model_2.default.findByPhone(phone_number);
        if (existUser && !existUser.dashboard_linked) return existUser;
        const uploader = await findDashboardUploader(phone_number);
        // Registration gates only need an ID and role. Keep the dashboard profile private.
        return uploader ? { id: uploader.id, role: uploader.role, deleted_at: null } : null;
    }
    async getProductVariants(category, catalog_id) {
        console.log("Category", category, catalog_id);
        const existingCategory = await productGroup_model_1.default.findGroupByCategory(category, catalog_id);
        const existingProductVariant = await productVariant_model_1.default.findByCategory(category, catalog_id);
        if (!existingCategory || !existingProductVariant || existingProductVariant.length === 0) {
            return { success: false, message: "Product Variant with those category not exists" };
        }
        const retailerIds = existingProductVariant.map((product) => product.retailer_id);
        return {
            success: true,
            data: retailerIds,
        };
    }
    async registerData(session_data) {
        const { name, email, photo, role, phone, roleId, parent_user_id, user_id, native_language } = session_data;
        const registerUser = await user_model_2.default.create({
            company_id: 'e964154b-7ed9-423d-bee3-c6e190dc0ab2',
            name,
            email,
            parent_user_id,
            password: '123456',
            roleId,
            photo,
            phone,
            user_id,
            role: 'user',
            user_role: role,
            native_language
        });
        return {
            success: true,
            data: registerUser
        };
    }
}
exports.default = new AuthService();
