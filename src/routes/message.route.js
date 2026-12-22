'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const message_controller_1 = __importDefault(require('../app/http/controllers/message.controller.js'));
const plan_middleware_1 = require('../../library/surefy/src/middleware/plan.middleware.js');
const MessageRoute = (0, express_1.Router)();
// Message operations - require authentication (applied at route group level)
MessageRoute.post('/send', message_controller_1.default.sendMessage);
MessageRoute.post('/bulk-send', message_controller_1.default.bulkSendMessages);
MessageRoute.post('/mark-read', message_controller_1.default.markAsRead);
MessageRoute.get('/', message_controller_1.default.getMessages);
MessageRoute.get('/stats', (0, plan_middleware_1.checkPlanLimit)('Message'), message_controller_1.default.getStats);
MessageRoute.get('/conversations', message_controller_1.default.getMessagesConversations);
MessageRoute.get('/lead/conversations', message_controller_1.default.getLeadConversations);
MessageRoute.get('/user/stats', message_controller_1.default.getUserStats);
exports.default = MessageRoute;
