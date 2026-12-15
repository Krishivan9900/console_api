"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const chatbot_service_1 = __importDefault(require("../../services/chatbot.service"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const phoneNumber_model_1 = __importDefault(require("../../models/phoneNumber.model"));
const chatbot_model_1 = __importDefault(require("../../models/chatbot.model"));
class chatBotController {
    constructor() {
        /**
         * POST /v1/chatbot
         * Create New Chatbot
         */
        this.createChatBot = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, description, phoneNumberId } = req.body;
            console.log("Req", req.body);
            const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(phoneNumberId);
            console.log("PhoneNumber found:", phoneNumber); // Debug log
            if (!phoneNumber || !phoneNumber.phone_number_id) {
                throw new HTTP400Error_1.default({ message: 'Associated WABA account not found for user' });
            }
            const result = await chatbot_service_1.default.createChatBot({
                user_id: req.userId,
                company_id: req.companyId,
                name,
                description,
                status: 'draft',
                published: false,
                phoneNumberId: phoneNumber.phone_number_id
            });
            // await userPlansModel.incrementUsage(req.userId!, 'Chatbot');
            return (0, Controller_1.successResponse)(req, res, 'Create ChatBot successfully', result);
        });
        /**
         * GET /v1/chatbot
         * Get Chatbots
         */
        this.getChatBots = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const chatBots = await chatbot_service_1.default.getChatBots(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'ChatBots retrieved successfully', chatBots);
        });
        this.publishedChatBot = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { chatBotId } = req.params;
            // const {status, published} = req.body
            const result = await chatbot_service_1.default.publishedChatBot(req.userId, chatBotId);
            return (0, Controller_1.successResponse)(req, res, 'ChatBot published successfully', result);
        });
        this.unpublishedChatBot = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { chatBotId } = req.params;
            const result = await chatbot_service_1.default.unpublishedChatBot(req.userId, chatBotId);
            return (0, Controller_1.successResponse)(req, res, "ChatBot unpublished successfully", result);
        });
        this.getChatBotById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { chatBotId } = req.params;
            const chatBot = await chatbot_service_1.default.getChatBotById(chatBotId);
            return (0, Controller_1.successResponse)(req, res, 'ChatBot retrieved successfully', chatBot);
        });
        this.deleteChatBot = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { chatBotId } = req.params;
            const result = await chatbot_service_1.default.deleteChatBot(chatBotId);
            return (0, Controller_1.successResponse)(req, res, 'ChatBot deleted successfully', result);
        });
        this.createChatBotFlow = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { chatBotId } = req.params;
            console.log('User found', req.userId);
            const { name, nodes, edges, phoneNumberIds } = req.body;
            console.log("Creating chatbot flow:", { chatBotId, name }); // Debug log
            //Logic should be if thier is more then 4messages type will be consider as form
            const messageCount = nodes.filter((n) => n.type === 'message').length;
            console.log('Message Count', messageCount);
            const flowType = messageCount >= 3 ? "form" : "menu";
            await chatbot_model_1.default.update(chatBotId, { flow_type: flowType });
            const result = await chatbot_service_1.default.createFlow(req.userId, {
                chatBotId,
                name,
                nodes,
                edges,
                phoneNumberIds
            });
            return res.status(200).json({
                success: true,
                message: "Chatbot flow saved successfully",
                data: result,
            });
        });
    }
}
exports.default = new chatBotController();
