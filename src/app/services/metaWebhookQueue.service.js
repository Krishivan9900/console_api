"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildMetaWebhookQueueMessages = buildMetaWebhookQueueMessages;
exports.enqueueMetaWebhook = enqueueMetaWebhook;
exports.processMetaWebhookRecords = processMetaWebhookRecords;
const node_crypto_1 = require("node:crypto");
const client_sqs_1 = require("@aws-sdk/client-sqs");
const sqsClient = new client_sqs_1.SQSClient({});
function hash(value) {
    return (0, node_crypto_1.createHash)('sha256').update(value).digest('hex');
}
function buildMetaWebhookQueueMessages(payload, verified = false) {
    const queueMessages = [];
    for (const item of Array.isArray(payload?.entry) ? payload.entry : []) {
        for (const change of item.changes || []) {
            if (change.field !== 'messages')
                continue;
            const phoneNumberId = change.value?.metadata?.phone_number_id;
            const body = JSON.stringify({
                object: payload.object,
                // The HTTP middleware supplies this value separately from the body.
                ...(verified === true && { metaSignatureVerified: true }),
                entry: [{ id: item.id, changes: [change] }],
            });
            queueMessages.push({
                body,
                groupId: `wa-${hash(String(phoneNumberId || item.id || 'meta')).slice(0, 60)}`,
                deduplicationId: hash(body),
            });
        }
    }
    return queueMessages;
}
async function enqueueMetaWebhook(payload, verified) {
    const messages = buildMetaWebhookQueueMessages(payload, verified);
    if (messages.length === 0)
        return 0;
    const queueUrl = process.env.META_WEBHOOK_QUEUE_URL;
    if (!queueUrl) {
        throw new Error('META_WEBHOOK_QUEUE_URL must be configured.');
    }
    for (let offset = 0; offset < messages.length; offset += 10) {
        const batch = messages.slice(offset, offset + 10);
        const response = await sqsClient.send(new client_sqs_1.SendMessageBatchCommand({
            QueueUrl: queueUrl,
            Entries: batch.map((message, index) => ({
                Id: `webhook-${index}`,
                MessageBody: message.body,
                MessageGroupId: message.groupId,
                MessageDeduplicationId: message.deduplicationId,
            })),
        }));
        if (response.Failed?.length) {
            throw new Error(`SQS rejected ${response.Failed.length} webhook queue message(s).`);
        }
    }
    return messages.length;
}
// Only the worker can enqueue a top-level import command. Public webhooks
// are always rebuilt as {object, entry} by buildMetaWebhookQueueMessages.
exports.enqueueLeadImport = async function enqueueLeadImport(jobId, offset) {
    const response = await sqsClient.send(new client_sqs_1.SendMessageBatchCommand({
        QueueUrl: process.env.META_WEBHOOK_QUEUE_URL,
        Entries: [{
            Id: 'import', MessageGroupId: 'import-' + jobId,
            MessageDeduplicationId: hash('import:' + jobId + ':' + offset),
            MessageBody: JSON.stringify({ kind: 'whatsapp-lead-import', jobId }),
        }],
    }));
    if (response.Failed?.length) throw new Error('Unable to queue WhatsApp import');
};
async function processMetaWebhookRecords(records, processPayload) {
    const batchItemFailures = [];
    for (const record of records) {
        try {
            await processPayload(JSON.parse(record.body), Number(record.attributes?.ApproximateReceiveCount || 1));
        }
        catch (error) {
            console.error(
                'SQS webhook record failed:',
                error instanceof Error ? `${error.name}: ${error.message}` : String(error),
            );
            batchItemFailures.push({ itemIdentifier: record.messageId });
        }
    }
    return { batchItemFailures };
}
