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
const contact_model_1 = __importDefault(require("../models/contact.model"));
const contactTag_model_1 = __importDefault(require("../models/contactTag.model"));
const contactTagRelation_model_1 = __importDefault(require("../models/contactTagRelation.model"));
const contactList_model_1 = __importDefault(require("../models/contactList.model"));
const contactListRelation_model_1 = __importDefault(require("../models/contactListRelation.model"));
const importJob_model_1 = __importDefault(require("../models/importJob.model"));
const xlsxParser_service_1 = __importDefault(require("./xlsxParser.service"));
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const HTTP404Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP404Error.js"));
const contactImport_queue_1 = require("../../queues/contactImport.queue");
const path = __importStar(require("path"));
const contactImportFileStorage_service_1 = require("./contactImportFileStorage.service");
const contactAssignment_model_1 = __importDefault(require("../models/contactAssignment.model"));
const contact_model_2 = __importDefault(require("../models/contact.model"));
class ContactService {
    /**
     * Create a new contact
     */
    async createContact(userId, companyId, data) {
        let phone = data.phone_number?.toString().trim();
        // Add + if not present
        if (phone && !phone.startsWith('+')) {
            phone = '+' + phone;
        }
        // Check if contact already exists
        const existing = await contact_model_1.default.findByPhone(userId, phone);
        if (existing) {
            throw new HTTP400Error_1.default({ message: 'Contact with this phone number already exists' });
        }
        const contact = await contact_model_1.default.create({
            user_id: userId,
            company_id: companyId,
            phone_number: phone,
            name: data.name,
            email: data.email,
            attributes: data.attributes || {},
            notes: data.notes,
        });
        return contact;
    }
    /**
     * Get all contacts for a company
     */
    async getContacts(userId, filters = {}) {
        console.log('User Id', userId);
        let contactIds;
        // Filter by tags
        if (filters.tag_ids?.length > 0) {
            contactIds =
                await contactTagRelation_model_1.default.getContactIdsByTags(filters.tag_ids);
        }
        // Filter by lists
        if (filters.list_ids?.length > 0) {
            const listContactIds = await contactListRelation_model_1.default.getContactIdsByLists(filters.list_ids);
            contactIds = contactIds
                ? contactIds.filter(id => listContactIds.includes(id))
                : listContactIds;
        }
        const page = Number(filters.page) || 1;
        const limit = Number(filters.limit) || 20;
        const { contacts, total } = await contact_model_1.default.findWithFilters(userId, filters, {
            ids: contactIds,
            page,
            limit,
            paginate: true,
        });
        console.log('Contacts', contacts);
        // Load tags
        if (contacts.length > 0) {
            const contactIds = contacts.map((c) => c.id);
            const tagsData = await contactTagRelation_model_1.default.getContactsWithTags(contactIds);
            const tagsMap = new Map();
            tagsData.forEach((item) => {
                tagsMap.set(item.contact_id, item.tags);
            });
            contacts.forEach((contact) => {
                contact.tags = tagsMap.get(contact.id) || [];
            });
        }
        return {
            contacts,
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit),
            },
        };
    }
    /**
     * Get contact by ID
     */
    async getContactById(contactId) {
        const contact = await contact_model_1.default.findById(contactId);
        if (!contact) {
            throw new HTTP404Error_1.default({ message: 'Contact not found' });
        }
        // Get tags
        const tagRelations = await contactTagRelation_model_1.default.findByContact(contactId);
        const tagIds = tagRelations.map((r) => r.tag_id);
        if (tagIds.length > 0) {
            contact.tags = await contactTag_model_1.default.findByIds(tagIds);
        }
        else {
            contact.tags = [];
        }
        return contact;
    }
    /**
     * Update contact
     */
    async updateContact(userId, contactId, data) {
        const contact = await contact_model_1.default.findById(contactId);
        if (!contact) {
            throw new HTTP404Error_1.default({ message: 'Contact not found' });
        }
        const updated = await contact_model_1.default.update(contactId, {
            name: data.name,
            email: data.email,
            attributes: data.attributes ? { ...contact.attributes, ...data.attributes } : contact.attributes,
            notes: data.notes,
            assigned_to: data.assigned_to
        });
        // Update tags if provided
        if (data.tag_ids !== undefined) {
            await this.syncContactTags(userId, contactId, data.tag_ids);
        }
        return updated;
    }
    /**
     * Delete contact (soft delete)
     */
    async deleteContact(contactId) {
        const contact = await contact_model_1.default.findById(contactId);
        if (!contact) {
            throw new HTTP404Error_1.default({ message: 'Contact not found' });
        }
        await contact_model_1.default.delete(contactId);
    }
    /**
     * Queue contact import job (async processing)
     */
    async queueContactImport(userId, companyId, filePath, listName, options = {}, originalFileName = path.basename(filePath)) {
        // Quick validation of file before queuing
        const validation = await xlsxParser_service_1.default.validateFile(filePath);
        if (!validation.valid) {
            console.log("Invalid File", validation);
            throw new HTTP400Error_1.default({ message: `Invalid XLSX file: ${validation.errors.join(', ')}` });
        }
        // Get basic file info for job tracking
        const preview = await xlsxParser_service_1.default.getFilePreview(filePath);
        console.log(`File preview for import job: ${JSON.stringify(preview)}`);
        const storedFile = await (0, contactImportFileStorage_service_1.persistContactImportFile)(filePath, userId, originalFileName);
        // Create import job record in database
        const importJob = await importJob_model_1.default.create({
            user_id: userId,
            company_id: companyId,
            job_type: 'contact_import',
            status: 'queued',
            file_name: originalFileName,
            file_path: storedFile.filePath,
            file_headers: preview.headers,
            total_rows: preview.total_rows,
            import_options: {
                list_name: listName,
                phone_column: options.phoneColumn,
                name_column: options.nameColumn,
                email_column: options.emailColumn,
                country_code: options.countryCodeColumn,
                tag_ids: options.tagIds,
            },
        });
        console.log(`Queued contact import job ${JSON.stringify(importJob)} for company ${userId}`);
        // Add job to BullMQ queue
        await (0, contactImport_queue_1.getContactImportQueue)().add(`contact-import-${importJob.id}`, {
            jobId: importJob.id,
            companyId,
            userId,
            filePath: storedFile.filePath,
            fileKey: storedFile.fileKey,
            originalFileName,
            listName,
            options,
        }, {
            jobId: importJob.id, // Use database job ID as BullMQ job ID for tracking
        });
        return importJob;
    }
    /**
     * Get import job status
     */
    async getImportJobStatus(jobId) {
        const job = await importJob_model_1.default.findById(jobId);
        if (!job) {
            throw new HTTP404Error_1.default({ message: 'Import job not found' });
        }
        // Get BullMQ job details if available
        const bullJob = await (0, contactImport_queue_1.getContactImportQueue)().getJob(jobId);
        return {
            id: job.id,
            status: job.status,
            progress_percentage: job.progress_percentage,
            total_rows: job.total_rows,
            processed_rows: job.processed_rows,
            successful_rows: job.successful_rows,
            failed_rows: job.failed_rows,
            skipped_rows: job.skipped_rows,
            list_id: job.list_id,
            errors: job.errors,
            result: job.result,
            created_at: job.created_at,
            started_at: job.started_at,
            completed_at: job.completed_at,
            failed_at: job.failed_at,
            error_message: job.error_message,
            bull_job_state: bullJob ? await bullJob.getState() : null,
        };
    }
    /**
     * Get all import jobs for a company
     */
    async getImportJobs(companyId, filters = {}) {
        return importJob_model_1.default.findByCompany(companyId, filters);
    }
    /**
     * Legacy synchronous import (kept for backward compatibility or small imports)
     * @deprecated Use queueContactImport for large imports
     */
    async importContactsFromXLSX(companyId, userId, filePath, listName, options = {}) {
        // Validate file
        const validation = await xlsxParser_service_1.default.validateFile(filePath);
        if (!validation.valid) {
            throw new HTTP400Error_1.default({ message: `Invalid XLSX file: ${validation.errors.join(', ')}` });
        }
        // Parse file
        const parseResult = await xlsxParser_service_1.default.parseContactsFromFile(filePath, options.phoneColumn, options.nameColumn, options.emailColumn);
        // Create contact list
        const list = await contactList_model_1.default.create({
            company_id: companyId,
            name: listName,
            file_name: path.basename(filePath),
            file_path: filePath,
            file_headers: parseResult.headers,
            total_contacts: parseResult.contacts.length,
            valid_contacts: parseResult.valid,
            invalid_contacts: parseResult.invalid,
        });
        const importedContacts = [];
        const skippedContacts = [];
        // Import contacts
        for (const contactData of parseResult.contacts) {
            try {
                // Check if contact exists
                let contact = await contact_model_1.default.findByPhone(userId, contactData.phone_number);
                if (contact) {
                    // Update existing contact attributes
                    contact = await contact_model_1.default.update(contact.id, {
                        attributes: { ...contact.attributes, ...contactData.attributes },
                        name: contactData.name || contact.name,
                        email: contactData.email || contact.email,
                    });
                }
                else {
                    // Create new contact
                    contact = await contact_model_1.default.create({
                        company_id: companyId,
                        name: contactData.attributes.name || contactData.name || '',
                        ...contactData,
                    });
                }
                // Add to list
                await contactListRelation_model_1.default.addContactToList(contact.id, list.id);
                // Add tags if specified
                if (options.tagIds && options.tagIds.length > 0) {
                    await contactTagRelation_model_1.default.bulkAddTags(userId, contact.id, options.tagIds);
                    // Update tag counts
                    for (const tagId of options.tagIds) {
                        await contactTag_model_1.default.incrementContactCount(tagId);
                    }
                }
                importedContacts.push(contact);
            }
            catch (error) {
                skippedContacts.push({
                    phone_number: contactData.phone_number,
                    error: error.message,
                });
            }
        }
        return {
            list,
            imported: importedContacts.length,
            skipped: skippedContacts.length,
            errors: parseResult.errors,
            skipped_contacts: skippedContacts,
        };
    }
    /**
     * Get file preview before import
     */
    async getXLSXPreview(filePath) {
        return xlsxParser_service_1.default.getFilePreview(filePath);
    }
    /**
     * Add tags to contact
     */
    async addTagsToContact(userId, contactId, tagIds) {
        await contactTagRelation_model_1.default.bulkAddTags(userId, contactId, tagIds);
        // Update tag counts
        for (const tagId of tagIds) {
            await contactTag_model_1.default.incrementContactCount(tagId);
        }
    }
    /**
     * Remove tags from contact
     */
    async removeTagsFromContact(contactId, tagIds) {
        await contactTagRelation_model_1.default.bulkRemoveTags(contactId, tagIds);
        // Update tag counts
        for (const tagId of tagIds) {
            await contactTag_model_1.default.decrementContactCount(tagId);
        }
    }
    /**
     * Sync contact tags (replace all tags)
     */
    async syncContactTags(userId, contactId, tagIds) {
        // Get existing tags
        const existing = await contactTagRelation_model_1.default.findByContact(contactId);
        const existingTagIds = existing.map((r) => r.tag_id);
        // Find tags to add and remove
        const toAdd = tagIds.filter((id) => !existingTagIds.includes(id));
        const toRemove = existingTagIds.filter((id) => !tagIds.includes(id));
        // Add new tags
        if (toAdd.length > 0) {
            await this.addTagsToContact(userId, contactId, toAdd);
        }
        // Remove old tags
        if (toRemove.length > 0) {
            await this.removeTagsFromContact(contactId, toRemove);
        }
    }
    /**
     * Mark contact as invalid
     */
    async markContactAsInvalid(contactId, reason, details) {
        const contact = await contact_model_1.default.markAsInvalid(contactId, reason);
        return contact;
    }
    /**
     * Get contacts by filters (for campaign targeting)
     */
    async getContactsByFilters(userId, companyId, filters) {
        let contactIds;
        if (filters.tag_ids && filters.tag_ids.length > 0) {
            contactIds = await contactTagRelation_model_1.default.getContactIdsByTags(filters.tag_ids);
        }
        if (filters.list_ids && filters.list_ids.length > 0) {
            const listContactIds = await contactListRelation_model_1.default.getContactIdsByLists(filters.list_ids);
            contactIds = contactIds
                ? contactIds.filter(id => listContactIds.includes(id))
                : listContactIds;
        }
        const result = await contact_model_1.default.findWithFilters(userId, filters, {
            companyId,
            ids: contactIds,
            paginate: false,
        });
        return result.contacts;
    }
    /**
     * Tag Management
     */
    async createTag(userId, companyId, data) {
        const existing = await contactTag_model_1.default.findByName(userId, data.name);
        if (existing) {
            throw new HTTP400Error_1.default({ message: 'Tag with this name already exists' });
        }
        console.log(`Creating tag for user ${userId} with data: ${JSON.stringify(data)}`);
        return contactTag_model_1.default.create({
            user_id: userId,
            company_id: companyId,
            name: data.name,
            color: data.color || '#3B82F6',
            description: data.description,
        });
    }
    async getTags(userId) {
        return contactTag_model_1.default.findByUser(userId);
    }
    async updateTag(tagId, data) {
        return contactTag_model_1.default.update(tagId, {
            name: data.name,
            color: data.color,
            description: data.description,
        });
    }
    async deleteTag(tagId) {
        // Remove all tag relations
        await contactTagRelation_model_1.default.deleteByTagId(tagId);
        // Delete tag
        await contactTag_model_1.default.delete(tagId);
    }
    /**
     * List Management
     */
    async getLists(userId) {
        return contactList_model_1.default.findByUserId(userId);
    }
    async getListById(listId) {
        const list = await contactList_model_1.default.findById(listId);
        if (!list) {
            throw new HTTP404Error_1.default({ message: 'Contact list not found' });
        }
        return list;
    }
    async getListContacts(listId, filters = {}) {
        const page = parseInt(filters.page) || 1;
        const limit = parseInt(filters.limit) || 20;
        const offset = (page - 1) * limit;
        let contacts = await contactListRelation_model_1.default.getContactsInList(listId, filters);
        const total = contacts.length;
        contacts = contacts.slice(offset, offset + limit);
        return { contacts, total, page, limit };
    }
    async deleteList(listId) {
        // Remove all list relations
        await contactListRelation_model_1.default.deleteByListId(listId);
        // Delete list
        await contactList_model_1.default.delete(listId);
    }
    /**
     * Generate sample XLSX template for contacts import
     */
    async generateSampleTemplate() {
        const XLSX = require('xlsx');
        // Sample data to include in the template
        const sampleData = [
            {
                phone_number: '+1234567890',
                name: 'John Doe',
                email: 'john@example.com',
            },
            {
                phone_number: '+0987654321',
                name: 'Jane Smith',
                email: 'jane@example.com',
            },
            {
                phone_number: '+1122334455',
                name: 'Bob Johnson',
                email: 'bob@example.com',
            },
        ];
        // Create worksheet from sample data
        const worksheet = XLSX.utils.json_to_sheet(sampleData);
        // Set column widths
        worksheet['!cols'] = [
            { wch: 20 }, // phone_number
            { wch: 25 }, // name
            { wch: 30 }, // email
        ];
        // Create workbook
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Contacts');
        // Generate buffer
        const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
        return buffer;
    }
    // async userAssignedContact(userId: string, contactId: string, data: any) {
    //   console.log("Contact",contactId,data)
    //   const contact = await contactModel.findById(contactId);
    //   console.log("Contact details",contact)
    //   const assignedTo = contact.assigned_to || [];
    //   const existing = assignedTo.find(
    //     (item:any) => item.assigned_to === data.assigned_to
    //   )
    //   if(existing){
    //     throw new Error("User already assigned to this contact")
    //   }
    //   assignedTo.push({
    //     assigned_to: data.assigned_to,
    //     show_details: data.show_details
    //   });
    //   return await contactModel.update(contactId, {
    //     assigned_to: assignedTo
    //   });
    // }
    async userAssignedContact(contactId, data) {
        console.log("Contact", contactId, data);
        // const existingUserAssigned = await contactAssignmentModel.findByAssignedId(data.assigned_to)
        const existingContactAssignedUser = await contactAssignment_model_1.default.findContactAssigned(data.assigned_to, contactId);
        console.log("EXISTING", existingContactAssignedUser);
        if (existingContactAssignedUser) {
            const udpateContact = await contactAssignment_model_1.default.update(existingContactAssignedUser.id, {
                contact_id: contactId,
                assigned_to: data.assiged_to,
                show_details: data.show_details,
                can_chat: data.can_chat
            });
            return udpateContact;
        }
        const newContactAssigned = await contactAssignment_model_1.default.create({
            contact_id: contactId,
            assigned_to: data.assigned_to,
            show_details: data.show_details,
            can_chat: data.can_chat
        });
        return newContactAssigned;
    }
    async getContactAssigingInfo(contactId) {
        const contact = await contact_model_2.default.findById(contactId);
        if (!contact) {
            throw new Error("User already assigned to this contact");
        }
        const getAssignedInfo = await contactAssignment_model_1.default.findByContactId(contactId);
        return getAssignedInfo;
    }
    async removeAssignedContact(contactId, assigned_to) {
        const existingContactToUser = await contactAssignment_model_1.default.findByAssignedId(assigned_to);
        console.log("Existing contact", existingContactToUser);
        if (!existingContactToUser) {
            throw new Error(`Contact assigned to ${assigned_to} not found`);
        }
        const removeAssignedContact = await contactAssignment_model_1.default.delete(existingContactToUser.id);
        return removeAssignedContact;
    }
}
exports.default = new ContactService();
