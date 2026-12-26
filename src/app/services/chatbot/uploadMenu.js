'use strict';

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
const fpoFarmerTitles = {
  en: 'View FPO Farmers',
  hi: 'FPO किसान देखें',
  te: 'FPO రైతులను చూడండి',
  kn: 'FPO ರೈತರನ್ನು ನೋಡಿ',
};

function actionsForRole(language, role) {
  const actions = vleActions[language] || vleActions.en;
  if (role !== 'fpo') return actions;
  return actions.map(([action, title]) =>
    action === 'farmers' ? [action, fpoFarmerTitles[language] || fpoFarmerTitles.en] : [action, title],
  );
}

function replaceLegacyVleActionsMenu(response, currentNode, variables = {}) {
  if (
    !['@whatsapp/send-list-message', '@whatsapp/send-button-message'].includes(currentNode?.data?.key) ||
    currentNode.data.attributes?.variable !== 'vle_action'
  )
    return response;

  const languageFromTitle = /\((en|hi|te|kn)\)$/.exec(currentNode.data.title || '')?.[1];
  const languageFromVariables = String(
    variables.service_language || variables.native_language || variables.primary_language || '',
  )
    .trim()
    .toLowerCase();
  const language =
    languageFromTitle ||
    currentNode.data.locale ||
    (/^(hi|hindi|हिंदी)$/.test(languageFromVariables)
      ? 'hi'
      : /^(te|telugu|తెలుగు)$/.test(languageFromVariables)
        ? 'te'
        : /^(kn|kannada|ಕನ್ನಡ)$/.test(languageFromVariables)
          ? 'kn'
          : 'en');
  const role = String(variables.dashboard_role || '')
    .trim()
    .toLowerCase();
  const actions = actionsForRole(language, role);
  if (response.interactive?.type === 'button') {
    const titlesByAction = new Map(actions);
    for (const button of response.interactive.action?.buttons || []) {
      const action = /^vle-services\/(?:en|hi|te|kn)\/(register|order|farmers)$/.exec(button.reply?.id)?.[1];
      if (action && titlesByAction.has(action)) button.reply.title = titlesByAction.get(action);
    }
    return response;
  }
  if (response.interactive?.type !== 'list') return response;
  const rows = response.interactive.action?.sections?.flatMap((section) => section.rows || []) || [];
  const findRow = (action, matchesTitle) =>
    rows.find((row) => row.id?.endsWith(`/${action}`)) ||
    rows.find((row) => matchesTitle(String(row.title || '').toLowerCase()));
  const registerRow = findRow('register', (title) => /^(register farmer|add farmer)$/.test(title));
  const farmersRow = findRow('farmers', (title) => title.includes('view') && title.includes('farmer'));
  const orderRow = findRow('order', (title) => title.includes('order'));
  const replyId = (row, action) => row?.id || `vle-services/${language}/${action}`;
  const [registerTitle, orderTitle, farmersTitle] = actions.map(([, title]) => title);

  return {
    type: 'interactive',
    interactive: {
      type: 'button',
      ...(response.interactive.header ? { header: response.interactive.header } : {}),
      body: response.interactive.body || { text: '' },
      ...(response.interactive.footer ? { footer: response.interactive.footer } : {}),
      action: {
        buttons: [
          { type: 'reply', reply: { id: replyId(registerRow, 'register'), title: registerTitle } },
          { type: 'reply', reply: { id: replyId(orderRow, 'order'), title: orderTitle } },
          { type: 'reply', reply: { id: replyId(farmersRow, 'farmers'), title: farmersTitle } },
        ],
      },
    },
  };
}

async function getUploadRole(phone) {
  const owner = await findDashboardUploader(phone);
  return owner?.role || null;
}

// Keep the published reply IDs so older WhatsApp messages still work.
// Only change the response built for this sender, never the shared bot nodes.
async function uploadMenu(response, phone, verifiedRole = null) {
  const buttons = response.interactive?.action?.buttons;
  if (!buttons?.some((b) => importButton.test(b.reply?.id))) return { response, role: null };
  let owner;
  try {
    owner = await findDashboardUploader(phone);
  } catch {
    // A dashboard outage must not prevent ordering or using AI services.
    console.error('Unable to look up dashboard role for the WhatsApp services menu');
  }
  const role = owner?.role || (['vle', 'fpo'].includes(verifiedRole) ? verifiedRole : null);
  if (role === 'vle' || role === 'fpo') {
    const language = buttons.map((button) => importButton.exec(button.reply?.id)?.[1]).find(Boolean);
    if (language && vleActions[language]) {
      response.interactive.action.buttons = actionsForRole(language, role).map(([action, title]) => ({
        type: 'reply',
        reply: { id: `vle-services/${language}/${action}`, title },
      }));
      return { response, role };
    }
  }
  response.interactive.action.buttons = buttons.filter((button) => {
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
    return {
      type: 'text',
      text: chatbotText(
        variables,
        'uploadAccessFailed',
        'We could not verify your upload access. Please try again shortly.',
      ),
    };
  }
  if (!owner)
    return {
      type: 'text',
      text: chatbotText(
        variables,
        'uploadAccountRequired',
        'Farmer uploads require an active dashboard account. Please contact your administrator.',
      ),
    };
  return {
    type: 'text',
    text: chatbotText(variables, 'uploadPrompt', 'Please Import excel file for onboarding ' + owner.role + ' leads', {
      role: owner.role.toUpperCase(),
    }),
    ...(isKannada(variables) ? { leadImportTemplateRole: owner.role, nativeLanguage: 'kannada' } : {}),
  };
}

exports.uploadMenu = uploadMenu;
exports.replaceLegacyVleActionsMenu = replaceLegacyVleActionsMenu;
exports.uploadPrompt = uploadPrompt;
exports.getUploadRole = getUploadRole;
