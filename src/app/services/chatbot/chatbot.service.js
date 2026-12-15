"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.transporter = void 0;
exports.handleIncomingMessageChatBot = handleIncomingMessageChatBot;
const chatSession_model_1 = __importDefault(require("../../models/chatSession.model.js"));
const runtimeBot_1 = require("./runtimeBot");
const message_service_1 = __importDefault(require("../message.service.js"));
const nodemailer_1 = __importDefault(require("nodemailer"));
const flow_router_1 = require("./flow.router");
const contact_model_1 = __importDefault(require("../../models/contact.model.js"));
const user_model_1 = __importDefault(require("../../models/user.model"));
const phoneNumber_model_1 = __importDefault(require("../../models/phoneNumber.model"));
const trigger_logic_1 = require("./trigger.logic");
exports.transporter = nodemailer_1.default.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
    },
});
async function handleIncomingMessageChatBot(phoneNumberId, message, profile_name) {
    try {
        console.log("📥 Incoming:", phoneNumberId, message);
        const phone = message.from;
        const incomingId = message?.interactive?.button_reply?.id ||
            message?.interactive?.list_reply?.id ||
            message?.button?.payload ||
            null;
        const incomingText = (0, trigger_logic_1.normalizeTriggerText)(message?.text?.body ||
            message?.interactive?.button_reply?.title ||
            message?.interactive?.list_reply?.title ||
            message?.button?.text ||
            "");
        console.log("📩 Parsed:", { phone, incomingText });
        console.log("Incoming Id", incomingId);
        // 1️⃣ Get bot
        console.log("🔍 Finding bot for phone number:", phoneNumberId);
        // Menu titles can contain start keywords such as "Order" and "AI services".
        // Use their saved reply IDs to continue the active conversation first.
        const replySession = incomingId
            ? await chatSession_model_1.default.findActiveByPhoneNumberId(phone, phoneNumberId)
            : null;
        const replyBot = replySession
            ? await (0, runtimeBot_1.getRuntimeBot)(phoneNumberId, replySession.chatbot_id)
            : null;
        const isMenuReply = Boolean(replyBot && (0, trigger_logic_1.getInteractiveReplyEdge)(replyBot, incomingId, replySession.current_node_id));
        let bot = isMenuReply ? replyBot : incomingText
            ? await (0, runtimeBot_1.getRuntimeBot)(phoneNumberId, undefined, incomingText)
            : null;
        const triggerMatched = !isMenuReply && Boolean(bot);
        let startOnAnyText = false;
        if (triggerMatched) {
            await chatSession_model_1.default.deactivateOtherBots(phone, phoneNumberId, bot.id);
        }
        else if (!bot) {
            console.info('[Chatbot Routing] No keyword flow selected; checking active session', { phoneNumberId });
            const activeSession = replySession || await chatSession_model_1.default.findActiveByPhoneNumberId(phone, phoneNumberId);
            bot = replyBot || (activeSession ? await (0, runtimeBot_1.getRuntimeBot)(phoneNumberId, activeSession.chatbot_id) : null);
            // Use any non-empty first text as a start message. Answers in an active
            // flow and saved menu replies keep their existing routing.
            if (!bot && message.type === 'text' && incomingText && !incomingId) {
                bot = await (0, runtimeBot_1.getRuntimeBot)(phoneNumberId);
                startOnAnyText = Boolean(bot);
                if (bot)
                    await chatSession_model_1.default.deactivateOtherBots(phone, phoneNumberId, bot.id);
            }
            if (!bot)
                return null;
        }
        const numberMatch = incomingText.match(/\d{10,13}/);
        let fpo_info;
        if (numberMatch) {
            const fpoNumber = numberMatch[0];
            const cleanNumber = fpoNumber.replace(/\D/g, "");
            // Add 91 if not already present
            // const phoneNumber = cleanNumber.startsWith("91")
            //       ? cleanNumber
            //       : `${cleanNumber}`;
            const phoneNumber = cleanNumber;
            console.log("Phone Number", phoneNumber);
            fpo_info = await user_model_1.default.findByPhone(phoneNumber);
        }
        console.log("Fpo Info", fpo_info);
        console.log("🤖 Found bot:", bot ? bot.id : "No bot");
        if (!bot)
            return null;
        const mappedUserId = fpo_info?.id ? fpo_info?.id : bot.user_id;
        const receivingPhoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(phoneNumberId);
        if (!receivingPhoneNumber)
            return null;
        const existingContact = await contact_model_1.default.findByPhone(receivingPhoneNumber.user_id, message.from);
        if (!existingContact)
            await contact_model_1.default.create({
                user_id: receivingPhoneNumber.user_id,
                company_id: receivingPhoneNumber.company_id,
                phone_number: message.from,
                name: profile_name,
            });
        //   else{
        //       // Update contact mapping if FPO user found
        // if (existContact.user_id !== mappedUserId) {
        //   await contactModel.update(existContact.id, {
        //     name:profile_name
        //   });
        // }
        //   }
        const response = await (0, flow_router_1.flowRouter)({
            bot,
            phone,
            incomingText,
            incomingId,
            message,
            triggerMatched,
            startOnAnyText,
            phoneNumberId
        });
        // // 3️⃣ Resolve flow WITHOUT session
        // const response = resolveFlow(bot, incomingText,incomingId);
        // console.log("Response", JSON.stringify(response))
        // 4️⃣ Send message
        if (response?.ignoreMessage)
            return null;
        if (response) {
            await message_service_1.default.sendChatBotMessage(phoneNumberId, phone, response);
        }
        else {
            const chatSession = await chatSession_model_1.default.findActiveSession({ phoneNumber: phone, chatbotId: bot.id, phoneNumberId });
            if (!chatSession) {
                return null;
            }
            await chatSession_model_1.default.update(chatSession.id, {
                active: false,
                current_node_id: null,
                // completed_at: new Date(),
                updated_at: new Date(),
            });
            //       await chatSessionModel.deactivateActiveSession({
            //   phoneNumber: phone,
            //   chatbotId: bot.id,
            //   phoneNumberId,
            // });
            console.log("⚠️ No response generated to send");
        }
        return response;
    }
    catch (error) {
        console.error("❌ Chatbot Error:", error);
        return;
    }
}
function safeJSON(data) {
    try {
        return typeof data === "string" ? JSON.parse(data) : data;
    }
    catch {
        return {};
    }
}
// export default function sendEmail(to: string, subject: string, text: string,html?: string) {
//   console.log(`📧 Sending email to ${to}: ${subject}\n${text}`);
//   return transporter.sendMail({
//     from : `"Your App Name" <${process.env.SMTP_USER}>`,
//     to,
//     subject,
//     text,
//     html,
//   })
//   // Integrate with actual email service here (e.g., SendGrid, SES)
// }
// function matchTrigger(data: any, text: string) {
//   const keywords = data?.keywords || [];
//   const logic = data?.matchingLogic || "contains";
//   if (logic === "exact") {
//     return keywords.some((k: string) => k.toLowerCase() === text);
//   }
//   return keywords.some((k: string) => text.includes(k.toLowerCase()));
// }
// export const transformFeatures = (features: any) => {
//   const limits: any = {};
//   const usage: any = {};
//   Object.keys(features).forEach((key) => {
//     limits[key] = {
//       limit: features[key].limit_value
//     };
//     usage[key] = 0; // initialize usage
//   });
//   return { limits, usage };
// };
// async function handleUserFlow(bot: any, session: any, text: string, phone: string) {
//   const normalized = text.toLowerCase().trim();
//   // 1️⃣ Check trigger again (restart flow)
//   const triggerNode = bot.nodes.find((n: any) => n.type === "trigger");
//   if (triggerNode) {
//     const isMatch = matchTrigger(triggerNode.data, normalized);
//     if (isMatch) {
//       console.log("🔄 Restarting flow");
//       return await startNewFlow(bot, phone, normalized);
//     }
//   }
//   // 2️⃣ Get current node
//   const currentNode = bot.nodes.find(
//     (n: any) => n.id === session.last_node_id
//   );
//   if (!currentNode) return null;
//   console.log("📍 Current Node:", currentNode.type);
//   // 3️⃣ If interactive → handle button
//   if (currentNode.type === "interactive") {
//     return await handleInteractive(bot, session, normalized);
//   }
//   // 4️⃣ Otherwise → go next
//   return await goToNextNode(bot, session, normalized);
// }
// async function handleInteractive(bot: any, session: any, text: string) {
//   const currentNode = bot.nodes.find(
//     (n: any) => n.id === session.last_node_id
//   );
//   if (!currentNode) return null;
//   const edges = bot.edges.filter(
//     (e: any) => e.source === currentNode.id
//   );
//   console.log("👉 Matching button:", text);
//   // 🔥 MATCH USING LABEL (NOT btn_id)
//   const matchedEdge = edges.find((e: any) => {
//     const label = (e.label || "").toLowerCase().trim();
//     return label === text;
//   });
//   if (!matchedEdge) {
//     console.log("❌ No match");
//     return null;
//   }
//   const nextNode = bot.nodes.find(
//     (n: any) => n.id === matchedEdge.target
//   );
//   if (!nextNode) return null;
//   await chatSessionModel.update(session.id, {
//     last_node_id: nextNode.id,
//     last_message: text,
//   });
//   return buildResponse(nextNode);
// }
// async function goToNextNode(bot: any, session: any, text: string) {
//   const currentNode = bot.nodes.find(
//     (n: any) => n.id === session.last_node_id
//   );
//   if (!currentNode) return null;
//   const edge = bot.edges.find((e: any) => e.source === currentNode.id);
//   if (!edge) return null;
//   const nextNode = bot.nodes.find(
//     (n: any) => n.id === edge.target
//   );
//   if (!nextNode) return null;
//   await chatSessionModel.update(session.id, {
//     last_node_id: nextNode.id,
//     last_message: text,
//   });
//   return buildResponse(nextNode);
// }
// async function startNewFlow(bot: any, phone: string, text: string) {
//   const triggerNode = bot.nodes.find((n: any) => n.type === "trigger");
//   if (!triggerNode) return null;
//   const isMatch = matchTrigger(triggerNode.data, text);
//   if (!isMatch) return null;
//   const edge = bot.edges.find((e: any) => e.source === triggerNode.id);
//   if (!edge) return null;
//   const nextNode = bot.nodes.find((n: any) => n.id === edge.target);
//   if (!nextNode) return null;
//   // create session
//   await chatSessionModel.create({
//     chatBotId: bot.id,
//     phone_number: phone,
//     last_node_id: nextNode.id,
//     last_message: text,
//   });
//   return buildResponse(nextNode);
// }
// function parseJSON(data: any) {
//   try {
//     return typeof data === 'string' ? JSON.parse(data) : data;
//   } catch {
//     return {};
//   }
// }
// // function buildResponse(node: any) {
// //   console.log('NextNode', JSON.stringify(node))
// //   const data = safeJSON(node.data);
// //   if (node.type === "message") {
// //     return {
// //       type: "text",
// //       text: data.text || "",
// //     };
// //   }
// //   const type = data.interactiveType
// //   // Button Interactive  
// //   if (type === "buttons") {
// //     return {
// //       type: "interactive",
// //       interactive: {
// //         type: "button",
// //         body: {
// //           text: data.text || "Choose an option",
// //         },
// //         footer: data.footer || undefined,
// //         action: {
// //           buttons: (data.buttons || []).map((btn: any, i: number) => ({
// //             type: "reply",
// //             reply: {
// //               id: btn.id || `btn_${i}`,
// //               title: btn.title || btn,
// //             },
// //           })),
// //         },
// //       },
// //     };
// //   }
// //   // 📋 LIST MESSAGE BUILDER
// //   if (type === "list") {
// //     const rows = (data.listItems || []).map((item: any, i: number) => ({
// //       id: item.id || `row_${i}`,
// //       title: item.title || 'Option',
// //       description: item.description || ""
// //     }))
// //     const interactive: any = {
// //       type: "list",
// //       // ✅ HEADER (optional)
// //       header: data.header
// //         ? (typeof data.header === "string"
// //           ? { type: "text", text: data.header }
// //           : data.header)
// //         : undefined,
// //       // ✅ BODY (required)
// //       body: typeof data.body === "string"
// //         ? { text: data.body }
// //         : data.body || { text: "Choose an option" },
// //       // ✅ FOOTER (optional)
// //       footer: data.footer
// //         ? (typeof data.footer === "string"
// //           ? { text: data.footer }
// //           : data.footer)
// //         : undefined,
// //       // ✅ ACTION (required)
// //       action: {
// //         button: data.listButtonText || "Select Option",
// //         sections: [
// //           {
// //             title: data.listSectionTitle || "Options",
// //             rows
// //           }
// //         ],
// //       }
// //     };
// //     return {
// //       type: "interactive",
// //       interactive
// //     };
// //   }
// //   // 🔗 CTA URL BUTTON
// //   if (type === "cta_url") {
// //     const interactive: any = {
// //       type: "cta_url",
// //       body: {
// //         text: data.text || ""
// //       },
// //       footer: data.footer || undefined,
// //       action: {
// //         name: "cta_url",
// //         parameters: {
// //           display_text: data.ctaDisplayText || "Open",
// //           url: data.ctaUrl
// //         }
// //       }
// //     };
// //     // Optional Header
// //     if (data.headerType === 'image' && data.headerMedia) {
// //       interactive.header = {
// //         type: "image",
// //         image: {
// //           link: data.headerMedia
// //         }
// //       };
// //     } else if (data.headerType === 'text' && data.header) {
// //       interactive.header = {
// //         type: "text",
// //         text: data.header
// //       };
// //     }
// //     return {
// //       type: "interactive",
// //       interactive
// //     }
// //   }
// //   // 🎞️ CAROUSEL (Meta = "product" or "generic template")
// //   if (type === "carousel") {
// //     return {
// //       type: "interactive",
// //       interactive: {
// //         type: "carousel", // or "catalog_message" depending on API
// //         body: {
// //           text: data.text || "Browse items"
// //         },
// //         action: {
// //           cards: data.carouselCards || []
// //         }
// //       }
// //     };
// //   }
// //   // 🖼️ MEDIA MESSAGE (image header)
// //   if (type === "media") {
// //     return {
// //       type: "image",
// //       image: {
// //         link: data.mediaUrl,
// //         caption: data.text || ""
// //       }
// //     };
// //   }
// //   // Interactive Handling
// //   if (node.type === "buttons") {
// //   }
// //   return null;
// // }
