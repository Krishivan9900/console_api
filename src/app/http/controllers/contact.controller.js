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
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const contact_service_1 = __importDefault(require("../../services/contact.service.js"));
const HTTP400Error_1 = __importDefault(require("../../../../library/surefy/src/exceptions/HTTP400Error.js"));
const fs = __importStar(require("fs"));
class ContactController {
    constructor() {
        /**
         * POST /v1/contacts
         * Create new contact
         */
        this.createContact = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { phone_number, name, email, attributes, notes, tag_ids } = req.body;
            if (!phone_number) {
                throw new HTTP400Error_1.default({ message: 'Phone number is required' });
            }
            const contact = await contact_service_1.default.createContact(req.userId, req.companyId, {
                phone_number,
                name,
                email,
                attributes,
                notes,
                tag_ids,
            });
            // await userPlansModel.incrementUsage(req.userId!, 'Contact');
            return (0, Controller_1.successResponse)(req, res, 'Contact created successfully', contact, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/contacts
         * Get all contacts with filters
         */
        this.getContacts = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            console.log("Request");
            const filters = {
                is_valid: req.query.is_valid,
                search: req.query.search,
                tag_ids: req.query.tag_ids ? String(req.query.tag_ids).split(',') : undefined,
                list_ids: req.query.list_ids ? String(req.query.list_ids).split(',') : undefined,
                page: req.query.page,
                limit: req.query.limit,
            };
            console.log('filters', filters);
            const contacts = await contact_service_1.default.getContacts(req.userId, filters);
            return (0, Controller_1.successResponse)(req, res, 'Contacts retrieved successfully', contacts);
        });
        /**
         * GET /v1/contacts/:id
         * Get contact by ID
         */
        this.getContactById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const contact = await contact_service_1.default.getContactById(id);
            return (0, Controller_1.successResponse)(req, res, 'Contact retrieved successfully', contact);
        });
        /**
         * PUT /v1/contacts/:id
         * Update contact
         */
        this.updateContact = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { name, email, attributes, notes, tag_ids, assigned_to } = req.body;
            const contact = await contact_service_1.default.updateContact(id, req.userId, {
                name,
                email,
                attributes,
                notes,
                tag_ids,
                assigned_to
            });
            return (0, Controller_1.successResponse)(req, res, 'Contact updated successfully', contact);
        });
        /**
         * DELETE /v1/contacts/:id
         * Delete contact
         */
        this.deleteContact = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await contact_service_1.default.deleteContact(id);
            return (0, Controller_1.successResponse)(req, res, 'Contact deleted successfully');
        });
        /**
         * POST /v1/contacts/import/preview
         * Preview XLSX file before import
         */
        this.previewImport = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const file = req.file;
            if (!file) {
                throw new HTTP400Error_1.default({ message: 'XLSX file is required' });
            }
            try {
                const preview = await contact_service_1.default.getXLSXPreview(file.path);
                console.log(`Generated preview: ${JSON.stringify(preview)}`);
                return (0, Controller_1.successResponse)(req, res, 'File preview generated successfully', preview);
            }
            finally {
                if (fs.existsSync(file.path))
                    fs.unlinkSync(file.path);
            }
        });
        /**
           * POST /v1/contacts/import
           * Queue contact import from XLSX (async processing)
           */
        this.importContacts = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const file = req.file;
            const { list_name, phone_column, name_column, email_column, tag_ids, country_code } = req.body;
            console.log("Request file", req.body);
            if (!file) {
                throw new HTTP400Error_1.default({ message: 'XLSX file is required' });
            }
            if (!list_name) {
                throw new HTTP400Error_1.default({ message: 'List name is required' });
            }
            let importJob;
            try {
                importJob = await contact_service_1.default.queueContactImport(req.userId, req.companyId, file.path, list_name, {
                    phoneColumn: phone_column,
                    nameColumn: name_column,
                    emailColumn: email_column,
                    countryCodeColumn: country_code,
                    tagIds: tag_ids ? tag_ids.split(',') : undefined,
                }, file.originalname);
            }
            finally {
                if (fs.existsSync(file.path))
                    fs.unlinkSync(file.path);
            }
            return (0, Controller_1.successResponse)(req, res, 'Contact import job queued successfully. Use the job_id to check progress.', {
                job_id: importJob.id,
                status: importJob.status,
                total_rows: importJob.total_rows,
                progress_percentage: importJob.progress_percentage,
            }, HttpStatusCode_1.HttpStatusCode.ACCEPTED);
        });
        /**
         * GET /v1/contacts/import/:jobId/status
         * Get import job status and progress
         */
        this.getImportStatus = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { jobId } = req.params;
            const status = await contact_service_1.default.getImportJobStatus(jobId);
            return (0, Controller_1.successResponse)(req, res, 'Import job status retrieved successfully', status);
        });
        /**
         * GET /v1/contacts/import/jobs
         * Get all import jobs for company
         */
        this.getImportJobs = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const filters = {
                status: req.query.status,
                job_type: req.query.job_type,
            };
            const jobs = await contact_service_1.default.getImportJobs(req.companyId, filters);
            return (0, Controller_1.successResponse)(req, res, 'Import jobs retrieved successfully', jobs);
        });
        /**
         * POST /v1/contacts/:id/tags
         * Add tags to contact
         */
        this.addTags = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { tag_ids } = req.body;
            if (!tag_ids || !Array.isArray(tag_ids)) {
                throw new HTTP400Error_1.default({ message: 'tag_ids array is required' });
            }
            await contact_service_1.default.addTagsToContact(req.userId, id, tag_ids);
            return (0, Controller_1.successResponse)(req, res, 'Tags added successfully');
        });
        /**
         * DELETE /v1/contacts/:id/tags
         * Remove tags from contact
         */
        this.removeTags = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { tag_ids } = req.body;
            if (!tag_ids || !Array.isArray(tag_ids)) {
                throw new HTTP400Error_1.default({ message: 'tag_ids array is required' });
            }
            await contact_service_1.default.removeTagsFromContact(id, tag_ids);
            return (0, Controller_1.successResponse)(req, res, 'Tags removed successfully');
        });
        /**
         * POST /v1/contacts/tags
         * Create new tag
         */
        this.createTag = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { name, color, description } = req.body;
            if (!name) {
                throw new HTTP400Error_1.default({ message: 'Tag name is required' });
            }
            const tag = await contact_service_1.default.createTag(req.userId, req.companyId, { name, color, description });
            return (0, Controller_1.successResponse)(req, res, 'Tag created successfully', tag, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * GET /v1/contacts/tags
         * Get all tags
         */
        this.getTags = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const tags = await contact_service_1.default.getTags(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'Tags retrieved successfully', tags);
        });
        /**
         * PUT /v1/contacts/tags/:id
         * Update tag
         */
        this.updateTag = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const { name, color, description } = req.body;
            const tag = await contact_service_1.default.updateTag(id, { name, color, description });
            return (0, Controller_1.successResponse)(req, res, 'Tag updated successfully', tag);
        });
        /**
         * DELETE /v1/contacts/tags/:id
         * Delete tag
         */
        this.deleteTag = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await contact_service_1.default.deleteTag(id);
            return (0, Controller_1.successResponse)(req, res, 'Tag deleted successfully');
        });
        /**
         * GET /v1/contacts/lists
         * Get all contact lists
         */
        this.getLists = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const lists = await contact_service_1.default.getLists(req.userId);
            return (0, Controller_1.successResponse)(req, res, 'Lists retrieved successfully', lists);
        });
        /**
         * GET /v1/contacts/lists/:id
         * Get list by ID
         */
        this.getListById = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const list = await contact_service_1.default.getListById(id);
            return (0, Controller_1.successResponse)(req, res, 'List retrieved successfully', list);
        });
        /**
         * GET /v1/contacts/lists/:id/contacts
         * Get contacts in a list
         */
        this.getListContacts = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            const filters = {
                is_valid: req.query.is_valid,
                page: req.query.page,
                limit: req.query.limit,
            };
            const result = await contact_service_1.default.getListContacts(id, filters);
            return (0, Controller_1.successResponse)(req, res, 'List contacts retrieved successfully', result);
        });
        /**
         * DELETE /v1/contacts/lists/:id
         * Delete list
         */
        this.deleteList = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { id } = req.params;
            await contact_service_1.default.deleteList(id);
            return (0, Controller_1.successResponse)(req, res, 'List deleted successfully');
        });
        /**
         * GET /v1/contacts/import/sample
         * Download sample import template
         */
        this.downloadSampleTemplate = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const buffer = await contact_service_1.default.generateSampleTemplate();
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', 'attachment; filename=contacts_import_sample.xlsx');
            res.send(buffer);
        });
        /**
         * User Assigned Contact
         */
        this.assignedContactToUser = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { assigned_to, show_details, can_chat } = req.query;
            const { contactId } = req.params;
            const userAssignedContact = await contact_service_1.default.userAssignedContact(contactId, {
                assigned_to,
                show_details,
                can_chat
            });
            (0, Controller_1.successResponse)(req, res, `Contact assigned to ${assigned_to} successfully`, userAssignedContact, HttpStatusCode_1.HttpStatusCode.OK);
        });
        /**
         * Assigned Contact to user
         */
        this.getContactAssignedUser = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { contactId } = req.params;
            const getUserAssignedContact = await contact_service_1.default.getContactAssigingInfo(contactId);
            (0, Controller_1.successResponse)(req, res, `Info ${contactId} retrive successfully`, getUserAssignedContact, HttpStatusCode_1.HttpStatusCode.OK);
        });
        /**
         * Remove assigned Contact
         */
        this.removeAssignedContact = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { assigned_to } = req.query;
            const { contactId } = req.params;
            const removeAssignedContact = await contact_service_1.default.removeAssignedContact(contactId, assigned_to);
            (0, Controller_1.successResponse)(req, res, `Assigned ${contactId} delete successfully`, HttpStatusCode_1.HttpStatusCode.ACCEPTED);
        });
    }
}
exports.default = new ContactController();
