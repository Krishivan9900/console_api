"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const jwtAuth_middleware_1 = require("../../library/surefy/src/middleware/jwtAuth.middleware.js");
const auth_controller_1 = __importDefault(require("../app/http/controllers/auth.controller.js"));
const message_controller_1 = __importDefault(require("../app/http/controllers/message.controller"));
const upload_middleware_1 = require("../../library/surefy/src/middleware/upload.middleware.js");
const catalog_controller_1 = __importDefault(require("../app/http/controllers/catalog.controller"));
const AuthRoute = (0, express_1.Router)();
// Public routes (no authentication required)
AuthRoute.post('/login', auth_controller_1.default.login);
AuthRoute.post('/register', auth_controller_1.default.register);
AuthRoute.post('/register-company', auth_controller_1.default.onboard);
AuthRoute.post('/stored-chat-session', auth_controller_1.default.storedChatSession);
AuthRoute.get('/fpo-leads/import/sample', auth_controller_1.default.downloadFpoLeadsTemplate);
AuthRoute.post('/fpo-leads/import', upload_middleware_1.uploadXLSXMiddleware, auth_controller_1.default.importFpoLeads);
AuthRoute.post('/send-message', message_controller_1.default.sendPublicMessage);
AuthRoute.post('/check-user', auth_controller_1.default.checkExistUser);
AuthRoute.post('/media', upload_middleware_1.uploadMediaMiddleware, auth_controller_1.default.uploadMedia);
AuthRoute.post('/check-category', auth_controller_1.default.getVariantByCategory);
AuthRoute.post('/org-variants/sync', catalog_controller_1.default.syncOrganizationVarinats);
AuthRoute.get('/lead/conversation', message_controller_1.default.getLeadConversations);
// AuthRoute.post('/user-register', AuthController.registerUser)
AuthRoute.get("/verify", auth_controller_1.default.verify);
//Reset-password
AuthRoute.post('/verify-otp', auth_controller_1.default.verifyOtp);
AuthRoute.post('/reset-password', auth_controller_1.default.forgotPassword);
AuthRoute.post('/send-otp', auth_controller_1.default.sendOtp);
// Protected routes (JWT authentication required)
AuthRoute.get('/profile', jwtAuth_middleware_1.jwtAuthMiddleware, auth_controller_1.default.getProfile);
AuthRoute.post('/change-password', jwtAuth_middleware_1.jwtAuthMiddleware, auth_controller_1.default.changePassword);
// Admin routes (superadmin only)
AuthRoute.post('/create-admin', jwtAuth_middleware_1.jwtAuthMiddleware, (0, jwtAuth_middleware_1.requireRole)('superadmin'), auth_controller_1.default.createAdmin);
exports.default = AuthRoute;
