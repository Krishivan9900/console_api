"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const credit_service_1 = __importDefault(require("../../services/credit.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
class CreditController {
    constructor() {
        /**
         * GET /v1/credits/balance/:companyId
         * Get credit balance for a company
         */
        this.getBalance = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { companyId } = req.params;
            // Company users can only view their own balance
            if (req.userRole === 'company' && req.companyId !== companyId) {
                throw new HTTP400Error_1.default({ message: 'You can only view your own credit balance' });
            }
            const balance = await credit_service_1.default.getBalance(companyId);
            return (0, Controller_1.successResponse)(req, res, 'Credit balance retrieved successfully', balance);
        });
        /**
         * POST /v1/credits/add
         * Add credits to a company (admin/superadmin only)
         */
        this.addCredit = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { company_id, amount, description } = req.body;
            if (!company_id || !amount) {
                throw new HTTP400Error_1.default({ message: 'company_id and amount are required' });
            }
            if (amount <= 0) {
                throw new HTTP400Error_1.default({ message: 'Amount must be greater than 0' });
            }
            const result = await credit_service_1.default.addCredit({
                company_id,
                amount: parseFloat(amount),
                description,
                created_by: req.userId,
                user_role: req.userRole,
            });
            return (0, Controller_1.successResponse)(req, res, result.message, result, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/credits/transactions/:companyId
         * Get credit transaction history
         */
        this.getTransactions = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { companyId } = req.params;
            const { limit } = req.query;
            // Company users can only view their own transactions
            if (req.userRole === 'company' && req.companyId !== companyId) {
                throw new HTTP400Error_1.default({ message: 'You can only view your own transactions' });
            }
            const transactions = await credit_service_1.default.getTransactions(companyId, limit ? parseInt(limit) : 100);
            return (0, Controller_1.successResponse)(req, res, 'Transactions retrieved successfully', transactions);
        });
        /**
         * POST /v1/credits/refund
         * Refund a transaction (admin/superadmin only)
         */
        this.refundCredit = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { company_id, transaction_id, reason } = req.body;
            if (!company_id || !transaction_id) {
                throw new HTTP400Error_1.default({ message: 'company_id and transaction_id are required' });
            }
            // Only admin/superadmin can refund
            if (req.userRole !== 'admin' && req.userRole !== 'superadmin') {
                throw new HTTP400Error_1.default({ message: 'Only admin or superadmin can refund credits' });
            }
            const refund = await credit_service_1.default.refundCredit(company_id, transaction_id, reason);
            return (0, Controller_1.successResponse)(req, res, 'Credit refunded successfully', refund, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
    }
}
exports.default = new CreditController();
