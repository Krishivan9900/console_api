"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeTriggerText = normalizeTriggerText;
exports.getInteractiveReplyEdge = getInteractiveReplyEdge;
exports.matchesTriggerKeyword = matchesTriggerKeyword;
exports.selectTriggeredBot = selectTriggeredBot;
function normalizeTriggerText(value) {
    return value.trim().toLowerCase().replace(/\s+/g, ' ');
}
/** Identify a reply to a saved menu before interpreting its visible title as a start keyword. */
function getInteractiveReplyEdge(bot, incomingId, currentNodeId) {
    if (!incomingId)
        return undefined;
    const parse = (value) => typeof value === 'string' ? JSON.parse(value) : value || {};
    const matches = (bot.edges || []).filter((edge) => {
        const data = parse(edge.data);
        if (![data.button_id, data.sourceHandle, edge.sourceHandle].includes(incomingId))
            return false;
        const source = bot.nodes?.find((node) => node.id === edge.source);
        const sourceData = parse(source?.data);
        return ['@whatsapp/send-button-message', '@whatsapp/send-list-message'].includes(sourceData.key) ||
            (sourceData.key === '@whatsapp/ask-question' && data.action === 'skip-question' &&
                sourceData.attributes?.skipButton?.id === incomingId);
    });
    return matches.find((edge) => edge.source === currentNodeId) || matches[0];
}
function matchesTriggerKeyword(text, keyword) {
    const input = normalizeTriggerText(text);
    const trigger = normalizeTriggerText(keyword);
    if (!input || !trigger)
        return false;
    if (input === trigger)
        return true;
    const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match a keyword/phrase in a sentence, without matching "hi" inside "this".
    return new RegExp(`(^|[^\\p{L}\\p{N}\\p{M}_])${escaped}($|[^\\p{L}\\p{N}\\p{M}_])`, 'u').test(input);
}
function selectTriggeredBot(candidates, text) {
    const input = normalizeTriggerText(text);
    const matches = candidates.filter(candidate => typeof candidate.trigger_word === 'string' && matchesTriggerKeyword(input, candidate.trigger_word));
    matches.sort((left, right) => {
        const leftKeyword = normalizeTriggerText(left.trigger_word);
        const rightKeyword = normalizeTriggerText(right.trigger_word);
        const exactPriority = Number(rightKeyword === input) - Number(leftKeyword === input);
        return exactPriority || rightKeyword.length - leftKeyword.length || String(left.id).localeCompare(String(right.id));
    });
    return matches[0] || null;
}
