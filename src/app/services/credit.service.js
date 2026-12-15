"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const company_model_1 = __importDefault(require("../models/company.model.js"));
const creditTransaction_model_1 = __importDefault(require("../models/creditTransaction.model.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const HTTP401Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP401Error.js"));
class CreditService {
    /**
     * Get credit balance for company
     */
    async getBalance(companyId) {
        const company = await company_model_1.default.findById(companyId);
        if (!company) {
            throw new HTTP404Error_1.default({ message: 'Company not found' });
        }
        const transactions = await creditTransaction_model_1.default.findByCompanyId(companyId, 10);
        return {
            company_id: companyId,
            balance: company.credit_balance,
            last_transaction: transactions[0] || null,
        };
    }
    /**
     * Add credits (admin/superadmin only)
     */
    async addCredit(data) {
        // Check authorization - only admin or superadmin can add credits
        if (data.user_role && data.user_role !== 'admin' && data.user_role !== 'superadmin') {
            throw new HTTP401Error_1.default({ message: 'Only admin or superadmin can add credits' });
        }
        const company = await company_model_1.default.findById(data.company_id);
        if (!company) {
            throw new HTTP404Error_1.default({ message: 'Company not found' });
        }
        if (data.amount <= 0) {
            throw new HTTP400Error_1.default({ message: 'Amount must be greater than 0' });
        }
        const balanceBefore = parseFloat(company.credit_balance || '0');
        const balanceAfter = balanceBefore + data.amount;
        // Create transaction
        const transaction = await creditTransaction_model_1.default.create({
            company_id: data.company_id,
            type: 'credit',
            amount: data.amount,
            balance_before: balanceBefore,
            balance_after: balanceAfter,
            description: data.description || 'Credit added',
            created_by: data.created_by,
            reference_type: 'manual',
        });
        // Update company balance
        await company_model_1.default.update(data.company_id, {
            credit_balance: balanceAfter,
        });
        // Get updated company
        const updatedCompany = await company_model_1.default.findById(data.company_id);
        return {
            transaction,
            company: updatedCompany,
            message: `Successfully added ${data.amount} credits to ${company.name}`,
        };
    }
    /**
     * Deduct credits
     */
    async deductCredit(data) {
        const company = await company_model_1.default.findById(data.company_id);
        if (!company) {
            throw new HTTP404Error_1.default({ message: 'Company not found' });
        }
        if (data.amount <= 0) {
            throw new HTTP400Error_1.default({ message: 'Amount must be greater than 0' });
        }
        if (company.credit_balance < data.amount) {
            throw new HTTP400Error_1.default({ message: 'Insufficient credits' });
        }
        const balanceBefore = company.credit_balance;
        const balanceAfter = balanceBefore - data.amount;
        // Create transaction
        const transaction = await creditTransaction_model_1.default.create({
            company_id: data.company_id,
            type: 'debit',
            amount: data.amount,
            balance_before: balanceBefore,
            balance_after: balanceAfter,
            reference_type: data.reference_type,
            reference_id: data.reference_id,
            description: data.description || 'Credit deducted',
        });
        // Update company balance
        await company_model_1.default.update(data.company_id, {
            credit_balance: balanceAfter,
        });
        return transaction;
    }
    /**
     * Get transaction history
     */
    async getTransactions(companyId, limit = 100) {
        return creditTransaction_model_1.default.findByCompanyId(companyId, limit);
    }
    /**
     * Refund credits
     */
    async refundCredit(companyId, transactionId, reason) {
        const transaction = await creditTransaction_model_1.default.findById(transactionId);
        if (!transaction) {
            throw new HTTP404Error_1.default({ message: 'Transaction not found' });
        }
        if (transaction.type !== 'debit') {
            throw new HTTP400Error_1.default({ message: 'Can only refund debit transactions' });
        }
        const company = await company_model_1.default.findById(companyId);
        if (!company) {
            throw new HTTP404Error_1.default({ message: 'Company not found' });
        }
        const balanceBefore = company.credit_balance;
        const balanceAfter = balanceBefore + transaction.amount;
        // Create refund transaction
        const refund = await creditTransaction_model_1.default.create({
            company_id: companyId,
            type: 'refund',
            amount: transaction.amount,
            balance_before: balanceBefore,
            balance_after: balanceAfter,
            reference_type: 'transaction',
            reference_id: transactionId,
            description: reason || 'Refund',
            created_by: 'system',
        });
        // Update company balance
        await company_model_1.default.update(companyId, {
            credit_balance: balanceAfter,
        });
        return refund;
    }
}
exports.default = new CreditService();
