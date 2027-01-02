"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const message_service_1 = __importDefault(require("../../services/message.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const uuid_1 = require("uuid");
const chatbot_service_1 = require("../../services/chatbot/chatbot.service.js");
const meta_service_1 = __importDefault(require("../../services/meta.service.js"));
const audioTranscription_service_1 = require("../../services/audioTranscription.service.js");
const aiSupport_service_1 = require("../../services/chatbot/aiSupport.service.js");
const uploadMenu = require("../../services/chatbot/uploadMenu.js");
const whatsappCheckout = require('../../services/whatsappCheckout.service');
const whatsappImport = require("../../services/whatsappLeadImport.service");
const whatsappVoiceFarmer_service_1 = require("../../services/whatsappVoiceFarmer.service");
const metaWebhookQueue_service_1 = require("../../services/metaWebhookQueue.service");
const ChatSessionModel = require('../../models/chatSession.model');
const { chatbotText } = require('../../services/chatbot/i18n');
class MessageController {
    constructor() {
        const voiceFarmerConfirmId = 'voice-farmer:confirm';
        const voiceFarmerCancelId = 'voice-farmer:cancel';
        const aiSupportPrompts = {
            en: {
                question: 'Please send a text question or crop image. *Help:* Send *menu* to see the options list.',
                unavailable: 'AI support is unavailable right now. Please try again later. *Help:* Send *menu* to see the options list.',
                imageUnavailable: 'We could not analyze that image right now. Please try another clear crop photo. *Help:* Send *menu* to see the options list.',
                answerHint: '*Help:* Send *menu* to see the options list.',
            },
            hi: {
                question: 'कृपया अपना सवाल लिखें या फसल की तस्वीर भेजें। *मदद:* विकल्पों की सूची देखने के लिए *menu* भेजें।',
                unavailable: 'AI सहायता अभी उपलब्ध नहीं है। कृपया बाद में फिर कोशिश करें। *मदद:* विकल्पों की सूची देखने के लिए *menu* भेजें।',
                imageUnavailable: 'तस्वीर का विश्लेषण नहीं हो सका। कृपया फसल की एक स्पष्ट तस्वीर भेजें। *मदद:* विकल्पों की सूची देखने के लिए *menu* भेजें।',
                answerHint: '*मदद:* विकल्पों की सूची देखने के लिए *menu* भेजें।',
            },
            te: {
                question: 'దయచేసి మీ ప్రశ్నను టైప్ చేయండి లేదా పంట ఫోటో పంపండి. *సహాయం:* ఎంపికల జాబితా కోసం *menu* పంపండి.',
                unavailable: 'AI సహాయం ప్రస్తుతం అందుబాటులో లేదు. తర్వాత మళ్లీ ప్రయత్నించండి. *సహాయం:* ఎంపికల జాబితా కోసం *menu* పంపండి.',
                imageUnavailable: 'ఈ చిత్రాన్ని విశ్లేషించలేకపోయాము. స్పష్టమైన పంట ఫోటోను మళ్లీ పంపండి. *సహాయం:* ఎంపికల జాబితా కోసం *menu* పంపండి.',
                answerHint: '*సహాయం:* ఎంపికల జాబితా కోసం *menu* పంపండి.',
            },
            kn: {
                question: 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಬೆಳೆಯ ಫೋಟೋ ಕಳುಹಿಸಿ. *ಸಹಾಯ:* ಆಯ್ಕೆಗಳ ಪಟ್ಟಿಯನ್ನು ನೋಡಲು *menu* ಕಳುಹಿಸಿ.',
                unavailable: 'AI ಸಹಾಯ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ. *ಸಹಾಯ:* ಆಯ್ಕೆಗಳ ಪಟ್ಟಿಯನ್ನು ನೋಡಲು *menu* ಕಳುಹಿಸಿ.',
                imageUnavailable: 'ಈ ಚಿತ್ರವನ್ನು ವಿಶ್ಲೇಷಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಸ್ಪಷ್ಟವಾದ ಬೆಳೆ ಫೋಟೋವನ್ನು ಮತ್ತೆ ಕಳುಹಿಸಿ. *ಸಹಾಯ:* ಆಯ್ಕೆಗಳ ಪಟ್ಟಿಯನ್ನು ನೋಡಲು *menu* ಕಳುಹಿಸಿ.',
                answerHint: '*ಸಹಾಯ:* ಆಯ್ಕೆಗಳ ಪಟ್ಟಿಯನ್ನು ನೋಡಲು *menu* ಕಳುಹಿಸಿ.',
            },
        };
        const aiSupportText = (variables, key) => {
            const language = String(variables?.service_language || 'en').toLowerCase();
            return (aiSupportPrompts[language] || aiSupportPrompts.en)[key];
        };
        const voiceFarmerConfirmation = (retryingRequirements = false) => ({
            type: 'interactive',
            interactive: {
                type: 'button',
                body: {
                    text: retryingRequirements
                        ? 'The farmer was created, but its captured requirements were not saved. Try saving them again?'
                        : 'Create this farmer and save the captured input requirements?',
                },
                action: {
                    buttons: [
                        {
                            type: 'reply',
                            reply: {
                                id: voiceFarmerConfirmId,
                                title: retryingRequirements ? 'Save requirements' : 'Create farmer',
                            },
                        },
                        { type: 'reply', reply: { id: voiceFarmerCancelId, title: 'Cancel' } },
                    ],
                },
            },
        });
        /**
         * POST /v1/messages/send
         * Send a message
         */
        this.sendMessage = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { phone_number_id, to, type, profile_name, text, template, image, video, document, audio, interactive, location, contacts, sticker, reaction, context, campaign_id } = req.body;
            if (!phone_number_id || !to || !type) {
                throw new HTTP400Error_1.default({ message: 'Phone number ID, recipient, and message type are required' });
            }
            const message = await message_service_1.default.sendMessage({
                messageUUID: (0, uuid_1.v4)(),
                user_id: req.userId,
                company_id: req.companyId,
                campaign_id: campaign_id || undefined,
                phone_number_id,
                profile_name,
                to,
                type,
                text,
                template,
                image,
                video,
                document,
                audio,
                interactive,
                location,
                contacts,
                sticker,
                reaction,
                context,
            });
            return (0, Controller_1.successResponse)(req, res, 'Message sent successfully', message, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * POST /v1/messages/send
         * Send a message
         */
        this.sendPublicMessage = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { user_id, company_id, phone_number_id, to, type, profile_name, text, template, image, video, document, audio, interactive, location, contacts, sticker, reaction, context, campaign_id } = req.body;
            if (!phone_number_id || !to || !type || !user_id) {
                throw new HTTP400Error_1.default({ message: 'Phone number ID, recipient, and message type are required' });
            }
            const message = await message_service_1.default.sendMessage({
                messageUUID: (0, uuid_1.v4)(),
                user_id: user_id,
                company_id,
                phone_number_id,
                profile_name,
                to,
                type,
                text,
                template,
                image,
                video,
                document,
                audio,
                interactive,
                location,
                contacts,
                sticker,
                reaction,
                context,
            });
            return (0, Controller_1.successResponse)(req, res, 'Message sent successfully', message, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * POST /v1/messages/mark-read
         * Mark message as read
         */
        this.markAsRead = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { phone_number_id, message_id } = req.body;
            if (!phone_number_id || !message_id) {
                throw new HTTP400Error_1.default({ message: 'Phone number ID and message ID are required' });
            }
            const result = await message_service_1.default.markAsRead({
                company_id: req.companyId,
                phone_number_id,
                message_id,
            });
            return (0, Controller_1.successResponse)(req, res, 'Message marked as read', result);
        });
        /**
         * GET /v1/messages
         * Get messages for company with pagination, filtering, and search
         */
        this.getMessages = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { status, direction, type, phone_number_id, from_date, to_date, search, page, limit, sort_by, sort_order } = req.query;
            const result = await message_service_1.default.getMessages(req.companyId, req.userId, {
                status,
                direction,
                type,
                phone_number_id,
                from_date: from_date ? new Date(from_date) : undefined,
                to_date: to_date ? new Date(to_date) : undefined,
                search,
                page,
                limit,
                sort_by,
                sort_order,
            });
            return (0, Controller_1.successResponse)(req, res, 'Messages retrieved successfully', result);
        });
        /**
         * GET /v1/messages/stats
         * Get message statistics
         */
        this.getStats = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { from_date, to_date } = req.query;
            const stats = await message_service_1.default.getMessageStats(req.companyId, from_date ? new Date(from_date) : undefined, to_date ? new Date(to_date) : undefined);
            return (0, Controller_1.successResponse)(req, res, 'Message statistics retrieved successfully', stats);
        });
        /**
         * POST /v1/webhook
         * Persist Meta callbacks to SQS before acknowledging them.
         */
        this.handleWebhook = async (req, res) => {
            try {
                const queued = await (0, metaWebhookQueue_service_1.enqueueMetaWebhook)(req.body, req.metaSignatureVerified);
                return res.status(200).json({ success: true, queued });
            }
            catch (error) {
                console.error('Webhook durable enqueue failed:', error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown error');
                return res.status(503).json({
                    success: false,
                    message: 'Webhook could not be durably queued.',
                });
            }
        };
        this.processWebhookPayload = async (payload) => {
            const entry = payload?.entry;
            console.log('STEP 1: ENTRY COUNT', Array.isArray(entry) ? entry.length : 0);
            const runStage = async (stage, operation) => {
                try {
                    return await operation();
                }
                catch (error) {
                    console.error(
                        `Webhook stage failed: ${stage}`,
                        error instanceof Error ? `${error.name}: ${error.message}` : String(error),
                    );
                    throw error;
                }
            };
            const processClaimedEvent = async (eventKey, stage, operation) => {
                const claimed = await runStage(`${stage} claim`, () => message_service_1.default.claimInboundMessage(eventKey));
                if (!claimed) {
                    console.log('Duplicate webhook event skipped');
                    return false;
                }
                try {
                    await operation();
                    await runStage(`${stage} completion`, () => message_service_1.default.completeInboundMessage(eventKey));
                    return true;
                }
                catch (error) {
                    try {
                        await message_service_1.default.failInboundMessage(eventKey, error);
                    }
                    catch (failure) {
                        console.error(`Webhook event failure checkpoint failed: ${stage}`, failure instanceof Error ? failure.name : 'Unknown error');
                    }
                    throw error;
                }
            };
            const sendVoiceFarmerResponse = async (phoneNumberId, sender, response, stage) => {
                const sent = await runStage(stage, () =>
                    message_service_1.default.sendChatBotMessage(phoneNumberId, sender, response));
                if (sent === null) throw new Error(`WhatsApp could not deliver the ${stage}.`);
            };
            const processVoiceFarmerAction = async (phoneNumberId, message, action) => {
                const session = await ChatSessionModel.findActiveByPhoneNumberId(message.from, phoneNumberId);
                const pending = session?.variables?.pending_voice_farmer_registration;
                if (!session || !pending) {
                    await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                        type: 'text',
                        text: 'This farmer confirmation has expired. Please send the voice message again.',
                    }, 'expired voice farmer confirmation');
                    return;
                }
                const updatePending = async (pendingData) => {
                    const variables = { ...(session.variables || {}) };
                    if (pendingData) variables.pending_voice_farmer_registration = pendingData;
                    else delete variables.pending_voice_farmer_registration;
                    await ChatSessionModel.update(session.id, { variables });
                };
                if (action === 'cancel') {
                    await updatePending(null);
                    await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                        type: 'text',
                        text: 'The farmer information was not saved.',
                    }, 'voice farmer cancellation response');
                    return;
                }

                const validation = whatsappVoiceFarmer_service_1.validateFarmerDetails(pending.details);
                if (!validation.valid) {
                    await updatePending(null);
                    await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                        type: 'text',
                        text: `Cannot create the farmer yet. Please send another ${pending.capture_mode === 'text' ? 'text' : 'voice'} message with ${validation.missingFields.join(', ')}.`,
                    }, 'incomplete voice farmer response');
                    return;
                }

                let registration;
                if (pending.farmer_created) {
                    registration = {
                        status: 'created',
                        role: pending.farmer_role,
                        farmerId: pending.farmer_id || null,
                        mobile: validation.data.mobile,
                    };
                } else {
                    try {
                        registration = await whatsappVoiceFarmer_service_1.createFarmerRecord({
                            sender: message.from,
                            audioMessageId: pending.audio_message_id,
                            details: pending.details,
                        });
                    } catch (error) {
                        console.error(
                            '[WhatsApp audio] Farmer registration failed',
                            error instanceof Error ? error.message : 'Unknown error',
                        );
                        await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                            messages: [
                                { type: 'text', text: 'We could not create the farmer. Please try again.' },
                                voiceFarmerConfirmation(),
                            ],
                        }, 'voice farmer registration retry prompt');
                        return;
                    }
                    if (registration.status === 'missing_fields') {
                        await updatePending(null);
                        await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                            type: 'text',
                            text: `Cannot create the farmer yet. Please send another ${pending.capture_mode === 'text' ? 'text' : 'voice'} message with ${registration.missingFields.join(', ')}.`,
                        }, 'incomplete voice farmer response');
                        return;
                    }
                    if (registration.status === 'unauthorized') {
                        await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                            type: 'text',
                            text: 'Only an active, verified VLE or FPO dashboard account can create farmers. Please contact your administrator.',
                        }, 'unverified voice farmer response');
                        return;
                    }
                    if (registration.status === 'already_registered') {
                        await updatePending(null);
                        await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                            type: 'text',
                            text: 'This farmer is already registered. No additional requirements were saved.',
                        }, 'existing voice farmer response');
                        return;
                    }
                    registration = { ...registration, mobile: validation.data.mobile };
                    await updatePending({
                        ...pending,
                        farmer_created: true,
                        farmer_id: registration.farmerId,
                        farmer_role: registration.role,
                        farmer_mobile: registration.mobile,
                    });
                }

                let savedRequirements = 0;
                try {
                    const result = await whatsappVoiceFarmer_service_1.saveFarmerRequirements({
                        sender: message.from,
                        audioMessageId: pending.audio_message_id,
                        details: pending.details,
                        role: registration.role,
                        farmerId: registration.farmerId,
                        mobile: registration.mobile,
                    });
                    if (result.status === 'unauthorized') {
                        await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                            messages: [
                                {
                                    type: 'text',
                                    text: 'The farmer was created, but the verified VLE/FPO account could not be confirmed to save its requirements.',
                                },
                                voiceFarmerConfirmation(true),
                            ],
                        }, 'unverified voice farmer requirements response');
                        return;
                    }
                    savedRequirements = result.saved;
                } catch (error) {
                    console.error(
                        '[WhatsApp audio] Farmer requirements could not be saved',
                        error instanceof Error ? error.message : 'Unknown error',
                    );
                    await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                        messages: [
                            {
                                type: 'text',
                                text: 'The farmer was created, but its captured requirements were not saved.',
                            },
                            voiceFarmerConfirmation(true),
                        ],
                    }, 'voice farmer requirements retry prompt');
                    return;
                }

                await updatePending(null);
                const farmerIdText = registration.farmerId ? ` Farmer ID: ${registration.farmerId}.` : '';
                const requirementsText = savedRequirements
                    ? ` Saved ${savedRequirements} input requirement${savedRequirements === 1 ? '' : 's'}.`
                    : '';
                await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                    type: 'text',
                    text: `Farmer ${validation.data.name} created successfully.${farmerIdText}${requirementsText}`,
                }, 'voice farmer success response');
            };
            for (const item of Array.isArray(entry) ? entry : []) {
                console.log('STEP 2: WABA ID', item.id ? 'present' : 'missing');
                for (const change of item.changes || []) {
                    console.log('STEP 3: FIELD', change.field);
                    if (change.field !== 'messages')
                        continue;
                    const value = change.value || {};
                    const phoneNumberId = value.metadata?.phone_number_id;
                    console.log('STEP 4: PHONE NUMBER ID', phoneNumberId ? 'present' : 'missing');
                    for (const status of value.statuses || []) {
                        const statusEventKey = [
                            'status',
                            phoneNumberId || 'unknown',
                            status.id,
                            status.status,
                            status.timestamp,
                        ].join(':');
                        await processClaimedEvent(statusEventKey, 'delivery status update', async () => {
                            await runStage('delivery status update', () => message_service_1.default.handleStatusUpdate({
                                wamid: status.id,
                                status: status.status,
                                timestamp: status.timestamp,
                                error: status.errors?.[0],
                            }));
                        });
                    }
                    const messages = value.messages || [];
                    console.log('STEP 5: INCOMING MESSAGES', messages.length);
                    for (const message of messages) {
                        console.log('STEP 6: MESSAGE ID', message.id ? 'present' : 'missing');
                        console.log('STEP 7: MESSAGE FROM', message.from ? 'present' : 'missing');
                        console.log('STEP 8: MESSAGE TYPE', message.type);
                        const isFirstDelivery = await processClaimedEvent(message.id, 'incoming message processing', async () => {
                            const senderQueueKey = `${phoneNumberId}:${message.from}`;
                            await runStage('sender queue processing', () => message_service_1.default.runInSenderQueue(senderQueueKey, async () => {
                                // Process only verified inbound messages. A marketplace cart is
                                // separate from farmer registration and free-text enquiries.
                                const activeSession = await runStage('chatbot session lookup', () =>
                                    ChatSessionModel.findActiveByPhoneNumberId(message.from, phoneNumberId));
                                const sessionVariables = activeSession?.variables || {};
                                const checkoutReply = await runStage('marketplace checkout', () =>
                                    whatsappCheckout.handle(message, phoneNumberId, {
                                        language: sessionVariables.service_language,
                                        verified: payload.metaSignatureVerified === true,
                                    }));
                                if (!checkoutReply && message.type === 'order' &&
                                    message.order &&
                                    Array.isArray(message.order.product_items)) {
                                    message.productItems = message.order.product_items;
                                    await runStage('incoming order processing', () => message_service_1.default.processIncomingOrderMessage({
                                        ...message,
                                        phone_number_id: phoneNumberId,
                                    }));
                                }
                                let chatbotMessage = message;
                                let persistedContent = message;
                                let farmerDataPreview;
                                let farmerDataDetails;
                                let farmerCapturePrompt;
                                let returnToServicesMenu = false;
                                const farmerCaptureMode = sessionVariables.farmer_capture_mode;
                                const aiSupportActive = sessionVariables.ai_support_active === true;
                                const aiSupportImage = aiSupportActive && message.type === 'image';
                                const transcribeIncomingAudio =
                                    message.type === 'audio' &&
                                    (process.env.WHATSAPP_AUDIO_TRANSCRIPTION_ENABLED?.trim().toLowerCase() === 'true' ||
                                        farmerCaptureMode === 'voice');
                                if (message.type === 'audio') {
                                    console.info(
                                        transcribeIncomingAudio
                                            ? '[WhatsApp audio] Received; transcription is enabled'
                                            : '[WhatsApp audio] Received; transcription is disabled, using existing handling',
                                        { mimeType: message.audio?.mime_type || 'unknown' },
                                    );
                                }
                                if (transcribeIncomingAudio) {
                                    if (!message.audio?.id) {
                                        console.error('[WhatsApp audio] Cannot download media: Meta media ID is missing');
                                        throw new Error('Incoming WhatsApp audio is missing its Meta media ID.');
                                    }
                                    console.info('[WhatsApp audio] Downloading media from Meta');
                                    const media = await runStage('WhatsApp audio download', () =>
                                        meta_service_1.default.downloadMediaBuffer(message.audio.id));
                                    const mimeType = media?.mimeType || message.audio.mime_type || 'audio/ogg';
                                    const audioBuffer = media?.buffer;
                                    console.info('[WhatsApp audio] Media downloaded', {
                                        mimeType,
                                        bytes: Buffer.isBuffer(audioBuffer) ? audioBuffer.length : null,
                                    });
                                    console.info('[WhatsApp audio] Sending media to OpenAI', {
                                        model: process.env.OPENAI_AUDIO_TRANSCRIPTION_MODEL?.trim() || 'gpt-4o-mini-transcribe',
                                    });
                                    const transcription = await runStage('OpenAI audio transcription', () =>
                                        audioTranscription_service_1.transcribeAudio({
                                            buffer: audioBuffer,
                                            mimeType,
                                        }));
                                    const transcript = transcription.text.trim();
                                    console.info('[WhatsApp audio] Transcription completed', {
                                        model: transcription.model,
                                        characters: transcript.length,
                                        empty: transcript.length === 0,
                                    });
                                    let extractedData;
                                    if (transcript) {
                                        const extraction = await runStage('OpenAI farmer detail extraction', () =>
                                            audioTranscription_service_1.extractFarmerAudioDetails(transcript));
                                        extractedData = extraction.data;
                                        if (extractedData) {
                                            farmerDataPreview =
                                                audioTranscription_service_1.formatFarmerAudioPreview(extractedData);
                                            farmerDataDetails = extractedData;
                                            console.info('[WhatsApp audio] Farmer details extracted for preview', {
                                                model: extraction.model,
                                                crops: extractedData.crops.length,
                                                requirements: extractedData.requirements.length,
                                            });
                                        } else {
                                            console.info(
                                                '[WhatsApp audio] No farmer details found; routing transcript through the current chat flow',
                                            );
                                        }
                                    }
                                    persistedContent = {
                                        ...message,
                                        transcription: {
                                            text: transcript,
                                            provider: 'openai',
                                            model: transcription.model,
                                            ...(extractedData ? { extracted_data: extractedData } : {}),
                                        },
                                    };
                                    if (transcript && !farmerDataPreview) {
                                        chatbotMessage = {
                                            ...message,
                                            type: 'text',
                                            text: { body: transcript },
                                        };
                                    }
                                }
                                const messageText =
                                    typeof chatbotMessage.text?.body === 'string' ? chatbotMessage.text.body.trim() : '';
                                const isMenuRequest = message.type === 'text' && /^menu$/i.test(messageText);
                                if (checkoutReply) {
                                    // Never send a checkout address or mobile to AI capture.
                                    persistedContent = message;
                                } else if (
                                    isMenuRequest &&
                                    (aiSupportActive || ['voice', 'text'].includes(farmerCaptureMode))
                                ) {
                                    returnToServicesMenu = true;
                                    await runStage('chatbot mode reset', () =>
                                        ChatSessionModel.update(activeSession.id, {
                                            variables: {
                                                ...sessionVariables,
                                                farmer_capture_mode: null,
                                                ai_support_active: false,
                                                ai_support_history: [],
                                            },
                                        }));
                                } else if (aiSupportActive && (messageText || aiSupportImage)) {
                                    persistedContent = message;
                                } else if (aiSupportActive) {
                                    farmerCapturePrompt = aiSupportText(sessionVariables, 'question');
                                } else if (farmerCaptureMode === 'voice' && message.type === 'text') {
                                    farmerCapturePrompt = 'Please send a voice note, or send menu to return to the options.';
                                } else if (farmerCaptureMode === 'text' && message.type !== 'text') {
                                    farmerCapturePrompt = 'Please type the farmer details in a text message, or send menu to return to the options.';
                                } else if (farmerCaptureMode === 'text' && message.type === 'text') {
                                    const extraction = await runStage('OpenAI farmer detail extraction', () =>
                                        audioTranscription_service_1.extractFarmerAudioDetails(messageText));
                                    if (extraction.data) {
                                        farmerDataPreview =
                                            audioTranscription_service_1.formatFarmerAudioPreview(extraction.data);
                                        farmerDataDetails = extraction.data;
                                    } else {
                                        farmerCapturePrompt =
                                            'I could not identify farmer details. Please include the farmer name, mobile number, and pincode, or send menu to return to the options.';
                                    }
                                }
                                const buttonId = message.interactive?.button_reply?.id;
                                const confirmation = message.type === 'interactive' && typeof buttonId === 'string' && buttonId.startsWith('lead-upload:');
                                const voiceFarmerAction =
                                    message.type === 'interactive' &&
                                    (buttonId === voiceFarmerConfirmId || buttonId === voiceFarmerCancelId);
                                await runStage('incoming message persistence', () => message_service_1.default.saveIncomingMessage({
                                    phone_number_id: phoneNumberId,
                                    profile_name: value.contacts?.[0]?.profile?.name || '',
                                    message_id: message.id,
                                    from: message.from,
                                    type: message.type,
                                    content: confirmation ? {
                                        ...message, interactive: { type: 'button_reply', button_reply: { id: 'lead-upload', title: 'Confirm upload' } },
                                    } : persistedContent,
                                    context: message?.context?.id,
                                }));
                                if (checkoutReply) {
                                    await sendVoiceFarmerResponse(phoneNumberId, message.from, checkoutReply, 'checkout reply');
                                    return;
                                }
                                if (farmerDataPreview) {
                                    const messages = [{ type: 'text', text: farmerDataPreview }];
                                    const validation = whatsappVoiceFarmer_service_1.validateFarmerDetails(farmerDataDetails);
                                    if (!validation.valid) {
                                        messages.push({
                                            type: 'text',
                                            text: `To save this farmer, send another ${message.type === 'audio' ? 'voice' : 'text'} message with ${validation.missingFields.join(', ')}.`,
                                        });
                                    } else {
                                        try {
                                            const owner = await whatsappVoiceFarmer_service_1.getVerifiedUploader(message.from);
                                            const session = await ChatSessionModel.findActiveByPhoneNumberId(message.from, phoneNumberId);
                                            if (owner && session && message.id) {
                                                await ChatSessionModel.update(session.id, {
                                                    variables: {
                                                        ...(session.variables || {}),
                                                        farmer_capture_mode: null,
                                                        ai_support_active: false,
                                                        pending_voice_farmer_registration: {
                                                            details: farmerDataDetails,
                                                            audio_message_id: message.id,
                                                            capture_mode: message.type === 'audio' ? 'voice' : 'text',
                                                            farmer_created: false,
                                                            farmer_id: null,
                                                            farmer_role: owner.role,
                                                        },
                                                    },
                                                });
                                                messages.push(voiceFarmerConfirmation());
                                            } else {
                                                messages.push({
                                                    type: 'text',
                                                    text: owner
                                                        ? 'A chatbot session is required to confirm saving this farmer. Please start a chat and send the voice message again.'
                                                        : 'Farmer creation is available only to active, verified VLE or FPO dashboard accounts.',
                                                });
                                            }
                                        } catch (error) {
                                            console.error(
                                                '[WhatsApp audio] Could not prepare farmer confirmation',
                                                error instanceof Error ? error.message : 'Unknown error',
                                            );
                                            messages.push({
                                                type: 'text',
                                                text: 'We could not verify your farmer-creation access. The information was not saved.',
                                            });
                                        }
                                    }
                                    await sendVoiceFarmerResponse(phoneNumberId, message.from, {
                                        messages,
                                    }, 'farmer audio preview delivery');
                                    return;
                                }
                                // The order handler has already sent the confirmation or rejection.
                                if (message.type === 'order') return;
                                if (confirmation) {
                                    await runStage('upload confirmation', () => whatsappImport.confirmUpload(phoneNumberId, message.from, buttonId));
                                    return;
                                }
                                if (voiceFarmerAction) {
                                    await processVoiceFarmerAction(
                                        phoneNumberId,
                                        message,
                                        buttonId === voiceFarmerConfirmId ? 'confirm' : 'cancel',
                                    );
                                    return;
                                }
                                if (returnToServicesMenu) {
                                    await sendVoiceFarmerResponse(
                                        phoneNumberId,
                                        message.from,
                                        uploadMenu.farmerServicesMenu(
                                            sessionVariables.service_language || 'en',
                                            sessionVariables.dashboard_role,
                                        ),
                                        'farmer services menu response',
                                    );
                                    return;
                                }
                                if (aiSupportActive && (messageText || aiSupportImage)) {
                                    let result;
                                    try {
                                        const history = Array.isArray(sessionVariables.ai_support_history)
                                            ? sessionVariables.ai_support_history
                                            : [];
                                        const language = sessionVariables.service_language || 'en';
                                        if (aiSupportImage) {
                                            if (!message.image?.id) {
                                                throw new Error('Incoming WhatsApp crop image is missing its Meta media ID.');
                                            }
                                            const media = await runStage('AI crop image download', () =>
                                                meta_service_1.default.downloadMediaBuffer(message.image.id));
                                            result = await runStage('OpenAI crop image analysis', () =>
                                                aiSupport_service_1.analyzeCropImage({
                                                    buffer: media?.buffer,
                                                    mimeType: media?.mimeType || message.image.mime_type,
                                                    question: message.image.caption || '',
                                                    history,
                                                    language,
                                                }));
                                        } else {
                                            result = await runStage('OpenAI AI support response', () =>
                                                aiSupport_service_1.answerQuestion({
                                                    question: messageText,
                                                    history,
                                                    language,
                                                }));
                                        }
                                    } catch (error) {
                                        console.error(
                                            '[WhatsApp AI support] Could not answer question',
                                            error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown error',
                                        );
                                        await sendVoiceFarmerResponse(
                                            phoneNumberId,
                                            message.from,
                                            {
                                                type: 'text',
                                                text: aiSupportImage
                                                    ? aiSupportText(sessionVariables, 'imageUnavailable')
                                                    : aiSupportText(sessionVariables, 'unavailable'),
                                            },
                                            'AI support unavailable notice',
                                        );
                                        return;
                                    }
                                    const history = [
                                        ...(Array.isArray(sessionVariables.ai_support_history)
                                            ? sessionVariables.ai_support_history
                                            : []),
                                        {
                                            role: 'user',
                                            content: messageText || `[Crop image] ${message.image.caption || ''}`.trim(),
                                        },
                                        { role: 'assistant', content: result.text },
                                    ].slice(-8);
                                    await runStage('AI support history update', () =>
                                        ChatSessionModel.update(activeSession.id, {
                                            variables: { ...sessionVariables, ai_support_history: history },
                                        }));
                                    await sendVoiceFarmerResponse(
                                        phoneNumberId,
                                        message.from,
                                        {
                                            type: 'text',
                                            text: `${result.text}\n\n${aiSupportText(sessionVariables, 'answerHint')}`,
                                        },
                                        'AI support answer delivery',
                                    );
                                    return;
                                }
                                if (farmerCapturePrompt) {
                                    await sendVoiceFarmerResponse(
                                        phoneNumberId,
                                        message.from,
                                        { type: 'text', text: farmerCapturePrompt },
                                        'farmer detail capture prompt',
                                    );
                                    return;
                                }
                                if (transcribeIncomingAudio && !chatbotMessage.text?.body) {
                                    console.warn('[WhatsApp audio] Transcript is empty; sending retry prompt');
                                    const variables = (await ChatSessionModel.findActiveByPhoneNumberId(message.from, phoneNumberId))?.variables;
                                    await runStage('empty audio transcription notice', () =>
                                        message_service_1.default.sendChatBotMessage(phoneNumberId, message.from, {
                                            type: 'text',
                                            text: chatbotText(
                                                variables,
                                                'audioTranscriptEmpty',
                                                'I could not hear clear speech in that audio. Please send it again or type your answer.',
                                            ),
                                        }));
                                    return;
                                }
                                const document = message.document;
                                const filename = String(document?.filename || '').toLowerCase();
                                const isSpreadsheet = message.type === 'document' &&
                                    Boolean(document?.id) &&
                                    ([
                                        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                                        'application/vnd.ms-excel',
                                        'text/csv',
                                        'application/csv',
                                    ].includes(document?.mime_type) ||
                                        /\.(xlsx|xls|csv)$/.test(filename));
                                if (isSpreadsheet) {
                                    try {
                                        const media = await runStage('spreadsheet download', () => meta_service_1.default.downloadMediaBuffer(document.id));
                                        await runStage('spreadsheet upload confirmation request', () => whatsappImport.requestUpload({
                                            file: media.buffer,
                                            phoneNumberId,
                                            uploadingFpoPhone: message.from,
                                            messageId: message.id,
                                            document,
                                        }));
                                    }
                                    catch (error) {
                                        console.error(
                                            error?.details?.code === 'FPO_IMPORT_FORMAT'
                                                ? 'FPO spreadsheet rejected by format validation'
                                                : 'FPO spreadsheet processing failed',
                                            error?.code || error?.details?.code || (error instanceof Error ? error.name : 'Unknown error'),
                                        );
                                        const variables = (await ChatSessionModel.findActiveByPhoneNumberId(message.from, phoneNumberId))?.variables;
                                        await runStage('spreadsheet error notification', () => message_service_1.default.sendChatBotMessage(phoneNumberId, message.from, {
                                            type: 'text',
                                            text: chatbotText(variables, error?.details?.code === 'FPO_IMPORT_FORMAT' ? 'importFormat' : 'importProcessFailed', error?.details?.code === 'FPO_IMPORT_FORMAT' ? error.message : 'We could not process this Excel file. Please use the upload template sent to you and try again.'),
                                        }));
                                        return;
                                    }
                                    return;
                                }
                                if (transcribeIncomingAudio) {
                                    console.info('[WhatsApp audio] Routing transcript to chatbot', {
                                        characters: chatbotMessage.text.body.length,
                                    });
                                }
                                await runStage('chatbot message processing', () => (0, chatbot_service_1.handleIncomingMessageChatBot)(phoneNumberId, chatbotMessage, value.contacts?.[0]?.profile?.name));
                            }));
                        });
                        console.log('STEP 9: FIRST DELIVERY', isFirstDelivery);
                    }
                }
            }
        };
        /**
         * GET /v1/webhook
         * Verify Meta webhook
         */
        this.verifyWebhook = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const mode = req.query['hub.mode'];
            const token = req.query['hub.verify_token'];
            const challenge = req.query['hub.challenge'];
            if (mode === 'subscribe' && token === process.env.META_WEBHOOK_VERIFY_TOKEN) {
                return res.status(200).send(challenge);
            }
            else {
                return res.status(403).send('Forbidden');
            }
        });
        /**
         * POST /v1/messages/bulk-send
         * Send multiple messages in bulk (max 1000 per request)
         */
        this.bulkSendMessages = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { messages } = req.body;
            console.log('Bulk send messages request received', {
                count: Array.isArray(messages) ? messages.length : 0,
            });
            if (!messages || !Array.isArray(messages)) {
                throw new HTTP400Error_1.default({ message: 'Messages array is required' });
            }
            const result = await message_service_1.default.bulkSendMessages(req.userId, messages);
            return (0, Controller_1.successResponse)(req, res, 'Bulk messages queued for sending', result, HttpStatusCode_1.HttpStatusCode.ACCEPTED);
        });
        this.getMessagesConversations = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { phone_number_id } = req.query;
            const userMessages = await message_service_1.default.getMessagesConversation(req.userId, phone_number_id);
            return (0, Controller_1.successResponse)(req, res, 'Message Retrived succesfully', userMessages);
        });
        this.getLeadConversations = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { phone_number_id, leadNumber, time_frame } = req.query;
            const userMessages = await message_service_1.default.getLeadConversations(leadNumber, phone_number_id, req.userId, time_frame);
            return (0, Controller_1.successResponse)(req, res, "Lead Message Retreived Succesfuly", userMessages);
        });
        this.getUserStats = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            console.log("User Id", req.userId);
            const userStats = await message_service_1.default.getUserStats(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'User Stats retrieved successfully', userStats);
        });
    }
}
exports.default = new MessageController();
