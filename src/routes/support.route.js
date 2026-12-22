'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const support_controller_1 = __importDefault(require('../app/http/controllers/support.controller'));
const supportRoute = (0, express_1.Router)();
supportRoute.get('/tickets', support_controller_1.default.getAllTickets); // This will be used to get all the tickets of a user by user id and company id
supportRoute.get('/:ticketId/conversation', support_controller_1.default.getTicketConversation);
supportRoute.get('/:supportTicket', support_controller_1.default.getSupportTicket); // This will be used to get all the conversation of a ticket by ticket id and user id and company id
supportRoute.post('/ticket', support_controller_1.default.createTicket);
supportRoute.post('/:ticketId/reply', support_controller_1.default.replyToConversation); // This will be used to create a new conversation in the ticket conversation table with the same ticket id and user id and company id
supportRoute.put('/:ticketId/resolve', support_controller_1.default.resolveTicket);
supportRoute.put('/:ticketId/close', support_controller_1.default.closeTicket); // This will be used to close a ticket by changing the status of the ticket to closed in the support ticket table by ticket id and user id and company id
exports.default = supportRoute;
