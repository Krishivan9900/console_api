'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const company_controller_1 = __importDefault(require('../app/http/controllers/company.controller.js'));
const company_controller_2 = __importDefault(require('../app/http/controllers/company.controller.js'));
const companyRoute = (0, express_1.Router)();
// All company endpoints - JWT authentication applied at route group level
// Only admins can create/manage companies
companyRoute.post('/', company_controller_1.default.onboard);
companyRoute.put('/', company_controller_1.default.updateCompany);
companyRoute.delete('/', company_controller_1.default.deleteCompany);
companyRoute.get('/dashboard', company_controller_1.default.getdashboardStats);
companyRoute.get('/', company_controller_2.default.getCompanyDetails);
// companyRoute.get('/admin', companyController.getAdminUsers);
companyRoute.get('/', company_controller_1.default.getAll);
companyRoute.post('/user', company_controller_2.default.createUser);
companyRoute.get('/user', company_controller_2.default.getAllUsers);
companyRoute.put('/user/:id', company_controller_1.default.updateCompanyUser);
companyRoute.delete('/user/:id', company_controller_1.default.deleteCompanyUser);
companyRoute.get('/subscriptions', company_controller_1.default.getCompaniesSubscription);
// companyRoute.get('/:id', CompanyController.getById);
companyRoute.get('/user-details/:userId', company_controller_2.default.getUserDetails);
companyRoute.get('/user/:userId/', company_controller_1.default.getUserById);
companyRoute.post('/:planId/regenerate-keys', company_controller_1.default.regenerateKeys);
companyRoute.get('/stats', company_controller_1.default.getUserStats);
companyRoute.get('/user/plan/:userId', company_controller_2.default.getUserPlan);
exports.default = companyRoute;
