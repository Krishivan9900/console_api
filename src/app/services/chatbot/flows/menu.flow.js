"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.menuFlow = void 0;
const i18n_1 = require("../i18n");
const chatSession_model_1 = __importDefault(require("../../../models/chatSession.model.js"));
const executeNode_1 = require("../engine/executeNode.js");
const utils_1 = require("../../../../utils.js");
const trigger_logic_1 = require("../trigger.logic");
const menuFlow = async ({ bot, session, incomingId, incomingText, message }) => {
    console.log("Menu Incoming ID", incomingId, incomingText);
    // =========================================
    // START FLOW
    // =========================================
    let currentNodeId = session?.current_node_id;
    // =========================================
    // GET CURRENT NODE
    // =========================================
    const currentNode = bot.nodes.find((n) => n.id === currentNodeId);
    if (!currentNode)
        return null;
    console.log("📍 Current Node:", currentNode.data?.title);
    const nodeKey = currentNode.data?.key;
    // ========================================
    // GLOBAL INTERACTIVE Actions
    // ========================================
    if (incomingId) {
        // Find ANY edges globally
        let updatedVariables = session.variables;
        let variable;
        let variableValue = message?.interactive?.list_reply?.title ||
            message?.interactive?.button_reply?.title || incomingText;
        console.log("Global");
        const globalEdge = (0, trigger_logic_1.getInteractiveReplyEdge)(bot, incomingId, currentNodeId);
        console.log("Global Edge", globalEdge);
        if (globalEdge) {
            console.log("🌍 GLOBAL ACTION:", globalEdge.data?.action);
            const nextNode = bot.nodes.find((n) => n.id === globalEdge.target);
            const sourceNode = bot.nodes.find((node) => node.id === globalEdge.source);
            if (globalEdge.data?.action === 'skip-question') {
                variable = sourceNode?.data?.attributes?.variable;
                if (sourceNode?.id !== currentNodeId || sourceNode?.data?.key !== '@whatsapp/ask-question' ||
                    !['email', 'photo'].includes(variable) || sourceNode.data.attributes.skipButton?.id !== incomingId) {
                    return { ignoreMessage: true };
                }
                updatedVariables = {
                    ...(session.variables || {}),
                    [variable]: null,
                    details: { ...session.variables?.details, [variable]: null },
                    skipped_fields: { ...session.variables?.skipped_fields, [variable]: true },
                };
            }
            else if ([
                "@whatsapp/send-list-message",
                "@whatsapp/send-button-message"
            ].includes(sourceNode?.data?.key)) {
                console.log("Current Node", currentNode);
                variable = sourceNode.data?.attributes?.variable;
                console.log("Variable Identify", variable);
                // save answer in session
                const existingVariables = session?.variables || {};
                console.log("Existsing Vairable", existingVariables);
                // if(message?.type === 'interactve'){
                //   variableValue = message?.interactive?.list_reply?.title 
                // }
                if (variable) {
                    updatedVariables = {
                        ...existingVariables,
                        [variable]: variableValue,
                        ...(variable === 'role' ? { details: { ...existingVariables.details, role: variableValue } } : {}),
                    };
                }
            }
            // if(!nextNode) return null;
            if (!nextNode) {
                await chatSession_model_1.default.update(session.id, { active: false });
                return null;
            }
            //VARIABLES
            //RESET VARIABLES
            if (globalEdge.data && !variable) {
                updatedVariables = {
                    ...(session.variables || {}),
                    phone_number: message?.from,
                };
            }
            console.log("Updated Variable", updatedVariables);
            //Update session
            await chatSession_model_1.default.update(session.id, {
                current_node_id: nextNode.id,
                variables: updatedVariables,
                last_message: incomingText
            });
            // Execute Target Node
            return await (0, executeNode_1.executeNode)({
                bot,
                session: {
                    ...session,
                    variables: updatedVariables,
                    current_node_id: nextNode.id
                },
                currentNode: nextNode
            });
        }
    }
    // First message from user
    if (!currentNodeId) {
        const triggerNode = bot.nodes.find((n) => n.type === "trigger");
        if (!triggerNode)
            return null;
        const startEdge = bot.edges.find((e) => e.source === triggerNode.id);
        if (!startEdge)
            return null;
        currentNodeId = startEdge.target;
        // create/update session
        if (session) {
            await chatSession_model_1.default.update(session.id, {
                current_node_id: currentNodeId,
            });
        }
    }
    // =========================================
    //  ASK QUESTION FLOW
    // =========================================
    if (nodeKey === "@whatsapp/ask-question" ||
        nodeKey === "@whatsapp/send-button-message" ||
        nodeKey === "@whatsapp/send-list-message" ||
        nodeKey === "@whatsapp/ask-location") {
        const variable = currentNode.data?.attributes?.variable;
        // The spreadsheet webhook imports the file and advances this question on success.
        if (variable === 'excel_file' && currentNode.data?.attributes?.resumeOnFpoImport === true) {
            return {
                type: 'text',
                text: (0, i18n_1.chatbotText)(session.variables, 'importRetry', 'Please upload the completed Excel or CSV file, or type menu to choose a service.'),
            };
        }
        console.log("Variable Identify", variable);
        // save answer in session
        const existingVariables = session?.variables || {};
        console.log("Existing Variable", existingVariables);
        let answer = incomingText;
        // location support
        if (message?.type === "location") {
            answer = {
                latitude: message.location.latitude,
                longitude: message.location.longitude,
            };
        }
        //interactive support
        if (message?.type === 'interactive') {
            answer = message?.interactive?.list_reply?.title ||
                message?.interactive?.button_reply?.title || incomingText;
        }
        // media support
        if (message?.type === "image" ||
            message?.type === "document" ||
            message?.type === "video") {
            const mediaUrl = await (0, utils_1.downloadImage)(message?.[message.type]?.id);
            answer = mediaUrl.firebaseUrl;
        }
        const updatedVariables = {
            ...existingVariables,
            [variable]: answer,
            ...(variable === 'role' ? { details: { ...existingVariables.details, role: answer } } : {}),
            ...(['email', 'photo'].includes(variable) && existingVariables.skipped_fields ? {
                skipped_fields: { ...existingVariables.skipped_fields, [variable]: false },
            } : {}),
        };
        console.log("🧠 Variables:", updatedVariables);
        // next edge
        const edge = bot.edges.find((e) => e.source === currentNodeId);
        if (!edge)
            return null;
        const nextNode = bot.nodes.find((n) => n.id === edge.target);
        if (!nextNode)
            return null;
        await chatSession_model_1.default.update(session.id, {
            current_node_id: nextNode.id,
            last_message: incomingText,
            variables: updatedVariables,
        });
        return (0, executeNode_1.executeNode)({
            bot,
            session: {
                ...session,
                variables: updatedVariables,
                current_node_id: nextNode.id,
                last_message: incomingText
            },
            currentNode: nextNode
        });
    }
    // =========================================
    // INTERACTIVE FLOW
    // =========================================
    const edges = bot.edges.filter((e) => e.source === currentNodeId);
    // Match button/list reply ID
    let matchedEdge = edges.find((e) => e.sourceHandle === incomingId);
    // fallback text matching
    if (!matchedEdge) {
        matchedEdge = edges.find((e) => (e.label || "").toLowerCase().trim() ===
            incomingText?.toLowerCase()?.trim());
    }
    if (!matchedEdge) {
        console.log("❌ No matched edge");
        return null;
    }
    const nextNode = bot.nodes.find((n) => n.id === matchedEdge.target);
    if (!nextNode)
        return null;
    await chatSession_model_1.default.update(session.id, {
        current_node_id: nextNode.id,
        last_message: incomingText,
    });
    console.log("➡️ Next Node:", nextNode.data?.title);
    return (0, executeNode_1.executeNode)({
        bot,
        session: {
            ...session,
            current_node_id: nextNode.id
        },
        currentNode: nextNode
    });
};
exports.menuFlow = menuFlow;
