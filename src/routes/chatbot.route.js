'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const chatbot_controller_1 = __importDefault(require('../app/http/controllers/chatbot.controller'));
const chatBotRoute = (0, express_1.Router)();
chatBotRoute.post('/create', chatbot_controller_1.default.createChatBot);
chatBotRoute.post('/flow/:chatBotId', chatbot_controller_1.default.createChatBotFlow);
chatBotRoute.get('/', chatbot_controller_1.default.getChatBots);
chatBotRoute.put('/:chatBotId/publish', chatbot_controller_1.default.publishedChatBot);
chatBotRoute.put('/:chatBotId/unpublish', chatbot_controller_1.default.unpublishedChatBot);
chatBotRoute.get('/:chatBotId', chatbot_controller_1.default.getChatBotById);
chatBotRoute.delete('/:chatBotId', chatbot_controller_1.default.deleteChatBot);
exports.default = chatBotRoute;
