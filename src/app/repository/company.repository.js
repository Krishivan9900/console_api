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
const company_model_1 = __importDefault(require("../models/company.model.js"));
const creditTransaction_model_1 = __importDefault(require("../models/creditTransaction.model.js"));
const crypto = __importStar(require("crypto"));
class CompanyRepository {
    /**
     * Generate API key for company
     */
    generateApiKey() {
        return `sk_${crypto.randomBytes(32).toString('hex')}`;
    }
    async getDashboardStats(companyId) {
        const stats = await company_model_1.default.getDashboardStats(companyId);
        return stats;
    }
    /**
     * Create new company
     */
    async create(data) {
        const apiKey = this.generateApiKey();
        const webhookVerifyToken = crypto.randomBytes(32).toString('hex');
        const initialCredit = data.initial_credit || 0;
        // Remove initial_credit from data as it's not a database column
        const { initial_credit, ...companyData } = data;
        const company = await company_model_1.default.create({
            ...companyData,
            api_key: apiKey,
            webhook_verify_token: webhookVerifyToken,
            credit_balance: initialCredit,
        });
        // Create initial credit transaction if credits provided
        if (initialCredit > 0) {
            await creditTransaction_model_1.default.create({
                company_id: company.id,
                type: 'credit',
                amount: initialCredit,
                balance_before: 0,
                balance_after: initialCredit,
                description: 'Initial credit',
                created_by: 'system',
            });
        }
        return company;
    }
    /**
     * Find company by ID
     */
    async findById(id) {
        return company_model_1.default.findById(id);
    }
    async getUserStats(userId) {
        return company_model_1.default.getUserStats(userId);
    }
    /**
     * Find company by API key
     */
    async findByApiKey(apiKey) {
        return company_model_1.default.findByApiKey(apiKey);
    }
    /**
     * Find company by email
     */
    async findByEmail(email) {
        return company_model_1.default.findByEmail(email);
    }
    /**
     * Update company
     */
    async update(id, data) {
        return company_model_1.default.update(id, { ...data, updated_at: new Date() });
    }
    /**
     * Delete company (soft delete)
     */
    async delete(id) {
        return company_model_1.default.update(id, { deleted_at: new Date() });
    }
    /**
     * Get all companies
     */
    async getAll(filters = {}) {
        return company_model_1.default.findAll(filters);
    }
}
exports.default = new CompanyRepository();
