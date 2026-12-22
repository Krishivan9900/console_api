'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const company_controller_1 = __importDefault(require('../app/http/controllers/company.controller.js'));
const UserRoute = (0, express_1.Router)();
// All company endpoints - JWT authentication applied at route group level
// Only admins can create/manage companies
UserRoute.post('/', company_controller_1.default.onboard); // Admin creates new company
UserRoute.post('/create', company_controller_1.default.createUser); // Admin creates new user under company
UserRoute.get('/', company_controller_1.default.getUser);
UserRoute.get('/reminder', company_controller_1.default.getReminders);
UserRoute.get('/all', company_controller_1.default.getAll);
UserRoute.get('/:userId', company_controller_1.default.getUserById);
UserRoute.put('/:userId', company_controller_1.default.updateUser);
UserRoute.delete('/:id', company_controller_1.default.deleteCompanyUser);
UserRoute.post('/:id/regenerate-keys', company_controller_1.default.regenerateKeys);
UserRoute.get('/stats', company_controller_1.default.getUserStats);
UserRoute.get('/plan/status', company_controller_1.default.checkUserPlanStatus);
exports.default = UserRoute;
