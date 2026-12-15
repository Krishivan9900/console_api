"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resumeAfterFpoLeadImport = resumeAfterFpoLeadImport;
const chatSession_model_1 = __importDefault(require("../../models/chatSession.model"));
const runtimeBot_1 = require("./runtimeBot");
const executeNode_1 = require("./engine/executeNode");
/** Continue an upload question only after the spreadsheet webhook has imported its rows. */
async function resumeAfterFpoLeadImport({ phoneNumberId, phone, document, result, expectedSession, executeNextNode = true }) {
    if (result.success !== true || result.imported_count <= 0 || result.failed_count !== 0)
        return null;
    const session = await chatSession_model_1.default.findActiveByPhoneNumberId(phone, phoneNumberId);
    if (!session)
        return null;
    if (expectedSession && (session.id !== expectedSession.id ||
        session.current_node_id !== expectedSession.current_node_id))
        return null;
    const bot = await (0, runtimeBot_1.getRuntimeBot)(phoneNumberId, session.chatbot_id);
    if (!bot)
        return null;
    const current = bot.nodes.find((node) => node.id === session.current_node_id);
    if (current?.data?.key !== '@whatsapp/ask-question' ||
        current.data.attributes?.variable !== 'excel_file' ||
        current.data.attributes?.resumeOnFpoImport !== true)
        return null;
    const targets = [...new Set(bot.edges.filter((edge) => edge.source === current.id)
            .map((edge) => edge.target))];
    const next = targets.length === 1 ? bot.nodes.find((node) => node.id === targets[0]) : null;
    if (!next)
        return null;
    const variables = {
        ...(session.variables || {}),
        excel_file: { id: document.id, filename: document.filename, mime_type: document.mime_type },
        fpo_import_result: {
            imported_count: result.imported_count,
            failed_count: result.failed_count,
            role_counts: result.role_counts || {},
        },
    };
    await chatSession_model_1.default.update(session.id, {
        current_node_id: next.id,
        variables,
        last_message: document.filename || 'FPO lead spreadsheet',
    });
    // Imports can finish the upload step without automatically running more nodes.
    if (!executeNextNode)
        return null;
    return (0, executeNode_1.executeNode)({
        bot,
        session: { ...session, current_node_id: next.id, variables },
        currentNode: next,
    });
}
