"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const support_service_1 = __importDefault(require("../../services/support.service"));
const utils_1 = __importDefault(require("../../../utils"));
class supporController {
    /**
     * POST /v1/support
     * Create Chatbot support
     */
    async createTicket(req, res) {
        try {
            const { name, email, phone, message } = req.body;
            // Basic validation (avoid undefined crashes)
            if (!name || !email || !message) {
                return res.status(400).json({
                    success: false,
                    message: 'Name, email and message are required',
                });
            }
            // Create ticket
            const ticket = await support_service_1.default.createtTicket(req.userId, req.companyId, { name, email, message, phone });
            if (!ticket) {
                return res.status(500).json({
                    success: false,
                    message: 'Failed to create ticket',
                });
            }
            // Send email (DO NOT break flow if email fails)
            try {
                await (0, utils_1.default)(email, 'Support Ticket Created', `Your support ticket has been created successfully. Our team will get back to you shortly.

Ticket Details:
Name: ${name}
Email: ${email}
Phone: ${phone}
Message: ${message}`);
            }
            catch (emailError) {
                console.error('Email sending failed:', emailError);
                // Don't throw — ticket is already created
            }
            return (0, Controller_1.successResponse)(req, res, 'Ticket Raised Successfully', ticket, HttpStatusCode_1.HttpStatusCode.OK);
        }
        catch (error) {
            console.error('Create Ticket Error:', error);
            return res.status(500).json({
                success: false,
                message: error?.message || 'Internal Server Error',
            });
        }
    }
    /**
     * GET /v1/support/conversation
     * Get all conversation of a ticket
     */
    async getTicketConversation(req, res) {
        const { ticketId } = req.params;
        if (!ticketId) {
            throw new HTTP400Error_1.default({ message: 'Ticket Id is required' });
        }
        const conversation = await support_service_1.default.getTicketConversation(ticketId);
        (0, Controller_1.successResponse)(req, res, 'Conversation retrieved successfully', conversation, HttpStatusCode_1.HttpStatusCode.OK);
    }
    async replyToConversation(req, res) {
        try {
            const { ticketId } = req.params;
            const { message, email, phone } = req.body;
            if (!ticketId) {
                throw new HTTP400Error_1.default({ message: 'Ticket Id is required' });
            }
            if (!message) {
                throw new HTTP400Error_1.default({ message: 'Message is required' });
            }
            const reply = await support_service_1.default.replyToConversation(ticketId, req.userId, req.companyId, message, email, phone);
            console.log('Reply:', reply);
            if (reply) {
                (0, utils_1.default)(email, 'Support Ticket Update', `${message}`);
            }
            return (0, Controller_1.successResponse)(req, res, 'Reply sent successfully', reply, HttpStatusCode_1.HttpStatusCode.OK);
        }
        catch (error) {
            console.error('Reply Error:', error);
            // If it's your custom error
            if (error instanceof HTTP400Error_1.default) {
                return res.status(400).json({
                    success: false,
                    message: error.message,
                });
            }
            // fallback error
            return res.status(500).json({
                success: false,
                message: error.message || 'Something went wrong',
            });
        }
    }
    async getSupportTicket(req, res) {
        const { supportTicket } = req.params;
        if (!supportTicket) {
            throw new HTTP400Error_1.default({ message: 'Support Ticket Id is required' });
        }
        const conversation = await support_service_1.default.getSupportTicket(supportTicket);
        (0, Controller_1.successResponse)(req, res, 'Support Ticket retrieved successfully', conversation, HttpStatusCode_1.HttpStatusCode.OK);
    }
    async getAllTickets(req, res) {
        const tickets = await support_service_1.default.getAllTickets(req.companyId);
        (0, Controller_1.successResponse)(req, res, 'Tickets retrieved successfully', tickets, HttpStatusCode_1.HttpStatusCode.OK);
    }
    async resolveTicket(req, res) {
        const { ticketId } = req.params;
        if (!ticketId) {
            throw new HTTP400Error_1.default({ message: 'Ticket Id is required' });
        }
        const resolvedTicket = await support_service_1.default.resolveTicket(ticketId);
        (0, Controller_1.successResponse)(req, res, 'Ticket resolved successfully', resolvedTicket, HttpStatusCode_1.HttpStatusCode.OK);
    }
    async closeTicket(req, res) {
        const { ticketId } = req.params;
        if (!ticketId) {
            throw new HTTP400Error_1.default({ message: 'Ticket Id is required' });
        }
        const closedTicket = await support_service_1.default.closeTicket(ticketId);
        (0, Controller_1.successResponse)(req, res, 'Ticket closed successfully', closedTicket, HttpStatusCode_1.HttpStatusCode.OK);
    }
}
exports.default = new supporController();
// -- CREATE TABLE support_tickets (
// --     id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
// --     name VARCHAR(255) NOT NULL,
// --     email VARCHAR(255) NOT NULL,
// --     phone VARCHAR(20),
// --     message TEXT NOT NULL,
// --     user_id UUID,
// --     company_id UUID NOT NULL,
// --     status VARCHAR(50) DEFAULT 'open',  -- open, in_progress, closed
// --     created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
// --     updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
// --     CONSTRAINT fk_user
// --         FOREIGN KEY (user_id) REFERENCES users(id)
// --         ON DELETE SET NULL,
// --     CONSTRAINT fk_company
// --         FOREIGN KEY (company_id) REFERENCES companies(id)
// --         ON DELETE CASCADE
// -- );
