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
// Published menus predate dashboard VLE uploads. Preserve their existing edge IDs.
const titles = new Map([
    ['FPO lead import', 'FPO / VLE upload'],
    ['FPO लीड आयात', 'FPO / VLE अपलोड'],
    ['FPO లీడ్ దిగుమతి', 'FPO / VLE అప్‌లోడ్'],
]);
function menuData(value) {
    const data = parseData(value);
    const buttons = data.attributes?.message?.interactive?.action?.buttons;
    if (Array.isArray(buttons)) {
        for (const { reply } of buttons)
            if (titles.has(reply?.title)) reply.title = titles.get(reply.title);
    }
    return data;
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
        nodes: nodes.map((node) => ({ ...node, data: menuData(node.data) })),
        edges: edges.map((edge) => ({ ...edge, data: parseData(edge.data) })),
    };
}
