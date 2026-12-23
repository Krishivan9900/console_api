"use strict";
const { createHash, randomUUID } = require('node:crypto');
const { v5 } = require('uuid');
const businessNumber = require('../../whatsappNumber');
const { findDashboardUploader, resolveParent } = require('./dashboardUploader');
const jobs = require('../models/importJob.model');
const numbers = require('../models/phoneNumber.model');
const sessions = require('../models/chatSession.model');
const messages = require('./message.service').default;
const meta = require('./meta.service').default;
const { parseFpoLeadImport } = require('./fpoLeadImportFormat');
const { processFpoLeadImport, failFpoLeadImport } = require('./fpoLeadImport.service');
const { enqueueLeadImport } = require('./metaWebhookQueue.service');

const { chatbotText, isKannada } = require('./chatbot/i18n');

const digest = value => createHash('sha256').update(value).digest('hex');
const reply = (phone, text) => messages.sendChatBotMessage(businessNumber, phone, { type: 'text', text });
const denied = 'Farmer uploads require an active FPO or VLE dashboard account. Please send the file from your registered WhatsApp number.';
const expired = 'This confirmation is no longer valid. Please send the file again.';

async function requestUpload({ file, phoneNumberId, uploadingFpoPhone: phone, messageId, document }) {
    if (phoneNumberId !== businessNumber) {
        throw Object.assign(new Error('Spreadsheet upload arrived on an unconfigured WhatsApp number.'), {
            code: 'WHATSAPP_NUMBER_NOT_CONFIGURED',
        });
    }
    if (!messageId || !document?.id) {
        throw Object.assign(new Error('Spreadsheet upload is missing its message or document ID.'), {
            code: 'INVALID_SPREADSHEET_UPLOAD',
        });
    }
    const session = await sessions.findActiveByPhoneNumberId(phone, businessNumber);
    const variables = session?.variables;
    const owner = await findDashboardUploader(phone);
    if (!owner) return reply(phone, chatbotText(variables, 'uploadDenied', denied));
    const { rows } = parseFpoLeadImport(file);
    const number = await numbers.findByPhoneNumberId(businessNumber);
    if (!number) throw new Error('WhatsApp number is unavailable');
    const jobId = v5(businessNumber + ':' + messageId, v5.URL);
    const token = randomUUID();
    const { created } = await jobs.createFpoImport({
        // Mongo always enforces _id uniqueness, including on older deployments.
        _id: digest(jobId).slice(0, 24), id: jobId, company_id: number.company_id, user_id: number.user_id,
        job_type: 'fpo_leads_import', status: 'awaiting_confirmation', total_rows: rows.length,
        file_name: document.filename || 'leads.xlsx',
        import_options: { phone_number_id: businessNumber, uploader_role: owner.role, uploader_id: owner.user_id },
        whatsapp: {
            nativeLanguage: isKannada(variables) ? 'kannada' : undefined,
            phone, phoneNumberId, ownerId: owner.user_id, role: owner.role,
            tokenHash: digest(token), expiresAt: Date.now() + 15 * 60 * 1000, checksum: digest(file),
            document: { id: document.id, filename: document.filename, mime_type: document.mime_type },
            expectedSession: session ? { id: session.id, current_node_id: session.current_node_id } : undefined,
        },
    });
    if (!created) return;
    const label = String(document.filename || 'spreadsheet').replace(/[\r\n]/g, ' ').slice(0, 80);
    const sent = await messages.sendChatBotMessage(businessNumber, phone, {
        type: 'interactive', privateButton: true,
        interactive: {
            type: 'button',
            body: { text: chatbotText(variables, "uploadConfirm", `Import ${rows.length} row(s) from “${label}” under your ${owner.role.toUpperCase()} account? Confirm within 15 minutes only if you sent this file.`, { count: rows.length, filename: label, role: owner.role.toUpperCase() }) },
            action: { buttons: [{ type: 'reply', reply: { id: 'lead-upload:' + jobId + ':' + token, title: chatbotText(variables, 'uploadConfirmButton', 'Confirm upload') } }] },
        },
    });
    if (!sent) {
        await jobs.markAsFailed(jobId, new Error('Confirmation could not be sent'));
        throw new Error('Unable to send import confirmation');
    }
}

async function confirmUpload(phoneNumberId, phone, buttonId) {
    if (phoneNumberId !== businessNumber) return;
    const match = /^lead-upload:([\da-f-]{36}):([\da-f-]{36})$/.exec(buttonId);
    if (!match) return;
    const [, jobId, token] = match;
    const job = await jobs.findById(jobId);
    const info = job?.whatsapp;
    if (!info || info.phone !== phone || info.phoneNumberId !== businessNumber || info.tokenHash !== digest(token))
        return;
    if (!['awaiting_confirmation', 'queued'].includes(job.status)) return;
    if (job.status === 'awaiting_confirmation') {
        const result = await jobs.confirmWhatsAppUpload(jobId);
        if (!result.modifiedCount) {
            if (info.expiresAt <= Date.now()) await reply(phone, chatbotText({ native_language: info.nativeLanguage }, 'uploadExpired', expired));
            return;
        }
    }
    // If enqueue fails the webhook is retried. The FIFO deduplication key
    // makes repeated taps and delivery retries safe.
    await enqueueLeadImport(jobId, 0);
}

async function processUpload(jobId, attempt, remainingTime) {
    const job = await jobs.findById(jobId);
    const info = job?.whatsapp;
    if (!info || info.phoneNumberId !== businessNumber || !['queued', 'processing'].includes(job.status)) return;
    const data = { jobId, phoneNumberId: businessNumber, uploadingFpoPhone: info.phone,
        nativeLanguage: info.nativeLanguage, document: info.document, expectedSession: info.expectedSession };
    try {
        const owner = await findDashboardUploader(info.phone);
        const number = await numbers.findByPhoneNumberId(businessNumber);
        if (!owner || owner.user_id !== info.ownerId || owner.role !== info.role ||
            !number || number.company_id !== job.company_id || number.user_id !== job.user_id) {
            throw new Error(denied);
        }
        const { buffer } = await meta.downloadMediaBuffer(info.document.id);
        if (digest(buffer) !== info.checksum) throw new Error('Upload has changed');
        const uploader = await resolveParent(owner, job.company_id);
        if (!uploader) throw new Error(denied);
        // Keep files and farmer data off SQS. Each invocation resumes the saved
        // row checkpoint and leaves time to persist and queue the next slice.
        const result = await processFpoLeadImport({
            ...data, file: buffer, uploader,
            shouldPause: (start, done) => done > start && (done - start >= 10 || remainingTime() < 14000),
        });
        const processed = result.imported_count + result.failed_count;
        if (processed < result.total_rows) await enqueueLeadImport(jobId, processed);
    } catch (error) {
        const accessDenied = error.message === denied;
        if (!accessDenied && attempt < 5) throw error;
        await failFpoLeadImport(data, accessDenied ? Object.assign(error, { code: 'UPLOAD_DENIED' }) : new Error('Upload could not be completed'));
    }
}

module.exports = { requestUpload, confirmUpload, processUpload };
