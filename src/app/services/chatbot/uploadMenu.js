"use strict";

const { findDashboardUploader } = require('../dashboardUploader');

const { chatbotText, isKannada } = require('./i18n');

const titles = {
    vle: { en: 'VLE farmer upload', hi: 'VLE किसान अपलोड', te: 'VLE రైతు అప్‌లోడ్', kn: 'VLE ರೈತರ ಅಪ್‌ಲೋಡ್' },
    fpo: { en: 'FPO upload', hi: 'FPO अपलोड', te: 'FPO అప్‌లోడ్', kn: 'FPO ಅಪ್‌ಲೋಡ್' },
};
const importButton = /^services\/(en|hi|te|kn)\/import$/;
const vleActions = {
    en: [
        ['register', 'Add Farmer'],
        ['order', 'Farmer Order'],
        ['farmers', 'View VLE Farmers'],
    ],
    hi: [
        ['register', 'किसान पंजीकरण'],
        ['order', 'किसान ऑर्डर जोड़ें'],
        ['farmers', 'मेरे किसान देखें'],
    ],
    te: [
        ['register', 'రైతు నమోదు'],
        ['order', 'రైతు ఆర్డర్'],
        ['farmers', 'నా రైతులను చూడండి'],
    ],
    kn: [
        ['register', 'ರೈತರ ನೋಂದಣಿ'],
        ['order', 'ರೈತರ ಆರ್ಡರ್ ಸೇರಿಸಿ'],
        ['farmers', 'ನನ್ನ ರೈತರನ್ನು ನೋಡಿ'],
    ],
};

async function getUploadRole(phone) {
    const owner = await findDashboardUploader(phone);
    return owner?.role || null;
}

// Keep the published reply IDs so older WhatsApp messages still work.
// Only change the response built for this sender, never the shared bot nodes.
async function uploadMenu(response, phone, verifiedRole = null) {
    const buttons = response.interactive?.action?.buttons;
    if (!buttons?.some(b => importButton.test(b.reply?.id))) return { response, role: null };
    let owner;
    try {
        owner = await findDashboardUploader(phone);
    } catch {
        // A dashboard outage must not prevent ordering or using AI services.
        console.error('Unable to look up dashboard role for the WhatsApp services menu');
    }
    const role = owner?.role || (verifiedRole === 'vle' ? 'vle' : null);
    if (role === 'vle') {
        const language = buttons.map(button => importButton.exec(button.reply?.id)?.[1]).find(Boolean);
        if (language && vleActions[language]) {
            response.interactive.action.buttons = vleActions[language].map(([action, title]) => ({
                type: 'reply',
                reply: { id: `vle-services/${language}/${action}`, title },
            }));
            return { response, role };
        }
    }
    response.interactive.action.buttons = buttons.filter(button => {
        const match = importButton.exec(button.reply?.id);
        if (!match) return true;
        const title = titles[role]?.[match[1]];
        if (!title) return false;
        button.reply.title = title;
        return true;
    });
    return { response, role };
}

// A tap can come from an older menu. Do not trust its label, a previous
// session role, or a legacy Console login to select the workbook.
async function uploadPrompt(phone, variables) {
    let owner;
    try {
        owner = await findDashboardUploader(phone);
    } catch {
        return { type: 'text', text: chatbotText(variables, 'uploadAccessFailed', 'We could not verify your upload access. Please try again shortly.') };
    }
    if (!owner) return { type: 'text', text: chatbotText(variables, 'uploadAccountRequired', 'Farmer uploads require an active dashboard account. Please contact your administrator.') };
    return { type: 'text', text: chatbotText(variables, 'uploadPrompt', 'Please Import excel file for onboarding ' + owner.role + ' leads', { role: owner.role.toUpperCase() }),
        ...(isKannada(variables) ? { leadImportTemplateRole: owner.role, nativeLanguage: 'kannada' } : {}) };
}

exports.uploadMenu = uploadMenu;
exports.uploadPrompt = uploadPrompt;
exports.getUploadRole = getUploadRole;
