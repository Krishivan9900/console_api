"use strict";

const { findDashboardUploader } = require('../dashboardUploader');

const titles = {
    vle: { en: 'VLE farmer upload', hi: 'VLE किसान अपलोड', te: 'VLE రైతు అప్‌లోడ్' },
    fpo: { en: 'FPO upload', hi: 'FPO अपलोड', te: 'FPO అప్‌లోడ్' },
};
const importButton = /^services\/(en|hi|te)\/import$/;

// Keep the published reply IDs so older WhatsApp messages still work.
// Only change the response built for this sender, never the shared bot nodes.
async function uploadMenu(response, phone) {
    const buttons = response.interactive?.action?.buttons;
    if (!buttons?.some(b => importButton.test(b.reply?.id))) return response;
    let owner;
    try {
        owner = await findDashboardUploader(phone);
    } catch {
        // A dashboard outage must not prevent ordering or using AI services.
        console.error('Unable to look up dashboard role for the WhatsApp services menu');
    }
    response.interactive.action.buttons = buttons.filter(button => {
        const match = importButton.exec(button.reply?.id);
        if (!match) return true;
        const title = titles[owner?.role]?.[match[1]];
        if (!title) return false;
        button.reply.title = title;
        return true;
    });
    return response;
}

// A tap can come from an older menu. Do not trust its label, a previous
// session role, or a legacy Console login to select the workbook.
async function uploadPrompt(phone) {
    let owner;
    try {
        owner = await findDashboardUploader(phone);
    } catch {
        return { type: 'text', text: 'We could not verify your upload access. Please try again shortly.' };
    }
    if (!owner) return { type: 'text', text: 'Farmer uploads require an active dashboard account. Please contact your administrator.' };
    return { type: 'text', text: 'Please Import excel file for onboarding ' + owner.role + ' leads' };
}

exports.uploadMenu = uploadMenu;
exports.uploadPrompt = uploadPrompt;
