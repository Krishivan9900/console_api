"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.FPO_IMPORT_QUEUE_THRESHOLD = void 0;
exports.submitFpoLeadImport = submitFpoLeadImport;
exports.processFpoLeadImport = processFpoLeadImport;
exports.failFpoLeadImport = failFpoLeadImport;
const i18n_1 = require("./chatbot/i18n");
const uuid_1 = require("uuid");
const auth_service_1 = __importDefault(require("./auth.service"));
const message_service_1 = __importDefault(require("./message.service"));
const phoneNumber_model_1 = __importDefault(require("../models/phoneNumber.model"));
const chatSession_model_1 = __importDefault(require("../models/chatSession.model"));
const importJob_model_1 = __importDefault(require("../models/importJob.model"));
const contactImport_queue_1 = require("../../queues/contactImport.queue");
const fpoImport_flow_1 = require("./chatbot/fpoImport.flow");
const fpoLeadImportFormat_1 = require("./fpoLeadImportFormat");
exports.FPO_IMPORT_QUEUE_THRESHOLD = 10;
/** All FPO imports appear in the existing Excel import job list. */
async function submitFpoLeadImport({ file, phoneNumberId, uploadingFpoPhone, messageId, document }) {
    const jobId = messageId ? (0, uuid_1.v5)(`${phoneNumberId}:${messageId}`, uuid_1.v5.URL) : (0, uuid_1.v4)();
    const existing = await importJob_model_1.default.findById(jobId);
    if (existing && existing.status !== 'failed') {
        return {
            queued: existing.status === 'queued' || existing.status === 'processing',
            job_id: jobId,
            duplicate: true,
        };
    }
    const { rows } = (0, fpoLeadImportFormat_1.parseFpoLeadImport)(file);
    const phoneNumber = await phoneNumber_model_1.default.findByPhoneNumberId(phoneNumberId);
    if (!phoneNumber)
        throw new Error('Invalid phone_number_id');
    if (!uploadingFpoPhone)
        throw new Error('Uploading FPO phone number is required');
    const session = document ? await chatSession_model_1.default.findActiveByPhoneNumberId(uploadingFpoPhone, phoneNumberId) : null;
    const data = {
        kind: 'fpo_leads', jobId, phoneNumberId, uploadingFpoPhone,
        nativeLanguage: (0, i18n_1.isKannada)(session?.variables) ? 'kannada' : undefined,
        fileBase64: file.toString('base64'), document,
        expectedSession: session ? { id: session.id, current_node_id: session.current_node_id } : undefined,
    };
    const { created, job } = await importJob_model_1.default.createFpoImport({
        id: jobId, user_id: phoneNumber.user_id, company_id: phoneNumber.company_id,
        job_type: 'fpo_leads_import', status: 'queued', total_rows: rows.length,
        file_name: document?.filename || 'fpo-leads.xlsx',
        import_options: { phone_number_id: phoneNumberId, uploading_fpo_phone: uploadingFpoPhone },
    });
    if (!created && job.status !== 'failed') {
        return {
            queued: job.status === 'queued' || job.status === 'processing',
            job_id: jobId,
            duplicate: true,
        };
    }
    if (!created && job.status === 'failed') {
        await importJob_model_1.default.updateStatus(jobId, 'queued', {
            failed_at: null,
            error_message: null,
            error_stack: null,
        });
    }
    if (rows.length > exports.FPO_IMPORT_QUEUE_THRESHOLD) {
        try {
            await (0, contactImport_queue_1.getContactImportQueue)().add('fpo-leads-import', data, { jobId });
        }
        catch (error) {
            await importJob_model_1.default.markAsFailed(jobId, error);
            const queueError = new Error('FPO import could not be queued.');
            Object.assign(queueError, { code: 'FPO_IMPORT_QUEUE_UNAVAILABLE', cause: error });
            throw queueError;
        }
        return { queued: true, job_id: jobId, total_rows: rows.length };
    }
    try {
        const result = await processFpoLeadImport(data);
        return { queued: false, job_id: jobId, ...result };
    }
    catch (error) {
        await importJob_model_1.default.markAsFailed(jobId, error);
        throw error;
    }
}
/** Checkpoint each finished row, so a worker retry resumes instead of reimporting it. */
async function processFpoLeadImport(data, onProgress) {
    const record = await importJob_model_1.default.findById(data.jobId);
    if (!record)
        throw new Error('FPO import job not found');
    const progressNotified = new Set([20, 50].filter(milestone => record.import_options?.[`progress_${milestone}_claimed`] === true));
    let result = record.result;
    if (record.status !== 'completed') {
        await importJob_model_1.default.updateStatus(data.jobId, 'processing');
        result = await auth_service_1.default.importFpoLeads(data.file || Buffer.from(data.fileBase64, 'base64'), data.phoneNumberId, data.uploadingFpoPhone, {
            uploader: data.uploader, shouldPause: data.shouldPause,
            imported: result?.imported || [], failed: result?.failed || [],
            onProgress: async (checkpoint) => {
                const processed = checkpoint.imported_count + checkpoint.failed_count;
                const percentage = Math.round(processed / checkpoint.total_rows * 100);
                await importJob_model_1.default.update(data.jobId, {
                    result: checkpoint, processed_rows: processed,
                    successful_rows: checkpoint.imported_count, failed_rows: checkpoint.failed_count,
                    progress_percentage: percentage,
                });
                if (onProgress)
                    await onProgress(percentage);
                // Rows and their checkpoint are stored before announcing progress.
                await notifyFpoImportProgress(data, checkpoint, progressNotified);
            },
        });
        if (data.shouldPause && result.imported_count + result.failed_count < result.total_rows)
            return result;
        await importJob_model_1.default.markAsCompleted(data.jobId, result);
    }
    if (data.document) {
        try {
            await notifyFpoImportComplete(data, result);
        }
        catch (error) {
            console.error('FPO import completed but notification failed:', error instanceof Error ? error.name : 'Unknown error');
            await importJob_model_1.default.update(data.jobId, { error_message: 'Import completed; notification failed.' });
        }
    }
    return result;
}
function formatImportedRoles(result, variables) {
    return Object.entries(result.role_counts || {}).map(([role, count]) => (0, i18n_1.chatbotText)(variables, 'importRole', `${count} ${role.replace(/_/g, ' ').replace(/\b\w/g, character => character.toUpperCase())} added.`, { count: Number(count), role: i18n_1.kannadaRoles[role] || role })).join('\n');
}
async function notifyFpoImportProgress(data, checkpoint, notified) {
    const variables = { native_language: data.nativeLanguage };
    const processed = checkpoint.imported_count + checkpoint.failed_count;
    // Small files get one final message. 100% is the completion summary, not an
    // extra progress message, and is sent only after the job is marked completed.
    if (!data.document || checkpoint.total_rows <= exports.FPO_IMPORT_QUEUE_THRESHOLD || processed >= checkpoint.total_rows)
        return;
    const percentage = Math.floor(processed / checkpoint.total_rows * 100);
    for (const milestone of [20, 50]) {
        if (percentage < milestone || notified.has(milestone))
            continue;
        notified.add(milestone);
        try {
            if (!await importJob_model_1.default.claimFpoNotification(data.jobId, `progress_${milestone}`))
                continue;
            const sent = await message_service_1.default.sendChatBotMessage(data.phoneNumberId, data.uploadingFpoPhone, {
                type: 'text', text: [
                    (0, i18n_1.chatbotText)(variables, 'importProgress', `Contact import: ${percentage}% processed.`, { percent: percentage }),
                    formatImportedRoles(checkpoint, variables) || (0, i18n_1.chatbotText)(variables, 'importNoneYet', 'No contacts stored yet.'),
                    (0, i18n_1.chatbotText)(variables, 'importStored', `${checkpoint.imported_count} of ${checkpoint.total_rows} contacts stored.`, { count: checkpoint.imported_count, total: checkpoint.total_rows }),
                    checkpoint.failed_count ? (0, i18n_1.chatbotText)(variables, 'importRowsFailed', `${checkpoint.failed_count} row(s) could not be imported so far.`, { count: checkpoint.failed_count }) : '',
                ].filter(Boolean).join('\n'),
            });
            if (!sent)
                throw new Error('Progress message could not be confirmed');
        }
        catch (error) {
            // A notification failure must never stop storing farmers or replay rows.
            console.error('FPO import progress notification failed:', error instanceof Error ? error.name : 'Unknown error');
            try {
                await importJob_model_1.default.update(data.jobId, { error_message: 'Import progress message could not be confirmed.' });
            }
            catch (recordError) {
                console.error('Unable to record FPO progress notification error:', recordError instanceof Error ? recordError.name : 'Unknown error');
            }
        }
    }
}
async function notifyFpoImportComplete(data, result) {
    // Notifications are claimed before sending. An ambiguous network failure must
    // never replay a completed import or send another summary hours later.
    if (!await importJob_model_1.default.claimFpoNotification(data.jobId, 'summary'))
        return;
    {
        const variables = { native_language: data.nativeLanguage };
        const roles = formatImportedRoles(result, variables);
        const registrationFailures = (result.failed || []).filter((entry) => entry.code === 'REGISTRATION_API_ERROR');
        const sent = await message_service_1.default.sendChatBotMessage(data.phoneNumberId, data.uploadingFpoPhone, {
            type: 'text', text: [
                result.failed_count ? (0, i18n_1.chatbotText)(variables, 'importPartial', 'Contact import finished: 100% processed, with errors.') : (0, i18n_1.chatbotText)(variables, 'importComplete', 'Contact import complete: 100%.'),
                roles || (0, i18n_1.chatbotText)(variables, 'importNone', 'No leads were imported.'),
                result.failed_count ? `${(0, i18n_1.chatbotText)(variables, 'importRowsFailed', `${result.failed_count} row(s) could not be imported.`, { count: result.failed_count })} ${registrationFailures.length
                    ? (0, i18n_1.chatbotText)(variables, 'importRejected', 'The registration service rejected some rows. Check the import job details before uploading again.')
                    : (0, i18n_1.chatbotText)(variables, 'importCorrect', 'Please correct only the failed rows and try again.')}` : '',
                ...(data.uploader ? result.failed || [] : registrationFailures).slice(0, 4).map((entry) => `${(0, i18n_1.chatbotText)(variables, 'importRow', `Row ${entry.row}`, { row: entry.row })}${entry.phone_missing ? (0, i18n_1.chatbotText)(variables, 'noPhone', ' (no phone)') : ''}: ${String(entry.error).replace(/\s+/g, ' ').slice(0, 160)}`),
            ].filter(Boolean).join('\n'),
        });
        if (!sent) {
            await importJob_model_1.default.update(data.jobId, { error_message: 'Import completed; completion message could not be confirmed.' });
            return;
        }
    }
    if (!data.expectedSession || !await importJob_model_1.default.claimFpoNotification(data.jobId, 'continuation'))
        return;
    try {
        const response = await (0, fpoImport_flow_1.resumeAfterFpoLeadImport)({
            phoneNumberId: data.phoneNumberId, phone: data.uploadingFpoPhone,
            document: data.document, result, expectedSession: data.expectedSession, executeNextNode: false,
        });
        if (response)
            await message_service_1.default.sendChatBotMessage(data.phoneNumberId, data.uploadingFpoPhone, response);
    }
    catch (error) {
        console.error('FPO leads imported but chatbot continuation failed:', error instanceof Error ? error.name : 'Unknown error');
    }
}
async function failFpoLeadImport(data, error) {
    const record = await importJob_model_1.default.findById(data.jobId);
    // Notification failures must never relabel or replay a completed import.
    if (record?.status === 'completed')
        return;
    await importJob_model_1.default.markAsFailed(data.jobId, error);
    if (data.document && await importJob_model_1.default.claimFpoNotification(data.jobId, 'failure')) {
        await message_service_1.default.sendChatBotMessage(data.phoneNumberId, data.uploadingFpoPhone, {
            type: 'text', text: error.code === 'UPLOAD_DENIED' ? (0, i18n_1.chatbotText)({ native_language: data.nativeLanguage }, 'uploadDenied', error.message) : error.details?.code === 'FPO_IMPORT_FORMAT' ? (0, i18n_1.chatbotText)({ native_language: data.nativeLanguage }, 'importFormat', error.message)
                : (0, i18n_1.chatbotText)({ native_language: data.nativeLanguage }, 'importFailed', 'We could not finish this Excel import. Please check the import job results before uploading it again.'),
        });
    }
}
