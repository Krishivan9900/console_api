"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const template_service_1 = __importDefault(require("../../services/template.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
class TemplateController {
    constructor() {
        /**
         * POST /v1/templates/sync
         * Sync templates from Meta
         */
        this.syncTemplates = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { waba_id } = req.body;
            if (!waba_id) {
                throw new HTTP400Error_1.default({ message: 'WABA ID is required' });
            }
            const templates = await template_service_1.default.syncTemplates(req.userId, waba_id, req.companyId);
            return (0, Controller_1.successResponse)(req, res, `${templates.length} templates synced successfully`, templates);
        });
        /**
         * POST /v1/templates
         * Create new template
         */
        this.createTemplate = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { waba_id, name, language, category, components } = req.body;
            if (!waba_id || !name || !language || !category || !components) {
                throw new HTTP400Error_1.default({
                    message: 'WABA ID, name, language, category, and components are required',
                });
            }
            const template = await template_service_1.default.createTemplate({
                company_id: req.companyId,
                waba_id,
                name,
                language,
                category,
                components,
            });
            return (0, Controller_1.successResponse)(req, res, 'Template created successfully', template, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/templates
         * Get all templates for company
         */
        this.getTemplates = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { status, category } = req.query;
            const templates = await template_service_1.default.getTemplates(req.userId, req.companyId, {
                status,
                category,
            });
            return (0, Controller_1.successResponse)(req, res, 'Templates retrieved successfully', templates);
        });
        /**
         * GET /v1/templates/:id
         * Get template by ID
         */
        this.getTemplateById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const template = await template_service_1.default.getTemplateById(id);
            return (0, Controller_1.successResponse)(req, res, 'Template retrieved successfully', template);
        });
        /**
         * DELETE /v1/templates/:id
         * Delete template
         */
        this.deleteTemplate = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await template_service_1.default.deleteTemplate(id);
            return (0, Controller_1.successResponse)(req, res, 'Template deleted successfully');
        });
    }
}
exports.default = new TemplateController();
