"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const message_service_1 = __importDefault(require("./message.service"));
const campaign_service_1 = __importDefault(require("./campaign.service"));
const contact_model_1 = __importDefault(require("../models/contact.model"));
class WebhookHandlerService {
    /**
     * Handle Meta webhook events
     */
    async handleMetaWebhook(payload) {
        const entry = payload.entry?.[0];
        if (!entry)
            return;
        const changes = entry.changes?.[0];
        if (!changes)
            return;
        const value = changes.value;
        if (!value)
            return;
        // Handle message statuses
        if (value.statuses) {
            for (const status of value.statuses) {
                await this.handleMessageStatus(status);
            }
        }
        // Handle incoming messages
        if (value.messages) {
            for (const message of value.messages) {
                await this.handleIncomingMessage(message, value.metadata);
            }
        }
        // Handle errors
        if (value.errors) {
            for (const error of value.errors) {
                await this.handleError(error);
            }
        }
    }
    /**
     * Handle message status updates
     */
    async handleMessageStatus(status) {
        const { id: wamid, status: messageStatus, timestamp, errors } = status;
        // Update message in database
        await message_service_1.default.handleStatusUpdate({
            wamid,
            status: messageStatus,
            timestamp,
            error: errors?.[0],
        });
        // Update campaign message if applicable
        if (messageStatus) {
            await campaign_service_1.default.handleMessageStatusUpdate(wamid, messageStatus, new Date(timestamp * 1000));
        }
        // Handle failed messages - check for invalid numbers
        if (messageStatus === 'failed' && errors && errors.length > 0) {
            await this.handleFailedMessage(wamid, errors[0]);
        }
    }
    /**
     * Handle failed messages and detect invalid numbers
     */
    async handleFailedMessage(wamid, error) {
        // WhatsApp error codes for invalid numbers
        const invalidNumberCodes = [
            1013, // Number not on WhatsApp
            131051, // Unsupported recipient
            131026, // Too many messages to this recipient
            131047, // Re-engagement message
            131008, // Message undeliverable
        ];
        if (invalidNumberCodes.includes(error.code)) {
            // Get message to find contact
            const MessageModel = (await Promise.resolve().then(() => __importStar(require('../models/message.model')))).default;
            const message = await MessageModel.findByWamid(wamid);
            if (message) {
                // Try to find contact by phone number
                const contact = await contact_model_1.default.findByPhone(message.company_id, message.to_phone);
                if (contact) {
                    // Determine reason
                    let reason = 'other';
                    if (error.code === 1013) {
                        reason = 'not_whatsapp';
                    }
                    else if (error.code === 131051) {
                        reason = 'invalid_format';
                    }
                    else if (error.code === 131026 || error.code === 131047) {
                        reason = 'blocked';
                    }
                    // Mark contact as invalid
                    await campaign_service_1.default.handleInvalidNumber(contact.id, reason);
                    console.log(`Marked contact ${contact.phone_number} as invalid: ${reason}`);
                }
            }
        }
    }
    /**
     * Handle incoming messages
     */
    async handleIncomingMessage(message, metadata) {
        await message_service_1.default.saveIncomingMessage({
            phone_number_id: metadata.phone_number_id,
            message_id: message.id,
            from: message.from,
            type: message.type,
            content: this.extractMessageContent(message),
            context: message.context,
        });
    }
    /**
     * Handle errors from webhook
     */
    async handleError(error) {
        console.error('Meta webhook error:', error);
        // Log error for monitoring
    }
    /**
     * Extract message content based on type
     */
    extractMessageContent(message) {
        const type = message.type;
        switch (type) {
            case 'text':
                return { body: message.text?.body };
            case 'image':
                return { id: message.image?.id, caption: message.image?.caption };
            case 'video':
                return { id: message.video?.id, caption: message.video?.caption };
            case 'document':
                return { id: message.document?.id, filename: message.document?.filename };
            case 'audio':
                return { id: message.audio?.id };
            case 'location':
                return message.location;
            case 'contacts':
                return message.contacts;
            default:
                return message;
        }
    }
}
exports.default = new WebhookHandlerService();
