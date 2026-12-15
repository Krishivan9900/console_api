"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const waba_model_1 = __importDefault(require("../models/waba.model.js"));
const phoneNumber_model_1 = __importDefault(require("../models/phoneNumber.model.js"));
const meta_service_1 = __importDefault(require("./meta.service.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const axios_1 = __importDefault(require("axios"));
class WabaService {
    /**
     * Onboard WABA accounts
     */
    async onboardWaba(data) {
        try {
            const clientWabaAccount = await this.upsertWaba(data);
            const clientData = {
                user_id: data.user_id,
                company_id: data.company_id,
                waba_id: data.waba_id,
                company_WABAID: clientWabaAccount.id
            };
            const clientPhoneNumbers = await this.syncCompanyPhoneNumbers(clientData);
            const registeredWebhook = await meta_service_1.default.subscribeToWebhooks(clientData.waba_id);
            return {
                clientAccountStatusMessage: "Client WABA account setup successfully",
                data: {
                    clientWabaAccount,
                    phoneNumbers: clientPhoneNumbers,
                    webhook: registeredWebhook
                }
            };
        }
        catch (error) {
            console.error("❌ WABA Onboarding Error:", error?.response?.data || error);
            throw error;
        }
    }
    async upsertWaba(data) {
        const existing = await waba_model_1.default.findByWabaId(data.waba_id);
        // Fetch latest data from Meta
        const wabaDetails = await meta_service_1.default.getWabaDetails(data.waba_id);
        if (existing) {
            return waba_model_1.default.update(existing.id, {
                name: wabaDetails.name,
                currency: wabaDetails.currency,
                timezone: wabaDetails.timezone,
                meta_data: {
                    ...existing.meta_data,
                    ...wabaDetails,
                },
                updated_at: new Date(),
            });
        }
        return waba_model_1.default.create({
            ...data,
            name: data.name || wabaDetails.name,
            currency: data.currency || wabaDetails.currency,
            timezone: data.timezone || wabaDetails.timezone,
            meta_data: wabaDetails,
        });
    }
    async syncCompanyPhoneNumbers(clientData) {
        const response = await meta_service_1.default.getPhoneNumbers(clientData.waba_id);
        const results = [];
        for (const phone of response.data || []) {
            // const verifiedPhoneNumber = await MetaService.verifiedPhoneNumbers(phone.id)
            const existing = await phoneNumber_model_1.default.findByPhoneNumberId(phone.id);
            if (existing) {
                // Update status changes (very important)
                await phoneNumber_model_1.default.update(existing.id, {
                    quality_rating: phone.quality_rating,
                    meta_data: phone,
                    updated_at: new Date(),
                });
                results.push({ phone_id: phone.id, status: "updated" });
            }
            else {
                await phoneNumber_model_1.default.create({
                    user_id: clientData.user_id,
                    company_id: clientData.company_id,
                    waba_id: clientData.company_WABAID,
                    phone_number_id: phone.id,
                    display_phone_number: phone.display_phone_number,
                    verified_name: phone.verified_name,
                    quality_rating: phone.quality_rating,
                    meta_data: phone,
                });
                results.push({ phone_id: phone.id, status: "created" });
            }
        }
        return results;
    }
    async registerPhoneNumber(clientData) {
        try {
            // 1️⃣ Fetch phone numbers from Meta
            const response = await meta_service_1.default.getPhoneNumbers(clientData.waba_id);
            if (!response?.data || !Array.isArray(response.data)) {
                throw new HTTP400Error_1.default({
                    message: 'Invalid phone number response from Meta',
                });
            }
            const registeredPhoneNumbers = [];
            // 2️⃣ Loop phone numbers ONE BY ONE
            for (const phone of response.data) {
                const phonePayload = {
                    company_id: clientData.company_id,
                    waba_id: clientData.company_WABAID, // internal WABA ID
                    phone_number_id: phone.id,
                    display_phone_number: phone.display_phone_number,
                    verified_name: phone.verified_name || '',
                    quality_rating: phone.quality_rating,
                    status: phone.code_verification_status,
                    meta_data: phone
                };
                try {
                    // 3️⃣ Reuse existing method (best practice)
                    const savedPhone = await this.addPhoneNumber(phonePayload);
                    registeredPhoneNumbers.push(savedPhone);
                }
                catch (err) {
                    // Ignore duplicates safely
                    if (!err.message?.includes('already registered')) {
                        throw err;
                    }
                }
            }
            return registeredPhoneNumbers;
        }
        catch (error) {
            throw new HTTP400Error_1.default({
                message: 'Failed to register phone numbers',
                details: error.message,
            });
        }
    }
    /**
     * Create WABA account
     */
    async createWaba(data) {
        // Check if WABA ID already exists in our database
        const existing = await waba_model_1.default.findByWabaId(data.waba_id);
        if (existing) {
            throw new HTTP400Error_1.default({ message: 'WABA account already exists' });
        }
        // Validate WABA ID with Meta API before saving
        try {
            const wabaDetails = await meta_service_1.default.getWabaDetails(data.waba_id);
            // Create WABA with details from Meta
            return waba_model_1.default.create({
                ...data,
                name: data.name || wabaDetails.name,
                currency: data.currency || wabaDetails.currency,
                timezone: data.timezone || wabaDetails.timezone,
                meta_data: {
                    ...data.meta_data,
                    ...wabaDetails,
                },
            });
        }
        catch (error) {
            throw new HTTP400Error_1.default({
                message: 'Failed to validate WABA with Meta API. Please check the WABA ID and ensure your access token has the correct permissions.',
                details: error.message,
            });
        }
    }
    async _subscribeToWebhooks(waba_id) {
        console.log("Subscribing to webhooks for WABA ID:", waba_id);
        const token = process.env.META_ACCESS_TOKEN;
        const headers = {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        };
        const fields = "messages,message_deliveries,message_reads";
        const url = `https://graph.facebook.com/${process.env.API_VERSION}/${waba_id}/subscribed_apps?subscribed_fields=${fields}`;
        console.log("Webhook Subscription URL:", url, token);
        try {
            const response = await axios_1.default.post(url, null, { headers });
            if (!response) {
                throw new Error("Failed to subscribe to webhooks");
            }
            console.log("Successfully subscribed to webhooks:", response.data);
            return response.data;
        }
        catch (error) {
            console.error("Error subscribing to webhooks:", error.message);
            throw error;
        }
    }
    /**
     * Get WABA accounts for company
     */
    async getCompanyWabas(userId, companyId) {
        return waba_model_1.default.findByUserId(userId, companyId);
    }
    /**
     * Get WABA by ID
     */
    async getWabaById(id) {
        const waba = await waba_model_1.default.findById(id);
        if (!waba) {
            throw new HTTP404Error_1.default({ message: 'WABA account not found' });
        }
        return waba;
    }
    /**
     * Add phone number to WABA
     */
    async addPhoneNumber(data) {
        // Verify phone number exists in Meta
        try {
            const phoneDetails = await meta_service_1.default.getPhoneNumberDetails(data.phone_number_id);
            // Check if phone number already exists
            const existing = await phoneNumber_model_1.default.findByPhoneNumberId(data.phone_number_id);
            if (existing) {
                throw new HTTP400Error_1.default({ message: 'Phone number already registered' });
            }
            return phoneNumber_model_1.default.create({
                ...data,
                verified_name: phoneDetails.verified_name,
                quality_rating: phoneDetails.quality_rating,
                meta_data: phoneDetails,
            });
        }
        catch (error) {
            throw new HTTP400Error_1.default({
                message: 'Failed to verify phone number with Meta',
                details: error.message,
            });
        }
    }
    /**
     * Get phone numbers for company
     */
    async getUserPhoneNumbers(userId, companyId) {
        return phoneNumber_model_1.default.findByUserId(userId, companyId);
    }
    /**
     * Get phone numbers for WABA
     */
    async getWabaPhoneNumbers(wabaId) {
        return phoneNumber_model_1.default.findByWabaId(wabaId);
    }
    /**
     * Sync phone numbers from Meta
     */
    async syncPhoneNumbers(companyId, userId, wabaId) {
        const waba = await this.getWabaById(wabaId);
        const phoneNumbers = await meta_service_1.default.getPhoneNumbers(waba.waba_id);
        const synced = [];
        for (const phone of phoneNumbers.data || []) {
            const existing = await phoneNumber_model_1.default.findByPhoneNumberId(phone.id);
            if (!existing) {
                const created = await phoneNumber_model_1.default.create({
                    company_id: companyId,
                    user_id: userId,
                    waba_id: wabaId,
                    phone_number_id: phone.id,
                    display_phone_number: phone.display_phone_number,
                    verified_name: phone.verified_name,
                    quality_rating: phone.quality_rating,
                    meta_data: phone,
                });
                synced.push(created);
            }
        }
        return synced;
    }
    /**
     * Update phone number
     */
    async updatePhoneNumber(id, data) {
        const phoneNumber = await phoneNumber_model_1.default.findById(id);
        if (!phoneNumber) {
            throw new HTTP404Error_1.default({ message: 'Phone number not found' });
        }
        return phoneNumber_model_1.default.update(id, { ...data, updated_at: new Date() });
    }
    /**
     * Delete phone number
     */
    async deletePhoneNumber(id) {
        const phoneNumber = await phoneNumber_model_1.default.findById(id);
        if (!phoneNumber) {
            throw new HTTP404Error_1.default({ message: 'Phone number not found' });
        }
        return phoneNumber_model_1.default.update(id, { deleted_at: new Date() });
    }
}
exports.default = new WabaService();
