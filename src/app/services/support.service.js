"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const supportTicket_model_1 = __importDefault(require("../models/supportTicket.model"));
const ticketConversation_1 = __importDefault(require("../models/ticketConversation"));
const user_model_1 = __importDefault(require("../models/user.model"));
class supportService {
    async createtTicket(userId, companyId, data) {
        const { message } = data;
        const companiesId = companyId || 'e8318a5a-e01c-41db-803b-80347051b00d';
        const generateTicket = await supportTicket_model_1.default.create({ ...data, user_id: userId, company_id: companiesId });
        if (generateTicket) {
            await ticketConversation_1.default.create({
                message,
                ticket_id: generateTicket.id,
                user_name: data.name,
                user_email: data.email,
                user_phone: data.phone,
                user_id: userId,
                company_id: companyId,
            });
        }
        return generateTicket;
    }
    async getTicketConversation(ticketId) {
        const conversation = await ticketConversation_1.default.findByTicketId(ticketId);
        if (!conversation) {
            throw new HTTP400Error_1.default({ message: 'No conversation found for this ticket' });
        }
        return conversation;
    }
    async getSupportTicket(supportTicketId) {
        const ticket = await supportTicket_model_1.default.findById(supportTicketId);
        if (!ticket) {
            throw new HTTP400Error_1.default({ message: 'Support Ticket not found' });
        }
        return ticket;
    }
    async replyToConversation(ticketId, userId, companyId, message, email, phone) {
        console.log('Ticket Id', ticketId);
        const ticket = await ticketConversation_1.default.findConversationByTicketId(ticketId);
        console.log('Conversation Ticket', ticket);
        if (!ticket) {
            throw new HTTP400Error_1.default({ message: 'Ticket Conversation not found' });
        }
        const user = await user_model_1.default.findById(userId);
        console.log('User Name', user);
        const reply = await ticketConversation_1.default.create({
            message,
            ticket_id: ticket.ticket_id,
            user_name: user.name,
            user_email: email,
            user_phone: phone,
            user_id: userId,
            company_id: companyId,
        });
        return reply;
    }
    async getAllTickets(companyId) {
        const tickets = await supportTicket_model_1.default.findAllTicketByCompanyId(companyId);
        return tickets;
    }
    async resolveTicket(ticketId) {
        const resolvedTicket = await supportTicket_model_1.default.update(ticketId, { status: 'resolved' });
        return resolvedTicket;
    }
    async closeTicket(ticketId) {
        const closedTicket = await supportTicket_model_1.default.update(ticketId, { status: 'closed' });
        return closedTicket;
    }
}
exports.default = new supportService();
// CREATE TABLE ticket_conversation (
//     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
//     message TEXT NOT NULL,
//     user_name VARCHAR(255),
//     user_id UUID,
//     company_id UUID NOT NULL,
//     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
//     updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
//     CONSTRAINT fk_user
//         FOREIGN KEY (user_id) REFERENCES users(id)
//         ON DELETE SET NULL,
//     CONSTRAINT fk_company
//         FOREIGN KEY (company_id) REFERENCES companies(id)
//         ON DELETE CASCADE
// );
// ({ ...data, user_id: userId, company_id: companyId });
