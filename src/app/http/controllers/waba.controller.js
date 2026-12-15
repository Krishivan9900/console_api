"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const waba_service_1 = __importDefault(require("../../services/waba.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const waba_service_2 = __importDefault(require("../../services/waba.service.js"));
class WabaController {
    constructor() {
        /**
         * POST /v1/waba
         * Create WABA account
         */
        this.createWaba = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { waba_id, name, currency, timezone, meta_data } = req.body;
            console.log("Creating WABA with data:", req.companyId);
            if (!waba_id) {
                throw new HTTP400Error_1.default({ message: 'WABA ID is required' });
            }
            const waba = await waba_service_1.default.createWaba({
                user_id: req.userId,
                company_id: req.companyId,
                waba_id,
                name,
                currency,
                timezone,
                meta_data,
            });
            return (0, Controller_1.successResponse)(req, res, 'WABA account created successfully', waba, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         *
         */
        this.onboardingWaba = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const { waba_id } = req.body;
                if (!waba_id) {
                    throw new HTTP400Error_1.default({
                        message: 'WABA ID is required'
                    });
                }
                const waba = await waba_service_2.default.onboardWaba({
                    user_id: req.userId,
                    company_id: req.companyId,
                    waba_id
                });
                return (0, Controller_1.successResponse)(req, res, 'WABA account created successfully', waba, HttpStatusCode_1.HttpStatusCode.CREATED);
            }
            catch (error) {
                console.error("❌ Meta API Verification Error:", error?.response?.data || error);
                // If Meta returned proper error
                if (error?.response?.data?.error) {
                    const metaError = error.response.data.error;
                    throw new HTTP400Error_1.default({
                        message: metaError.message,
                        details: {
                            type: metaError.type,
                            code: metaError.code,
                            subcode: metaError.error_subcode,
                            fbtrace_id: metaError.fbtrace_id
                        }
                    });
                }
                // Fallback generic error
                throw new HTTP400Error_1.default({
                    message: error.message || "Meta verification failed"
                });
            }
        });
        /**
         * GET /v1/waba
         * Get all WABA accounts for company
         */
        this.getWabas = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const wabas = await waba_service_1.default.getCompanyWabas(req.userId, req.companyId);
            return (0, Controller_1.successResponse)(req, res, 'WABA accounts retrieved successfully', wabas);
        });
        /**
         * POST /v1/waba/:wabaId/phone-numbers
         * Add phone number to WABA
         */
        this.addPhoneNumber = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { wabaId } = req.params;
            const { phone_number_id, display_phone_number, capabilities } = req.body;
            if (!phone_number_id || !display_phone_number) {
                throw new HTTP400Error_1.default({ message: 'Phone number ID and display phone number are required' });
            }
            const phoneNumber = await waba_service_1.default.addPhoneNumber({
                company_id: req.companyId,
                waba_id: wabaId,
                phone_number_id,
                display_phone_number,
                capabilities,
            });
            return (0, Controller_1.successResponse)(req, res, 'Phone number added successfully', phoneNumber, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/waba/phone-numbers
         * Get all phone numbers for company
         */
        this.getPhoneNumbers = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            console.log("Getting phone numbers for user:", req.userId, "company:", req.companyId);
            const phoneNumbers = await waba_service_1.default.getUserPhoneNumbers(req.userId, req.companyId);
            return (0, Controller_1.successResponse)(req, res, 'Phone numbers retrieved successfully', phoneNumbers);
        });
        /**
         * GET /v1/waba/:wabaId/phone-numbers
         * Get phone numbers for specific WABA
         */
        this.getWabaPhoneNumbers = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { wabaId } = req.params;
            const phoneNumbers = await waba_service_1.default.getWabaPhoneNumbers(wabaId);
            return (0, Controller_1.successResponse)(req, res, 'Phone numbers retrieved successfully', phoneNumbers);
        });
        /**
         * POST /v1/waba/:wabaId/sync-phone-numbers
         * Sync phone numbers from Meta
         */
        this.syncPhoneNumbers = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { wabaId } = req.params;
            const synced = await waba_service_1.default.syncPhoneNumbers(req.companyId, req.userId, wabaId);
            return (0, Controller_1.successResponse)(req, res, `${synced.length} phone numbers synced successfully`, synced);
        });
        /**
         * PUT /v1/waba/phone-numbers/:id
         * Update phone number
         */
        this.updatePhoneNumber = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const phoneNumber = await waba_service_1.default.updatePhoneNumber(id, req.body);
            return (0, Controller_1.successResponse)(req, res, 'Phone number updated successfully', phoneNumber);
        });
        /**
         * DELETE /v1/waba/phone-numbers/:id
         * Delete phone number
         */
        this.deletePhoneNumber = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await waba_service_1.default.deletePhoneNumber(id);
            return (0, Controller_1.successResponse)(req, res, 'Phone number deleted successfully');
        });
    }
}
exports.default = new WabaController();
