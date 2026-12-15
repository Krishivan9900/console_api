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
exports.contactImportWorker = void 0;
const bullmq_1 = require("bullmq");
const redis_config_1 = require("../../../library/surefy/src/config/redis.config.js");
const fpoLeadImport_service_1 = require("../../app/services/fpoLeadImport.service");
const importJob_model_1 = __importDefault(require("../../app/models/importJob.model.js"));
const contact_model_1 = __importDefault(require("../../app/models/contact.model.js"));
const contactList_model_1 = __importDefault(require("../../app/models/contactList.model.js"));
const contactListRelation_model_1 = __importDefault(require("../../app/models/contactListRelation.model.js"));
const contactTagRelation_model_1 = __importDefault(require("../../app/models/contactTagRelation.model.js"));
const contactTag_model_1 = __importDefault(require("../../app/models/contactTag.model.js"));
const xlsxParser_service_1 = __importDefault(require("../../app/services/xlsxParser.service.js"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const contactImportFileStorage_service_1 = require("../../app/services/contactImportFileStorage.service");
const utils_1 = require("../../utils.js");
const BATCH_SIZE = 500; // Process 500 contacts at a time
async function processContactImport(job) {
    const { jobId, userId, companyId, filePath: storedFilePath, fileKey, originalFileName, listName, options } = job.data;
    let filePath = storedFilePath;
    let downloadedFilePath;
    console.log(`[Job ${jobId}] Processing contact import from file: ${storedFilePath}`);
    try {
        if (fileKey) {
            downloadedFilePath = await (0, contactImportFileStorage_service_1.downloadContactImportFile)(fileKey);
            filePath = downloadedFilePath;
        }
        console.log(`[Job ${jobId}] Starting contact import processing`);
        // Update job status to processing
        await importJob_model_1.default.updateStatus(jobId, 'processing');
        // Validate and parse file
        const validation = await xlsxParser_service_1.default.validateFile(filePath);
        if (!validation.valid) {
            throw new Error(`Invalid XLSX file: ${validation.errors.join(', ')}`);
        }
        // Parse all contacts from file
        const parseResult = await xlsxParser_service_1.default.parseContactsFromFile(filePath, options.phoneColumn, options.nameColumn, options.emailColumn, options.countryCodeColumn);
        console.log(`Contacts Results ${JSON.stringify(parseResult)}`);
        console.log(`[Job ${jobId}] Parsed ${parseResult.contacts.length} contacts from file`);
        // Create contact list
        const list = await contactList_model_1.default.create({
            user_id: userId,
            company_id: companyId,
            name: listName,
            file_name: originalFileName || path.basename(filePath),
            file_path: storedFilePath,
            file_headers: parseResult.headers,
            total_contacts: parseResult.contacts.length,
            valid_contacts: parseResult.valid,
            invalid_contacts: parseResult.invalid,
        });
        // Update job with list_id and total rows
        await importJob_model_1.default.update(jobId, {
            list_id: list.id,
            total_rows: parseResult.contacts.length,
            file_headers: parseResult.headers,
        });
        console.log(`[Job ${jobId}] Created list: ${list.id}`);
        // Process contacts in batches
        const totalContacts = parseResult.contacts.length;
        const batches = Math.ceil(totalContacts / BATCH_SIZE);
        let successfulCount = 0;
        let failedCount = 0;
        let skippedCount = 0;
        const allErrors = [];
        for (let batchIndex = 0; batchIndex < batches; batchIndex++) {
            const start = batchIndex * BATCH_SIZE;
            const end = Math.min(start + BATCH_SIZE, totalContacts);
            const batch = parseResult.contacts.slice(start, end);
            console.log(`[Job ${jobId}] Processing batch ${batchIndex + 1}/${batches} (${start}-${end})`);
            // Process each contact in the batch
            for (const contactData of batch) {
                try {
                    /**
                     * Normalize phone number
                     * Example:
                     * 9876543210 + IN => +919876543210
                     */
                    const normalizedPhone = (0, utils_1.normalizePhoneNumber)(contactData.phone_number, contactData.country_code || "IN");
                    // Invalid phone number
                    if (!normalizedPhone) {
                        failedCount++;
                        allErrors.push({
                            phone_number: contactData.phone_number,
                            error: "Invalid phone number",
                            row: start + batch.indexOf(contactData) + 1,
                        });
                        continue;
                    }
                    /**
                     * Replace original phone with normalized phone
                     */
                    const formattedPhone = normalizedPhone.number;
                    /**
                     * Check existing contact
                     */
                    let contact = await contact_model_1.default.findByPhone(userId, formattedPhone);
                    /**
                     * UPDATE EXISTING CONTACT
                     */
                    if (contact) {
                        contact = await contact_model_1.default.update(contact.id, {
                            name: contactData.attributes?.name ||
                                contactData.name ||
                                contact.name,
                            email: contactData.email ||
                                contact.email,
                            phone_number: formattedPhone,
                            country_code: normalizedPhone.countryCode,
                            attributes: {
                                ...contact.attributes,
                                ...contactData.attributes,
                                imported_country: normalizedPhone.country,
                                imported_phone: formattedPhone,
                            },
                        });
                    }
                    /**
                     * CREATE NEW CONTACT
                     */
                    else {
                        contact = await contact_model_1.default.create({
                            user_id: userId,
                            company_id: companyId,
                            name: contactData.attributes?.name ||
                                contactData.name ||
                                "",
                            email: contactData.email || null,
                            phone_number: formattedPhone,
                            country_code: normalizedPhone.countryCode,
                            attributes: {
                                ...contactData.attributes,
                                imported_country: normalizedPhone.country,
                                imported_phone: formattedPhone,
                            },
                        });
                    }
                    /**
                     * Add contact to imported list
                     */
                    await contactListRelation_model_1.default.addContactToList(contact.id, list.id);
                    /**
                     * Add tags
                     */
                    if (options.tagIds &&
                        options.tagIds.length > 0) {
                        await contactTagRelation_model_1.default.bulkAddTags(userId, contact.id, options.tagIds);
                        /**
                         * Increment tag counts
                         */
                        for (const tagId of options.tagIds) {
                            await contactTag_model_1.default.incrementContactCount(tagId);
                        }
                    }
                    successfulCount++;
                }
                catch (error) {
                    console.error(`[Job ${jobId}] Error processing contact ${contactData.phone_number}:`, error);
                    failedCount++;
                    allErrors.push({
                        phone_number: contactData.phone_number,
                        error: error.message,
                        row: start + batch.indexOf(contactData) + 1,
                    });
                }
            }
            // Update progress after each batch
            const processedRows = end;
            await importJob_model_1.default.updateProgress(jobId, {
                processed_rows: processedRows,
                successful_rows: successfulCount,
                failed_rows: failedCount,
                skipped_rows: skippedCount,
                errors: allErrors.slice(-100), // Keep last 100 errors
            });
            // Update job progress percentage
            const progressPercentage = Math.round((processedRows / totalContacts) * 100);
            await job.updateProgress(progressPercentage);
            console.log(`[Job ${jobId}] Progress: ${progressPercentage}% (${processedRows}/${totalContacts})`);
        }
        // Update list with final counts
        await contactList_model_1.default.update(list.id, {
            valid_contacts: successfulCount,
            invalid_contacts: failedCount,
        });
        // Mark job as completed
        const result = {
            list_id: list.id,
            list_name: listName,
            imported: successfulCount,
            failed: failedCount,
            skipped: skippedCount,
            total: totalContacts,
            errors: allErrors.slice(0, 50), // Return first 50 errors in result
        };
        await importJob_model_1.default.markAsCompleted(jobId, result);
        console.log(`[Job ${jobId}] Completed successfully. Imported: ${successfulCount}, Failed: ${failedCount}`);
        return result;
    }
    catch (error) {
        console.error(`[Job ${jobId}] Fatal error:`, error);
        // Mark job as failed
        await importJob_model_1.default.markAsFailed(jobId, error);
        throw error; // Re-throw to let BullMQ handle retry logic
    }
    finally {
        if (downloadedFilePath) {
            await fs.promises.unlink(downloadedFilePath).catch((cleanupError) => {
                if (cleanupError.code !== 'ENOENT') {
                    console.error(`Unable to remove temporary contact import ${downloadedFilePath}:`, cleanupError);
                }
            });
        }
    }
}
// Create and start the worker
console.log('📦 Initializing Contact Import Worker...');
// console.log('📡 Redis config:', {
//   host: redisConfig.host,
//   port: redisConfig.port
// });
exports.contactImportWorker = new bullmq_1.Worker('contact-import', async (job) => {
    console.log(`🔄 Processing job ${job.id}...`);
    if (job.data.kind === 'fpo_leads') {
        try {
            return await (0, fpoLeadImport_service_1.processFpoLeadImport)(job.data, progress => job.updateProgress(progress));
        }
        catch (error) {
            if (job.attemptsMade + 1 >= (job.opts.attempts || 1)) {
                await (0, fpoLeadImport_service_1.failFpoLeadImport)(job.data, error);
            }
            throw error;
        }
    }
    return await processContactImport(job);
}, {
    connection: (0, redis_config_1.getRedisWorkerConnection)(),
    concurrency: 2, // Process 2 import jobs concurrently
    limiter: {
        max: 5, // Max 5 jobs
        duration: 1000, // per second
    },
});
exports.contactImportWorker.on('completed', (job) => {
    console.log(`✅ Import job ${job.id} completed successfully`);
});
exports.contactImportWorker.on('failed', (job, err) => {
    console.error(`❌ Import job ${job?.id} failed:`, err.message);
    console.error('Stack:', err.stack);
});
exports.contactImportWorker.on('error', (error) => {
    console.error('❌ Contact Import Worker Error:', error);
});
exports.contactImportWorker.on('ready', () => {
    console.log('✅ Contact Import Worker is ready and listening for jobs');
});
exports.contactImportWorker.on('active', (job) => {
    console.log(`🔄 Job ${job.id} is now active`);
});
console.log('🚀 Contact Import Worker started and waiting for jobs...');
