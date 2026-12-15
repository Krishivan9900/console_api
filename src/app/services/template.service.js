"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const template_model_1 = __importDefault(require("../models/template.model.js"));
const waba_model_1 = __importDefault(require("../models/waba.model.js"));
const meta_service_1 = __importDefault(require("./meta.service.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
class TemplateService {
    /**
     * Sync templates from Meta
     */
    async syncTemplates(userId, wabaId, companyId) {
        const waba = await waba_model_1.default.findById(wabaId);
        console.log("WabaId", waba, wabaId);
        if (!waba) {
            throw new HTTP404Error_1.default({ message: 'WABA account not found' });
        }
        // Fetch templates from Meta
        const metaTemplates = await meta_service_1.default.getTemplates(waba.waba_id);
        const synced = [];
        for (const template of metaTemplates.data || []) {
            const existing = await template_model_1.default.findByNameAndLanguage(userId, template.name, template.language);
            const templateData = {
                user_id: userId,
                company_id: companyId,
                waba_id: wabaId,
                template_id: template.id,
                name: template.name,
                language: template.language,
                category: template.category,
                status: template.status,
                components: template.components,
                meta_data: template,
                synced_at: new Date(),
            };
            if (existing) {
                const updated = await template_model_1.default.update(existing.id, templateData);
                synced.push(updated);
            }
            else {
                const created = await template_model_1.default.create(templateData);
                synced.push(created);
            }
        }
        return synced;
    }
    /**
     * Create new template
     */
    async createTemplate(data) {
        // Get WABA to get waba_id for Meta API
        const waba = await waba_model_1.default.findById(data.waba_id);
        if (!waba) {
            throw new HTTP404Error_1.default({ message: 'WABA account not found' });
        }
        // Create template in Meta
        const metaTemplate = await meta_service_1.default.createTemplate(waba.waba_id, {
            name: data.name,
            language: data.language,
            category: data.category,
            components: data.components,
        });
        // Save to database
        return template_model_1.default.create({
            company_id: data.company_id,
            waba_id: data.waba_id,
            template_id: metaTemplate.id,
            name: data.name,
            language: data.language,
            category: data.category,
            status: metaTemplate.status || 'PENDING',
            components: data.components,
            meta_data: metaTemplate,
        });
    }
    /**
     * Get templates for company
     */
    async getTemplates(userId, companyId, filters = {}) {
        return template_model_1.default.findByCompanyId(userId, companyId, filters);
    }
    /**
     * Get template by ID
     */
    async getTemplateById(id) {
        const template = await template_model_1.default.findById(id);
        if (!template) {
            throw new HTTP404Error_1.default({ message: 'Template not found' });
        }
        return template;
    }
    /**
     * Delete template
     */
    async deleteTemplate(id) {
        const template = await this.getTemplateById(id);
        // Get WABA
        const waba = await waba_model_1.default.findById(template.waba_id);
        // Delete from Meta
        try {
            await meta_service_1.default.deleteTemplate(waba.waba_id, template.name);
        }
        catch (error) {
            console.error('Failed to delete template from Meta:', error);
        }
        // Soft delete from database
        return template_model_1.default.update(id, { deleted_at: new Date() });
    }
}
exports.default = new TemplateService();
