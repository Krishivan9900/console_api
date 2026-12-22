'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const jwtAuth_middleware_1 = require('../../library/surefy/src/middleware/jwtAuth.middleware.js');
const credit_controller_1 = __importDefault(require('../app/http/controllers/credit.controller.js'));
const CreditRoute = (0, express_1.Router)();
// All credit endpoints require JWT authentication (applied at route group level)
// Get balance (all authenticated users can view balance based on their role)
CreditRoute.get('/balance/:companyId', credit_controller_1.default.getBalance);
// Get transactions (all authenticated users can view based on their role)
CreditRoute.get('/transactions/:companyId', credit_controller_1.default.getTransactions);
// Add credits (admin/superadmin only)
CreditRoute.post(
  '/add',
  (0, jwtAuth_middleware_1.requireRole)('admin', 'superadmin'),
  credit_controller_1.default.addCredit,
);
// Refund credits (admin/superadmin only)
CreditRoute.post(
  '/refund',
  (0, jwtAuth_middleware_1.requireRole)('admin', 'superadmin'),
  credit_controller_1.default.refundCredit,
);
exports.default = CreditRoute;
