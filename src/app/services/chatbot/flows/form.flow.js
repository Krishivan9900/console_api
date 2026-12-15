"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.formFlow = void 0;
const chatSession_model_1 = __importDefault(require("../../../models/chatSession.model.js"));
const utils_1 = require("../../../../utils.js");
const formFlow = async ({ bot, session, incomingText, incomingId }) => {
    console.log("Incoming:", incomingText);
    console.log("Button ID:", incomingId);
    // Store latest user message
    await chatSession_model_1.default.update(session.id, {
        last_message: incomingText
    });
    let edge = null;
    /**
     * CASE 1:
     * Initial interactive selection
     * current_node_id is NULL
     */
    if (!session.current_node_id && incomingId) {
        edge = bot.edges.find((e) => e.data?.sourceHandle === incomingId);
    }
    /**
     * CASE 2:
     * Existing flow navigation
     */
    else if (session.current_node_id) {
        // Interactive node routing
        if (incomingId) {
            edge = bot.edges.find((e) => e.source === session.current_node_id &&
                e.data?.sourceHandle === incomingId);
        }
        // Sequential text/form routing
        else {
            edge = bot.edges.find((e) => e.source === session.current_node_id);
        }
    }
    console.log("Matched Edge:", edge);
    if (!edge)
        return null;
    // Find next node
    const nextNode = bot.nodes.find((n) => n.id === edge.target);
    if (!nextNode)
        return null;
    console.log("Next Node:", nextNode);
    // NOW store next node
    await chatSession_model_1.default.update(session.id, {
        current_node_id: nextNode.id
    });
    return (0, utils_1.buildResponse)(nextNode);
};
exports.formFlow = formFlow;
