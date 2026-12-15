"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const chatbot_model_1 = __importDefault(require("../models/chatbot.model"));
const chatBotEdge_model_1 = __importDefault(require("../models/chatBotEdge.model"));
const chatBotNode_model_1 = __importDefault(require("../models/chatBotNode.model"));
const chatbotTrigger_model_1 = __importDefault(require("../models/chatbotTrigger.model"));
const uuid_1 = require("uuid");
const condition_logic_1 = require("./chatbot/engine/condition.logic");
class chatBotService {
    async createChatBot(data) {
        console.log('Creating chatbot with data:', data); // Debug log
        const result = await chatbot_model_1.default.create(data);
        return result;
    }
    async getChatBots(userId) {
        const chatBots = await chatbot_model_1.default.findByUserId(userId);
        return chatBots;
    }
    async deleteChatBot(chatBotId) {
        // ✅ 1. Check chatbot exists
        const bot = await chatbot_model_1.default.findById(chatBotId);
        if (!bot) {
            throw new HTTP400Error_1.default({ message: 'ChatBot not exists' });
        }
        // 🔥 2. DELETE FLOW
        await chatBotEdge_model_1.default.deleteChatBotEdge(chatBotId);
        await chatBotNode_model_1.default.deleteChatBotNode(chatBotId);
        // 🔥 3. DELETE CHATBOT
        const result = await chatbot_model_1.default.delete(chatBotId);
        return result;
    }
    async publishedChatBot(userId, chatBotId) {
        const bot = await chatbot_model_1.default.findById(chatBotId);
        if (!bot) {
            throw new HTTP400Error_1.default({
                message: "ChatBot not exists",
            });
        }
        if (bot.user_id !== userId) {
            throw new HTTP400Error_1.default({ message: "ChatBot does not belong to this user" });
        }
        const triggers = await chatbotTrigger_model_1.default.findAll({ chatbot_id: chatBotId });
        if (!triggers.length) {
            throw new HTTP400Error_1.default({ message: "Save a flow with trigger keywords before publishing" });
        }
        for (const trigger of triggers) {
            const conflicts = await chatbotTrigger_model_1.default.findConflicts({
                phoneNumberId: trigger.phone_number_id,
                triggers: [trigger.trigger_word],
                excludeChatBotId: chatBotId,
            });
            if (conflicts.length) {
                throw new HTTP400Error_1.default({ message: "Some trigger keywords are already assigned to another published chatbot.", conflicts });
            }
        }
        await chatbot_model_1.default.setPublishedState(chatBotId, true);
        return {
            success: true,
        };
    }
    async getChatBotById(chatBotId) {
        // ✅ 1. Check chatbot exists
        const bot = await chatbot_model_1.default.findById(chatBotId);
        if (!bot) {
            throw new HTTP400Error_1.default({ message: 'ChatBot not exists' });
        }
        const edges = await chatBotEdge_model_1.default.findByChatBotId(chatBotId);
        const nodes = await chatBotNode_model_1.default.findByChatBotId(chatBotId);
        return { ...bot, edges, nodes };
    }
    async getPublishedBotByUser(userId) {
        const bot = await chatbot_model_1.default.getPublishedBotByUser(userId);
        return bot;
    }
    async unpublishedChatBot(userId, chatBotId) {
        const bot = await chatbot_model_1.default.findById(chatBotId);
        if (!bot) {
            throw new HTTP400Error_1.default({
                message: "ChatBot not exists",
            });
        }
        if (bot.user_id !== userId) {
            throw new HTTP400Error_1.default({ message: "ChatBot does not belong to this user" });
        }
        await chatbot_model_1.default.setPublishedState(chatBotId, false);
        return {
            success: true,
        };
    }
    async createFlow(userId, data) {
        const { chatBotId, name, nodes, edges, phoneNumberIds = [], } = data;
        console.log("Data", data);
        const bot = await chatbot_model_1.default.findById(chatBotId);
        if (!bot) {
            throw new HTTP400Error_1.default({
                message: "ChatBot flow not exists",
            });
        }
        // ---------------------------------
        // Get Trigger Node
        // ---------------------------------
        const triggerNode = nodes.find((node) => node.type === "trigger");
        if (!triggerNode) {
            throw new HTTP400Error_1.default({
                message: "Flow must contain a trigger node",
            });
        }
        // ---------------------------------
        // Extract Trigger Keywords
        // ---------------------------------
        const rawTriggers = triggerNode?.data?.attributes?.keywords || [];
        if (!Array.isArray(rawTriggers) ||
            rawTriggers.length === 0) {
            throw new HTTP400Error_1.default({
                message: "At least one trigger keyword is required",
            });
        }
        // ---------------------------------
        // Normalize Trigger Keywords
        // ---------------------------------
        const triggerWords = [
            ...new Set(rawTriggers
                .filter((keyword) => typeof keyword === "string")
                .map((keyword) => keyword
                .trim()
                .toLowerCase()
                .replace(/\s+/g, " "))
                .filter(Boolean)),
        ];
        if (!triggerWords.length) {
            throw new HTTP400Error_1.default({ message: "At least one non-empty trigger keyword is required" });
        }
        // ---------------------------------
        // Validate Phone Numbers
        // ---------------------------------
        if (!Array.isArray(phoneNumberIds) ||
            phoneNumberIds.length === 0) {
            throw new HTTP400Error_1.default({
                message: "At least one phone number is required",
            });
        }
        // Validate conditions before replacing the saved flow.
        for (const node of nodes) {
            if (node.data?.key !== '@condition/condition-action')
                continue;
            const title = node.data.title || node.id;
            const conditions = node.data.attributes?.conditions;
            if (Array.isArray(conditions)) {
                for (const condition of conditions) {
                    const field = typeof condition?.field === 'string'
                        ? condition.field.trim().replace(/^\{\{\s*|\s*\}\}$/g, '').trim()
                        : '';
                    const comparator = String(condition?.comparator || 'equals').replace(/[\s_-]/g, '').toLowerCase();
                    if (['http_response.success', 'http_response_success'].includes(field) &&
                        ['equals', 'equal', 'eq', '==', '===', 'notequals', 'notequal', 'neq', '!=', '!=='].includes(comparator) &&
                        (condition.value == null || (typeof condition.value === 'string' && !condition.value.trim()))) {
                        throw new HTTP400Error_1.default({
                            message: `Condition "${title}" compares HTTP success with an empty value. Set the value to true or false.`,
                        });
                    }
                }
            }
            for (const branch of [true, false]) {
                const targets = new Set(edges
                    .filter((edge) => edge.source === node.id && (0, condition_logic_1.getConditionBranch)(edge) === branch)
                    .map((edge) => edge.target));
                if (targets.size > 1) {
                    throw new HTTP400Error_1.default({
                        message: `Condition "${title}" has multiple destinations for its ${branch} branch. Connect that branch to one destination.`,
                    });
                }
            }
        }
        // ---------------------------------
        // Check Trigger Conflicts
        // ---------------------------------
        for (const phoneNumberId of phoneNumberIds) {
            const conflicts = await chatbotTrigger_model_1.default.findConflicts({
                phoneNumberId,
                triggers: triggerWords,
                excludeChatBotId: chatBotId,
            });
            if (conflicts.length > 0) {
                throw new HTTP400Error_1.default({
                    message: "Some trigger keywords are already assigned to another chatbot.",
                    conflicts,
                });
            }
        }
        // ---------------------------------
        // Save Flow Logic
        // ---------------------------------
        const messageCount = nodes.filter((node) => node.type === "message").length;
        await chatbot_model_1.default.update(chatBotId, {
            flow_type: messageCount >= 3 ? "form" : "menu",
        });
        // delete old nodes/edges
        await chatBotEdge_model_1.default.deleteChatBotEdge(chatBotId);
        await chatBotNode_model_1.default.deleteChatBotNode(chatBotId);
        // create nodes
        const nodeIdMap = {};
        const formattedNodes = nodes.map((node) => {
            const newId = (0, uuid_1.v4)();
            nodeIdMap[node.id] = newId;
            return {
                id: newId,
                user_id: userId,
                chatBotId,
                type: node.type,
                data: JSON.stringify(node.data),
                position: JSON.stringify(node.position || {
                    x: 0,
                    y: 0,
                }),
                created_at: new Date(),
            };
        });
        await chatBotNode_model_1.default.createNodes(formattedNodes);
        // create edges
        const formattedEdges = edges.map((edge) => {
            const edgeData = {
                ...(typeof edge.data === 'string' ? JSON.parse(edge.data) : edge.data || {}),
            };
            // React Flow puts connection handles at the top level; persist them in JSON.
            if (edge.sourceHandle != null)
                edgeData.sourceHandle = edge.sourceHandle;
            if (edge.targetHandle != null)
                edgeData.targetHandle = edge.targetHandle;
            const sourceNode = nodes.find((node) => node.id === edge.source);
            if (sourceNode?.data?.key === '@condition/condition-action') {
                const branch = (0, condition_logic_1.getConditionBranch)({ ...edge, data: edgeData });
                if (branch !== undefined)
                    edgeData.condition = branch;
                for (const branchName of ['true', 'false']) {
                    if (edgeData.sourceHandle === `condition-${branchName}-${edge.source}`) {
                        edgeData.sourceHandle = `condition-${branchName}-${nodeIdMap[edge.source]}`;
                    }
                }
            }
            return {
                id: (0, uuid_1.v4)(),
                user_id: userId,
                chatBotId,
                source: nodeIdMap[edge.source],
                target: nodeIdMap[edge.target],
                label: edge.label || null,
                data: JSON.stringify(edgeData),
                created_at: new Date(),
            };
        });
        await chatBotEdge_model_1.default.createEdges(formattedEdges);
        // ---------------------------------
        // Save Triggers
        // ---------------------------------
        await chatbotTrigger_model_1.default.deleteByChatBot(chatBotId);
        const triggerRows = [...new Set(phoneNumberIds)].flatMap((phoneNumberId) => triggerWords.map((triggerWord) => ({
            chatbot_id: chatBotId,
            phone_number_id: phoneNumberId,
            trigger_word: triggerWord,
            active: bot.published === true,
            created_at: new Date(),
        })));
        await chatbotTrigger_model_1.default.createMany(triggerRows);
        return {
            chatBotId,
            triggerWords,
            phoneNumberIds,
        };
    }
}
exports.default = new chatBotService();
