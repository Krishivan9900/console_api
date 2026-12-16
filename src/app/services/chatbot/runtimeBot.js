"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getRuntimeBot = getRuntimeBot;
const chatbot_model_1 = __importDefault(require("../../models/chatbot.model"));
const chatBotNode_model_1 = __importDefault(require("../../models/chatBotNode.model"));
const chatBotEdge_model_1 = __importDefault(require("../../models/chatBotEdge.model"));
function parseData(value) {
    return typeof value === 'string' ? JSON.parse(value) : value || {};
}
async function getRuntimeBot(phoneNumberId, chatbotId, text) {
    const bot = chatbotId
        ? await chatbot_model_1.default.getPublishedBotByPhoneNumber(phoneNumberId, chatbotId)
        : text ? await chatbot_model_1.default.getPublishedBotByTrigger(phoneNumberId, text)
            : await chatbot_model_1.default.getPublishedBotByPhoneNumber(phoneNumberId);
    if (!bot)
        return null;
    const [nodes, edges] = await Promise.all([
        chatBotNode_model_1.default.findByChatBotId(bot.id),
        chatBotEdge_model_1.default.findByChatBotId(bot.id),
    ]);
    return {
        ...bot,
        nodes: nodes.map((node) => ({ ...node, data: parseData(node.data) })),
        edges: edges.map((edge) => ({ ...edge, data: parseData(edge.data) })),
    };
}
