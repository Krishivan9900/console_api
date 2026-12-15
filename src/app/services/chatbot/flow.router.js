"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.flowRouter = void 0;
const chatSession_model_1 = __importDefault(require("../../models/chatSession.model"));
const menu_flow_1 = require("./flows/menu.flow");
const trigger_flow_1 = require("./flows/trigger.flow");
const flowRouter = async ({ bot, phone, incomingText, incomingId, message, phoneNumberId, triggerMatched = false, startOnAnyText = false }) => {
    // Get Session
    console.log("Flow Body", phone, incomingText, incomingId);
    if (triggerMatched || startOnAnyText) {
        await chatSession_model_1.default.deactivateActiveSession({ phoneNumber: phone, chatbotId: bot.id, phoneNumberId });
        return (0, trigger_flow_1.triggerFlow)({ bot, phone, incomingText, phoneNumberId, startOnAnyText });
    }
    const session = await chatSession_model_1.default.findActiveSession({ phoneNumber: phone, chatbotId: bot.id, phoneNumberId });
    console.log('Session', session);
    if (session) {
        if (incomingText && !incomingId &&
            !bot.nodes?.some(node => node.id === session.current_node_id)) {
            await chatSession_model_1.default.deactivateActiveSession({ phoneNumber: phone, chatbotId: bot.id, phoneNumberId });
            return (0, trigger_flow_1.triggerFlow)({ bot, phone, incomingText, phoneNumberId, startOnAnyText: true });
        }
        return await (0, menu_flow_1.menuFlow)({ bot, session, incomingId, incomingText, message });
        // if(session.current_flow === 'form'){
        //     return formFlow({bot,session,incomingText,incomingId})
        // }
        // if(session.current_flow === 'menu'){
        //     return await menuFlow({bot,session,incomingId,incomingText})
        // }
        // //No session -> interactive click
        // if(incomingId){
        //     return await menuFlow({bot,session,incomingId,incomingText})
        // }
    }
    // Default -> trigger flow
    return await (0, trigger_flow_1.triggerFlow)({ bot, phone, incomingText, phoneNumberId });
};
exports.flowRouter = flowRouter;
