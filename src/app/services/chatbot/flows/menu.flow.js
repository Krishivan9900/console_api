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
const farmerRegistration_1 = require("./farmerRegistration");
const axios = require('axios');
const DEFAULT_FARMER_API_BASE_URL = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
const standaloneOrderFailure = 'We could not save the farmer order. Please try again later.';
const farmerInputPrompts = {
    en: {
        voice: 'Please send a voice note with the farmer name, mobile number, pincode, and any location or input requirements.',
        text: 'Please type the farmer name, mobile number, pincode, and any location or input requirements in one message.',
        ai: 'Ask a farming or Krishivan service question, or send a crop photo for analysis. *Help:* Send *menu* to see the options list.',
        unavailable: 'This option is not configured yet. Please contact your administrator.',
    },
    hi: {
        voice: 'किसान का नाम, मोबाइल नंबर, पिनकोड और अन्य जानकारी बोलकर एक वॉइस नोट भेजें।',
        text: 'किसान का नाम, मोबाइल नंबर, पिनकोड और अन्य जानकारी एक संदेश में लिखें।',
        ai: 'खेती या कृषिवन सेवा से जुड़ा सवाल पूछें या फसल की तस्वीर भेजें। *मदद:* विकल्पों की सूची देखने के लिए *menu* भेजें।',
        unavailable: 'यह विकल्प अभी कॉन्फ़िगर नहीं है। कृपया अपने व्यवस्थापक से संपर्क करें।',
    },
    te: {
        voice: 'రైతు పేరు, మొబైల్ నంబర్, పిన్‌కోడ్ మరియు ఇతర వివరాలతో వాయిస్ మెసేజ్ పంపండి.',
        text: 'రైతు పేరు, మొబైల్ నంబర్, పిన్‌కోడ్ మరియు ఇతర వివరాలను ఒక మెసేజ్‌లో టైప్ చేయండి.',
        ai: 'వ్యవసాయం లేదా కృషివన్ సేవల గురించి ప్రశ్న అడగండి లేదా పంట ఫోటో పంపండి. *సహాయం:* ఎంపికల జాబితా కోసం *menu* పంపండి.',
        unavailable: 'ఈ ఎంపిక ఇంకా కాన్ఫిగర్ కాలేదు. దయచేసి మీ నిర్వాహకుడిని సంప్రదించండి.',
    },
    kn: {
        voice: 'ರೈತರ ಹೆಸರು, ಮೊಬೈಲ್ ಸಂಖ್ಯೆ, ಪಿನ್‌ಕೋಡ್ ಮತ್ತು ಇತರ ವಿವರಗಳನ್ನು ಧ್ವನಿ ಸಂದೇಶದಲ್ಲಿ ಕಳುಹಿಸಿ.',
        text: 'ರೈತರ ಹೆಸರು, ಮೊಬೈಲ್ ಸಂಖ್ಯೆ, ಪಿನ್‌ಕೋಡ್ ಮತ್ತು ಇತರ ವಿವರಗಳನ್ನು ಒಂದೇ ಸಂದೇಶದಲ್ಲಿ ಟೈಪ್ ಮಾಡಿ.',
        ai: 'ಕೃಷಿ ಅಥವಾ ಕೃಷಿವನ್ ಸೇವೆಗಳ ಬಗ್ಗೆ ಪ್ರಶ್ನೆ ಕೇಳಿ ಅಥವಾ ಬೆಳೆಯ ಫೋಟೋ ಕಳುಹಿಸಿ. *ಸಹಾಯ:* ಆಯ್ಕೆಗಳ ಪಟ್ಟಿಯನ್ನು ನೋಡಲು *menu* ಕಳುಹಿಸಿ.',
        unavailable: 'ಈ ಆಯ್ಕೆಯನ್ನು ಇನ್ನೂ ಹೊಂದಿಸಲಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    },
};
const standaloneFarmerOrderNode = (language) => ({
    id: `standalone-farmer-order-${language}`,
    data: {
        key: '@whatsapp/send-business-flow',
        title: `Farmer Order Form (${language})`,
        attributes: { language, isOrderForm: true },
    },
});
function extractFarmerList(responseData) {
    const envelopes = [responseData, responseData?.data, responseData?.data?.data];
    for (const envelope of envelopes) {
        if (Array.isArray(envelope)) return envelope;
        if (Array.isArray(envelope?.farmers)) return envelope.farmers;
        if (Array.isArray(envelope?.items)) return envelope.items;
    }
    return null;
}
function normalizeOrderMobile(mobile) {
    return String(mobile || '').replace(/\D/g, '').slice(-10);
}
async function submitVleOrFpoSelfOrder({ session, message, submission }) {
    const userModel = require('../../../models/user.model.js');
    const { findDashboardUploader } = require('../../dashboardUploader');
    const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
    const sender = normalizeOrderMobile(message.from);
    let uploader;
    try {
        uploader = await findDashboardUploader(message.from);
    } catch (error) {
        console.error('[Standalone farmer order] Dashboard account lookup failed:', error?.code || error?.name || 'Unknown error');
        return { success: false, message: standaloneOrderFailure };
    }
    const role = String(uploader?.role || session.variables?.dashboard_role || '').trim().toLowerCase();
    if (!uploader || !['vle', 'fpo'].includes(role)) {
        return { success: false, message: 'This order is available only to active VLE and FPO dashboard accounts.' };
    }
    if (!internalApiKey) {
        return { success: false, message: 'We could not save the order because the API configuration is incomplete.' };
    }

    const suppliedMobile = normalizeOrderMobile(submission.data.farmer_mobile);
    let roleId = uploader.id || uploader.user_id;
    let firm = sender;
    let createdById = uploader.user_id || uploader.id;
    let targetUser = null;

    // A VLE remains the seller even when a farmer mobile is supplied.
    // The farmer service verifies the sender and snapshots the VLE state.
    if (role === 'fpo' && suppliedMobile) {
        try {
            targetUser = await userModel.findByPhone(suppliedMobile);
        } catch (error) {
            console.warn('[Standalone farmer order] Local user lookup failed:', error?.message || error);
        }
        if (targetUser) {
            roleId = targetUser.role_id || targetUser.id || targetUser.user_id || roleId;
            createdById = targetUser.parent_user_id || targetUser.user_id || createdById;
            if (targetUser.parent_user_id) {
                try {
                    const parentFpo = await userModel.findById(targetUser.parent_user_id);
                    if (parentFpo?.phone) firm = String(parentFpo.phone).replace(/\D/g, '').slice(-10);
                } catch (error) {
                    console.warn('[Standalone farmer order] FPO lookup failed:', error?.message || error);
                }
            }
        } else {
            const checkUserUrl = process.env.FARMER_SERVICE_API_URL?.replace(/\/$/, '')
                ? `${process.env.FARMER_SERVICE_API_URL.replace(/\/$/, '')}/check-user`
                : 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/check-user';
            try {
                const lookup = await axios.post(checkUserUrl, { mobile_number: suppliedMobile }, {
                    timeout: 10000,
                    headers: { 'X-Internal-Api-Key': internalApiKey, 'Content-Type': 'application/json' },
                    validateStatus: () => true,
                });
                const candidate = lookup.data?.success === true
                    ? (Array.isArray(lookup.data?.data) ? lookup.data.data[0] : lookup.data?.data)
                    : null;
                if (candidate) {
                    roleId = candidate.role_id || candidate.id || candidate.user_id || roleId;
                    createdById = candidate.parent_user_id || candidate.user_id || createdById;
                    if (candidate.parent_phone || candidate.fpo_phone) {
                        firm = String(candidate.parent_phone || candidate.fpo_phone).replace(/\D/g, '').slice(-10);
                    }
                }
            } catch (error) {
                console.warn('[Standalone farmer order] Check-user lookup failed:', error?.message || error);
            }
            firm = role === 'fpo' ? sender : firm;
        }
    }

    const productName = String(submission.data.product || '').trim();
    const productId = `Product-${Date.now()}`;
    const payload = {
        productId,
        firm,
        user_id: roleId,
        ...(role === 'vle' && { vleBooking: true, farmer_mobile: suppliedMobile }),
        type: 'input',
        status: 'IN_PROCESS',
        subtotal: 0,
        total_price: 0,
        total_discount: 0,
        delivery_fees: 0,
        total_fees: 0,
        billing_type: 'CASH',
        createdById,
        mode_of_booking: 'DELIVERY',
        cart: [{
            product_name: productName,
            qty: 1,
            unit: 0,
            sizeColor: null,
            product_id: productId,
            image: null,
            category: [],
            subcategory: [],
            price: 0,
            discount: 0,
            total_no: null,
        }],
        is_deleted: false,
    };
    const orderApiUrl = process.env.FARMER_SERVICE_API_URL?.replace(/\/$/, '')
        || 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
    try {
        const response = await axios.post(`${orderApiUrl}/order`, payload, {
            timeout: 10000,
            headers: { 'X-Internal-Api-Key': internalApiKey, 'X-WhatsApp-Sender': message.from, 'Content-Type': 'application/json' },
            validateStatus: () => true,
        });
        if (response.status < 200 || response.status >= 300 ||
            response.data?.success !== true || !response.data?.orderId) {
            console.error('[Standalone farmer order] Order API rejected the request:', response.status);
            const message = response.status === 400 && role === 'vle'
                ? 'Check the farmer mobile number and your VLE state. Orders must be delivered in your registered state.'
                : standaloneOrderFailure;
            return { success: false, message };
        }
        return {
            success: true,
            message: `Order registered successfully. Order ID: ${String(response.data.orderId)}`,
        };
    } catch (error) {
        console.error('[Standalone farmer order] Order API request failed:', error?.code || error?.name || 'Unknown error');
        return { success: false, message: standaloneOrderFailure };
    }
}
async function submitStandaloneFarmerOrder({ session, message, submission, returnNodeId }) {
    const phone = message.from;
    const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
    const finish = async (text, lastMessage) => {
        const variables = {
            ...(session.variables || {}),
            standalone_farmer_order_active: false,
            farmer_registration_flow_token: null,
            whatsapp_message_id: message.id,
        };
        await chatSession_model_1.default.update(session.id, {
            variables,
            ...(returnNodeId ? { current_node_id: returnNodeId } : {}),
            last_message: lastMessage,
        });
        const language = variables.standalone_farmer_order_language || 'en';
        const role = String(variables.dashboard_role || '').trim().toLowerCase();
        const response = {
            type: 'text',
            text: `${text}\n\n*Next:* Choose an option below, or send *menu* to see the list again.`,
        };
        if (!['vle', 'fpo'].includes(role)) {
            console.error('Farmer Order completed without a valid dashboard role.', { sessionId: session.id });
            return response;
        }
        const options = require('../uploadMenu').farmerServicesMenu(language, role);
        return { messages: [response, options] };
    };
    if (!phone || phone !== (session.variables?.phone_number || session.phone_number) || !internalApiKey) {
        console.error('Standalone Farmer Order is missing a verified sender or internal API key.');
        return finish(standaloneOrderFailure, 'Farmer order submission failed');
    }
    if (session.variables?.standalone_farmer_order_mode === 'self') {
        const result = await submitVleOrFpoSelfOrder({ session, message, submission });
        return finish(result.message, result.success ? 'Farmer order submitted' : 'Farmer order submission failed');
    }

    const baseUrl = (process.env.FARMER_SERVICE_BASE_URL || DEFAULT_FARMER_API_BASE_URL).replace(/\/+$/, '');
    const farmerApiRole = String(session.variables?.dashboard_role || '').trim().toLowerCase() === 'fpo'
        ? 'fpo'
        : 'vle';
    const farmerApiPath = `/api/${farmerApiRole}/farmers`;
    const requestHeaders = {
        'Content-Type': 'application/json',
        'X-Internal-Api-Key': internalApiKey,
        'X-WhatsApp-Sender': phone,
    };
    const farmerMobile = String(submission.data.farmer_mobile).replace(/\D/g, '').slice(-10);
    if (farmerApiRole === 'fpo') {
        let response;
        try {
            response = await axios({
                method: 'POST',
                url: `${baseUrl}${farmerApiPath}/${encodeURIComponent(farmerMobile)}/requirements`,
                headers: {
                    ...requestHeaders,
                    'Idempotency-Key': `${message.id}:requirement`,
                },
                data: {
                    requirements: [{
                        category: 'other',
                        product_name: submission.data.product,
                    }],
                },
                timeout: 30000,
                validateStatus: () => true,
            });
        } catch (error) {
            console.error('FPO Farmer requirement request failed:', error?.code || error?.name || 'Unknown error');
            return finish(standaloneOrderFailure, 'Farmer order submission failed');
        }
        const requirementIds = response.data?.data?.requirement_ids;
        if (response.status < 200 || response.status >= 300 ||
            response.data?.success !== true || !Array.isArray(requirementIds) || requirementIds.length === 0) {
            console.error('FPO Farmer requirement was rejected by the Farmer Service:', response.status);
            return finish(standaloneOrderFailure, 'Farmer order submission failed');
        }
        return finish('Product saved successfully for this farmer.', 'Farmer product requirement submitted');
    }

    const pageSize = 10;
    // FPO orders use the submitted mobile directly. Only the VLE flow needs
    // to page through its list to obtain a public farmer ID.
    const isFpo = String(session.variables?.dashboard_role || '').trim().toLowerCase() === 'fpo';
    let farmerReference = isFpo ? farmerMobile : null;
    let page = 1;
    let totalPages = 1;
    let previousPageSignature;
    while (!isFpo && page <= totalPages) {
        let lookupResponse;
        try {
            lookupResponse = await axios({
                method: 'GET',
                url: `${baseUrl}${farmerApiPath}?page=${page}&limit=${pageSize}`,
                headers: requestHeaders,
                timeout: 30000,
                validateStatus: () => true,
            });
        } catch (error) {
            console.error('Standalone Farmer Order farmer lookup failed:', error?.code || error?.name || 'Unknown error');
            return finish(standaloneOrderFailure, 'Farmer order submission failed');
        }

        const lookupData = lookupResponse.data;
        const farmers = extractFarmerList(lookupData);
        const lookupExplicitlyFailed = lookupData?.success === false ||
            lookupData?.data?.success === false || lookupData?.data?.data?.success === false;
        if (lookupResponse.status < 200 || lookupResponse.status >= 300 ||
            lookupExplicitlyFailed || !farmers) {
            console.error('Standalone Farmer Order farmer lookup was rejected by the Farmer Service:', {
                status: lookupResponse.status,
                success: lookupData?.success,
                responseKeys: lookupData && typeof lookupData === 'object' ? Object.keys(lookupData) : [],
            });
            return finish(standaloneOrderFailure, 'Farmer order submission failed');
        }

        const farmer = farmers.find(item => {
            const mobile = item?.mobile || item?.mobile_number || item?.phone_number || item?.phone || '';
            return String(mobile).replace(/\D/g, '').slice(-10) === farmerMobile;
        });
        if (farmer) {
            const matchedFarmerId = farmer.farmer_id || farmer.farmerId || farmer.id;
            if (!matchedFarmerId) {
                console.error('Standalone Farmer Order matched a farmer without a farmer ID.');
                return finish(standaloneOrderFailure, 'Farmer order submission failed');
            }
            farmerReference = matchedFarmerId;
            break;
        }

        const pageSignature = farmers.map(item => item?.farmer_id || item?.farmerId || item?.id ||
            item?.mobile || item?.mobile_number || item?.phone_number || item?.phone || '').join('|');
        const pagination = lookupData?.pagination || lookupData?.data?.pagination ||
            lookupData?.data?.data?.pagination || lookupData?.meta?.pagination ||
            lookupData?.data?.meta?.pagination;
        const reportedTotalPages = Number(pagination?.total_pages ?? pagination?.totalPages);
        const reportedHasNext = pagination?.has_next_page ?? pagination?.hasNextPage ??
            pagination?.has_more ?? pagination?.hasMore;
        if (Number.isInteger(reportedTotalPages) && reportedTotalPages >= page) {
            totalPages = reportedTotalPages;
        } else if (reportedHasNext !== undefined) {
            totalPages = reportedHasNext === true || reportedHasNext === 1 || reportedHasNext === 'true'
                ? page + 1 : page;
        } else if (farmers.length < pageSize) {
            totalPages = page;
        } else if (pageSignature && pageSignature === previousPageSignature) {
            console.error('Standalone Farmer Order farmer lookup repeated a page without pagination metadata.');
            return finish(standaloneOrderFailure, 'Farmer order submission failed');
        } else {
            totalPages = page + 1;
        }
        previousPageSignature = pageSignature;
        page += 1;
    }

    if (!farmerReference) {
        console.error('Standalone Farmer Order could not find the requested mobile in the VLE farmer list.');
        return finish('We could not find this farmer in your VLE farmer list. Please check the phone number and try again.',
            'Farmer order farmer not found');
    }

    let response;
    try {
        response = await axios({
            method: 'POST',
            url: `${baseUrl}/api/${isFpo ? 'fpo' : 'vle'}/farmers/${encodeURIComponent(farmerReference)}/requirements`,
            headers: {
                ...requestHeaders,
                'Idempotency-Key': `${message.id}:requirement`,
            },
            data: {
                requirements: [{
                    category: 'other',
                    product_name: submission.data.product,
                }],
            },
            timeout: 30000,
            validateStatus: () => true,
        });
    } catch (error) {
        console.error('Standalone Farmer Order request failed:', error?.code || error?.name || 'Unknown error');
        return finish(standaloneOrderFailure, 'Farmer order submission failed');
    }

    const requirementIds = response.data?.data?.requirement_ids;
    if (response.status < 200 || response.status >= 300 ||
        response.data?.success !== true || !Array.isArray(requirementIds) || requirementIds.length === 0) {
        console.error('Standalone Farmer Order was rejected by the Farmer Service:', response.status);
        return finish(standaloneOrderFailure, 'Farmer order submission failed');
    }
    return finish('Product saved successfully for this farmer.', 'Farmer product requirement submitted');
}
const menuFlow = async ({ bot, session, incomingId, incomingText, message }) => {
    console.log("Menu Incoming ID", incomingId, incomingText);
    if (session.variables?.standalone_farmer_order_active === true &&
        message?.interactive?.nfm_reply) {
        const language = session.variables.standalone_farmer_order_language || 'en';
        const currentNode = standaloneFarmerOrderNode(language);
        const submission = farmerRegistration_1.parseFarmerOrderSubmission(
            message,
            session.variables?.farmer_registration_flow_token,
            { allowMissingMobile: session.variables?.standalone_farmer_order_mode === 'self' },
        );
        if (submission.error || !message.id) {
            const form = await (0, executeNode_1.executeNode)({ bot, session, currentNode });
            return {
                messages: [{
                    type: 'text',
                    text: submission.error || 'The order submission could not be verified. Please open a new order form.',
                }, form],
            };
        }
        const standaloneLanguage = session.variables.standalone_farmer_order_language || 'en';
        const returnNode = bot.nodes.find(node =>
            node.data?.title === `VLE farmer services (${standaloneLanguage})`) ||
            bot.nodes.find(node => node.data?.title === `Services (${standaloneLanguage})`);
        return submitStandaloneFarmerOrder({
            session,
            message,
            submission,
            returnNodeId: returnNode?.id,
        });
    }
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
    if (nodeKey === "@whatsapp/send-business-flow" && message?.interactive?.nfm_reply) {
        const isOrderForm = currentNode.data.attributes?.isOrderForm === true;
        const parseSubmission = isOrderForm
            ? farmerRegistration_1.parseFarmerOrderSubmission
            : farmerRegistration_1.parseFarmerRegistrationSubmission;
        const submission = parseSubmission(
            message,
            session.variables?.farmer_registration_flow_token,
        );
        if (submission.error) {
            const form = await (0, executeNode_1.executeNode)({ bot, session, currentNode });
            return { messages: [{ type: "text", text: submission.error }, form] };
        }
        if (!message.id || !message.from || message.from !== (session.variables?.phone_number || session.phone_number)) {
            return {
                type: "text",
                text: isOrderForm
                    ? "The order submission could not be verified. Please open a new order form."
                    : "The form submission could not be verified. Please open a new registration form.",
            };
        }
        if (isOrderForm) {
            const language = currentNode.data.attributes?.language || currentNode.data.locale || 'en';
            const returnNode = bot.nodes.find(node =>
                node.data?.title === `VLE farmer services (${language})`) ||
                bot.nodes.find(node => node.data?.title === `Services (${language})`);
            if (!returnNode) {
                console.error('Farmer Order form has no services menu to return to.', { nodeId: currentNode.id });
            }
            return submitStandaloneFarmerOrder({
                session,
                message,
                submission,
                returnNodeId: returnNode?.id,
            });
        }
        const edge = bot.edges.find(item => item.source === currentNode.id);
        const nextNode = edge && bot.nodes.find(item => item.id === edge.target);
        if (!nextNode) {
            console.error(`${isOrderForm ? 'Farmer order' : 'Farmer registration'} form has no save action.`, { nodeId: currentNode.id });
            return {
                type: "text",
                text: isOrderForm
                    ? "Farmer order could not continue. Please contact support."
                    : "Farmer registration could not continue. Please contact support.",
            };
        }
        const updatedVariables = {
            ...(session.variables || {}),
            ...submission.data,
            farmer_registration_flow_token: null,
            whatsapp_message_id: message.id,
        };
        await chatSession_model_1.default.update(session.id, {
            current_node_id: nextNode.id,
            last_message: isOrderForm ? "Farmer order form submitted" : "Farmer registration form submitted",
            variables: updatedVariables,
        });
        return (0, executeNode_1.executeNode)({
            bot,
            session: { ...session, current_node_id: nextNode.id, variables: updatedVariables },
            currentNode: nextNode,
        });
    }
    // ========================================
    // GLOBAL INTERACTIVE Actions
    // ========================================
    if (incomingId) {
        const obsoleteRequirementReply =
            /^vle-services\/(en|hi|te|kn)\/(?:register-requirement|add-requirement|requirements?)$/.exec(incomingId) ||
            /^services\/(en|hi|te|kn)\/add-requirement$/.exec(incomingId);
        if (obsoleteRequirementReply) {
            const language = obsoleteRequirementReply[1] || obsoleteRequirementReply[2];
            const vleMenu = bot.nodes.find(node =>
                node.data?.title === `VLE farmer services (${language})`) ||
                bot.nodes.find(node => node.data?.attributes?.variable === 'vle_action');
            if (!vleMenu) return { ignoreMessage: true };
            return (0, executeNode_1.executeNode)({
                bot,
                session,
                currentNode: vleMenu,
            });
        }
        const farmerServiceReply = /^vle-services\/(en|hi|te|kn)\/(voice|text|excel|ai|checkout)$/.exec(incomingId);
        if (
            farmerServiceReply &&
            ['service', 'vle_action'].includes(currentNode?.data?.attributes?.variable)
        ) {
            const [, language, action] = farmerServiceReply;
            let verifiedRole;
            try {
                verifiedRole = await require('../uploadMenu').getUploadRole(message?.from);
            } catch (error) {
                console.error(
                    'Unable to verify dashboard role for farmer services',
                    error?.code || error?.name || 'Unknown error',
                );
                return {
                    type: 'text',
                    text: (0, i18n_1.chatbotText)(
                        session.variables,
                        'uploadAccessFailed',
                        'We could not verify your dashboard account. Please try again shortly.',
                    ),
                };
            }
            const role = String(verifiedRole || '').trim().toLowerCase();
            if (!['vle', 'fpo'].includes(role)) {
                return {
                    type: 'text',
                    text: (0, i18n_1.chatbotText)(
                        session.variables,
                        'uploadAccountRequired',
                        'This option is available only to active VLE and FPO dashboard accounts.',
                    ),
                };
            }
            if (!['excel', 'checkout'].includes(action) && !process.env.OPENAI_API_KEY?.trim()) {
                return {
                    type: 'text',
                    text: farmerInputPrompts[language].unavailable,
                };
            }
            const updatedVariables = {
                ...(session.variables || {}),
                dashboard_role: role,
                service_language: language,
                farmer_capture_mode: action === 'voice' || action === 'text' ? action : null,
                ai_support_active: action === 'ai',
                ai_support_history: [],
                ...(message?.id ? { whatsapp_message_id: message.id } : {}),
            };
            await chatSession_model_1.default.update(session.id, { variables: updatedVariables });
            if (action === 'checkout') {
                const prompts = {
                    en: 'Choose products in the catalogue and send the cart. Review delivery and the total before placing your order.',
                    hi: 'कैटलॉग में उत्पाद चुनकर कार्ट भेजें। ऑर्डर देने से पहले डिलीवरी और कुल राशि जाँचें।',
                    te: 'కాటలాగ్‌లో ఉత్పత్తులు ఎంచుకుని కార్ట్ పంపండి. ఆర్డర్ చేసే ముందు డెలివరీ మరియు మొత్తం తనిఖీ చేయండి.',
                    kn: 'ಕ್ಯಾಟಲಾಗ್‌ನಲ್ಲಿ ಉತ್ಪನ್ನಗಳನ್ನು ಆಯ್ಕೆ ಮಾಡಿ ಕಾರ್ಟ್ ಕಳುಹಿಸಿ. ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು ವಿತರಣೆ ಮತ್ತು ಮೊತ್ತ ಪರಿಶೀಲಿಸಿ.',
                };
                return { type: 'interactive', interactive: {
                    type: 'catalog_message', body: { text: prompts[language] }, action: { name: 'catalog_message' },
                } };
            }
            if (action === 'excel') {
                return require('../uploadMenu').uploadPrompt(message?.from, updatedVariables);
            }
            return { type: 'text', text: farmerInputPrompts[language][action] };
        }
        // Find ANY edges globally
        let updatedVariables = session.variables;
        let variable;
        let variableValue = message?.interactive?.list_reply?.title ||
            message?.interactive?.button_reply?.title || incomingText;
        const standaloneOrderReply = /^vle-services\/(en|hi|te|kn)\/(order|order-self)$/.exec(incomingId);
        if (standaloneOrderReply) {
            const [, language, action] = standaloneOrderReply;
            const verifiedRole = String(session.variables?.dashboard_role || '').trim().toLowerCase();
            const selfOrder = action === 'order-self' && ['vle', 'fpo'].includes(verifiedRole);
            const standaloneVariables = {
                ...(session.variables || {}),
                vle_action: variableValue || (selfOrder ? (verifiedRole === 'fpo' ? 'FPO Order' : 'VLE Order') : 'Farmer Order'),
                service_language: language,
                standalone_farmer_order_active: true,
                standalone_farmer_order_language: language,
                standalone_farmer_order_mode: selfOrder ? 'self' : 'requirement',
                ...(message?.id ? { whatsapp_message_id: message.id } : {}),
            };
            let standaloneNode = bot.nodes.find(node =>
                node.data?.key === '@whatsapp/send-business-flow' &&
                node.data?.attributes?.isOrderForm === true &&
                node.data?.attributes?.language === language);
            if (!standaloneNode) {
                standaloneNode = standaloneFarmerOrderNode(language);
                bot.nodes.push(standaloneNode);
            }
            await chatSession_model_1.default.update(session.id, {
                variables: standaloneVariables,
                current_node_id: standaloneNode.id,
                last_message: incomingText,
            });
            return (0, executeNode_1.executeNode)({
                bot,
                session: { ...session, variables: standaloneVariables, current_node_id: standaloneNode.id },
                currentNode: standaloneNode,
            });
        }
        console.log("Global");
        const globalEdge = (0, trigger_logic_1.getInteractiveReplyEdge)(bot, incomingId, currentNodeId);
        console.log("Global Edge", globalEdge);
        if (['vle', 'fpo'].includes(String(session.variables?.dashboard_role || '').trim().toLowerCase())) {
            const orderReply = /^vle-services\/(en|hi|te|kn)\/(order|order-self)$/.exec(incomingId);
            if (orderReply) {
                const language = orderReply[1];
                const selfOrder = orderReply[2] === 'order-self';
                const updatedVariables = {
                    ...(session.variables || {}),
                    vle_action: variableValue || 'Farmer Order',
                    service_language: language,
                    standalone_farmer_order_active: true,
                    standalone_farmer_order_language: language,
                    standalone_farmer_order_mode: selfOrder ? 'self' : 'requirement',
                    ...(message?.id ? { whatsapp_message_id: message.id } : {}),
                };
                let standaloneNode = bot.nodes.find(node =>
                    node.data?.key === '@whatsapp/send-business-flow' &&
                    node.data?.attributes?.isOrderForm === true &&
                    node.data?.attributes?.language === language);
                if (!standaloneNode) {
                    standaloneNode = standaloneFarmerOrderNode(language);
                    bot.nodes.push(standaloneNode);
                }
                await chatSession_model_1.default.update(session.id, {
                    variables: updatedVariables,
                    current_node_id: standaloneNode.id,
                    last_message: incomingText,
                });
                return (0, executeNode_1.executeNode)({
                    bot,
                    session: { ...session, variables: updatedVariables, current_node_id: standaloneNode.id },
                    currentNode: standaloneNode,
                });
            }
        }
        if (globalEdge) {
            console.log("🌍 GLOBAL ACTION:", globalEdge.data?.action);
            const nextNode = bot.nodes.find((n) => n.id === globalEdge.target);
            const sourceNode = bot.nodes.find((node) => node.id === globalEdge.source);
            let currentUploadRole;
            if (globalEdge.data?.action === 'skip-question') {
                variable = sourceNode?.data?.attributes?.variable;
                if (sourceNode?.id !== currentNodeId || sourceNode?.data?.key !== '@whatsapp/ask-question' ||
                    sourceNode.data.attributes.skipButton?.id !== incomingId) {
                    return { ignoreMessage: true };
                }
                updatedVariables = {
                    ...(session.variables || {}),
                    [variable]: null,
                    ...(['email', 'photo'].includes(variable) ? {
                        details: { ...session.variables?.details, [variable]: null },
                        skipped_fields: { ...session.variables?.skipped_fields, [variable]: true },
                    } : {}),
                    ...(message?.id ? { whatsapp_message_id: message.id } : {}),
                };
            }
            else if ([
                "@whatsapp/send-list-message",
                "@whatsapp/send-button-message"
            ].includes(sourceNode?.data?.key)) {
                console.log("Current Node", currentNode);
                variable = sourceNode.data?.attributes?.variable;
                if (variable === 'farmer_language' &&
                    typeof message?.interactive?.list_reply?.id === 'string') {
                    variableValue = message.interactive.list_reply.id.split('/').pop();
                }
                if (variable === 'service' && /^services\/(?:en|hi|te|kn)\/import$/.test(incomingId)) {
                    try {
                        currentUploadRole = await require('../uploadMenu').getUploadRole(message?.from);
                    } catch (error) {
                        console.error('Unable to verify dashboard role for a WhatsApp upload selection', error.message);
                        return require('../uploadMenu').uploadPrompt(message?.from, session.variables);
                    }
                    if (!currentUploadRole) {
                        return require('../uploadMenu').uploadPrompt(message?.from, session.variables);
                    }
                }
                // Handle VLE-specific farmer services
                if (variable === 'service' && /^services\/(?:en|hi|te|kn)\/(add-farmer|view-farmers)$/.test(incomingId)) {
                    const serviceType = incomingId.split('/').pop();
                    updatedVariables = {
                        ...(session?.variables || {}),
                        vle_service: serviceType,
                        service_language: incomingId.split('/')[1],
                        ...(message?.id ? { whatsapp_message_id: message.id } : {}),
                    };
                    await chatSession_model_1.default.update(session.id, {
                        current_node_id: nextNode.id,
                        variables: updatedVariables,
                        last_message: incomingText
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
                console.log("Variable Identify", variable);
                // save answer in session
                const existingVariables = session?.variables || {};
                console.log("Existing chatbot variable names", Object.keys(existingVariables));
                // if(message?.type === 'interactve'){
                //   variableValue = message?.interactive?.list_reply?.title 
                // }
                if (variable) {
                    updatedVariables = {
                        ...existingVariables,
                        [variable]: variableValue,
                        ...(currentUploadRole ? { dashboard_role: currentUploadRole } : {}),
                        ...(message?.id ? { whatsapp_message_id: message.id } : {}),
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
                    ...(message?.id ? { whatsapp_message_id: message.id } : {}),
                };
            }
            console.log("Updated chatbot variable names", Object.keys(updatedVariables || {}));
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
        return { ignoreMessage: true };
    }
    // First message from user
    if (!currentNodeId) {
        const triggerNode = bot.nodes.find((n) => {
            if (n.type === "trigger") return true;
            const data = typeof n.data === "string" ? (() => {
                try { return JSON.parse(n.data || "{}"); } catch { return {}; }
            })() : n.data || {};
            return data.type === "trigger" || data.key === "@whatsapp/on-message";
        });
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
        let answer = message?.type === 'text' && typeof message?.text?.body === 'string' &&
            ['farmer_name', 'farmer_village'].includes(variable)
            ? message.text.body
            : incomingText;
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
            ...(message?.id ? { whatsapp_message_id: message.id } : {}),
            ...(variable === 'role' ? { details: { ...existingVariables.details, role: answer } } : {}),
            ...(['email', 'photo'].includes(variable) && existingVariables.skipped_fields ? {
                skipped_fields: { ...existingVariables.skipped_fields, [variable]: false },
            } : {}),
        };
        console.log("Updated chatbot variable names", Object.keys(updatedVariables));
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
        variables: { ...(session.variables || {}), ...(message?.id ? { whatsapp_message_id: message.id } : {}) },
    });
    console.log("➡️ Next Node:", nextNode.data?.title);
    return (0, executeNode_1.executeNode)({
        bot,
        session: {
            ...session,
            current_node_id: nextNode.id,
            variables: { ...(session.variables || {}), ...(message?.id ? { whatsapp_message_id: message.id } : {}) },
        },
        currentNode: nextNode
    });
};
exports.menuFlow = menuFlow;
