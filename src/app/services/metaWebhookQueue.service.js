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
function buildMetaWebhookQueueMessages(payload) {
    const queueMessages = [];
    for (const item of Array.isArray(payload?.entry) ? payload.entry : []) {
        for (const change of item.changes || []) {
            if (change.field !== 'messages')
                continue;
            const phoneNumberId = change.value?.metadata?.phone_number_id;
            const body = JSON.stringify({
                object: payload.object,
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
async function enqueueMetaWebhook(payload) {
    const messages = buildMetaWebhookQueueMessages(payload);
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
async function processMetaWebhookRecords(records, processPayload) {
    const batchItemFailures = [];
    for (const record of records) {
        try {
            await processPayload(JSON.parse(record.body));
        }
        catch (error) {
            console.error('SQS webhook record failed:', error instanceof Error ? error.name : 'Unknown error');
            batchItemFailures.push({ itemIdentifier: record.messageId });
        }
    }
    return { batchItemFailures };
}
