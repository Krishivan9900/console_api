"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyticsRange = analyticsRange;
exports.deliveryMetrics = deliveryMetrics;
function analyticsRange(query, now = new Date()) {
    const to = query.to
        ? new Date(String(query.to) + 'T00:00:00.000Z')
        : new Date(new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10) + 'T00:00:00.000Z');
    const from = query.from ? new Date(String(query.from) + 'T00:00:00.000Z') : new Date(to.getTime() - 29 * 86400000);
    for (const [key, date] of [
        ['from', from],
        ['to', to],
    ]) {
        if (!Number.isFinite(date.getTime()) || (query[key] && date.toISOString().slice(0, 10) !== query[key]))
            throw new Error('Choose valid dates');
    }
    if (from > to || to.getTime() - from.getTime() > 365 * 86400000)
        throw new Error('Choose a range of up to 366 days');
    // Inputs are Indian calendar dates, consistent with daily reporting buckets.
    const istOffset = 330 * 60000;
    return { from: new Date(from.getTime() - istOffset), until: new Date(to.getTime() + 86400000 - istOffset) };
}
function deliveryMetrics(row) {
    const number = (key) => Math.max(0, Number(row[key]) || 0);
    const read = number('read'), delivered = number('delivered'), sent = number('sent');
    return {
        ...row,
        sent,
        delivered,
        read,
        failed: number('failed'),
        recipients: number('recipients'),
        replies: number('replies'),
        deliveryRate: sent ? Math.round((delivered / sent) * 1000) / 10 : 0,
        readRate: delivered ? Math.round((read / delivered) * 1000) / 10 : 0,
    };
}
