'use strict';

const { findDashboardUploader } = require('../dashboardUploader');

const { chatbotText, isKannada } = require('./i18n');
const checkoutText = require('./checkoutText');

const titles = {
  vle: { en: 'VLE farmer upload', hi: 'VLE किसान अपलोड', te: 'VLE రైతు అప్‌లోడ్', kn: 'VLE ರೈತರ ಅಪ್‌ಲೋಡ್' },
  fpo: { en: 'FPO upload', hi: 'FPO अपलोड', te: 'FPO అప్‌లోడ్', kn: 'FPO ಅಪ್‌ಲೋಡ್' },
};
const importButton = /^services\/(en|hi|te|kn)\/import$/;
const vleActions = {
  en: [
    ['register', 'Add Farmer'],
    ['order', 'Farmer Order'],
    ['order-self', 'VLE Order'],
    ['farmers', 'View VLE Farmers'],
    ['voice', 'Voice Message'],
    ['text', 'Text Message'],
    ['excel', 'Excel Sheet Upload'],
    ['ai', 'AI Support'],
  ],
  hi: [
    ['register', 'किसान पंजीकरण'],
    ['order', 'किसान ऑर्डर जोड़ें'],
    ['order-self', 'VLE ऑर्डर'],
    ['farmers', 'मेरे किसान देखें'],
    ['voice', 'वॉइस संदेश'],
    ['text', 'टेक्स्ट संदेश'],
    ['excel', 'Excel शीट अपलोड'],
    ['ai', 'AI सहायता'],
  ],
  te: [
    ['register', 'రైతు నమోదు'],
    ['order', 'రైతు ఆర్డర్ జోడించండి'],
    ['order-self', 'VLE ఆర్డర్'],
    ['farmers', 'నా రైతులను చూడండి'],
    ['voice', 'వాయిస్ మెసేజ్'],
    ['text', 'టెక్స్ట్ మెసేజ్'],
    ['excel', 'Excel షీట్ అప్‌లోడ్'],
    ['ai', 'AI సహాయం'],
  ],
  kn: [
    ['register', 'ರೈತರ ನೋಂದಣಿ'],
    ['order', 'ರೈತರ ಆರ್ಡರ್ ಸೇರಿಸಿ'],
    ['order-self', 'VLE ಆರ್ಡರ್'],
    ['farmers', 'ನನ್ನ ರೈತರನ್ನು ನೋಡಿ'],
    ['voice', 'ಧ್ವನಿ ಸಂದೇಶ'],
    ['text', 'ಪಠ್ಯ ಸಂದೇಶ'],
    ['excel', 'Excel ಶೀಟ್ ಅಪ್‌ಲೋಡ್'],
    ['ai', 'AI ಸಹಾಯ'],
  ],
};
const fpoFarmerTitles = {
  en: 'View FPO Farmers',
  hi: 'FPO किसान देखें',
  te: 'FPO రైతులను చూడండి',
  kn: 'FPO ರೈತರನ್ನು ನೋಡಿ',
};
const menuLabels = {
  en: { button: 'Choose option', section: 'Farmer services', prompt: 'Choose a farmer service.' },
  hi: { button: 'विकल्प चुनें', section: 'किसान सेवाएँ', prompt: 'किसान सेवा चुनें।' },
  te: { button: 'ఎంపికను ఎంచుకోండి', section: 'రైతు సేవలు', prompt: 'రైతు సేవను ఎంచుకోండి.' },
  kn: { button: 'ಆಯ್ಕೆಮಾಡಿ', section: 'ರೈತ ಸೇವೆಗಳು', prompt: 'ರೈತ ಸೇವೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.' },
};

function actionsForRole(language, role) {
  const actions = vleActions[language] || vleActions.en;
  if (role !== 'fpo') return actions;
  return actions.map(([action, title]) => {
    if (action === 'farmers') return [action, fpoFarmerTitles[language] || fpoFarmerTitles.en];
    if (action === 'order-self') {
      const titlesByLanguage = { en: 'FPO Order', hi: 'FPO ऑर्डर', te: 'FPO ఆర్డర్', kn: 'FPO ಆರ್ಡರ್' };
      return [action, titlesByLanguage[language] || titlesByLanguage.en];
    }
    return [action, title];
  });
}

function farmerActionsList(response, language, role) {
  const labels = menuLabels[language] || menuLabels.en;
  return {
    ...response,
    type: 'interactive',
    interactive: {
      type: 'list',
      ...(response.interactive?.header ? { header: response.interactive.header } : {}),
      body: response.interactive?.body || { text: '' },
      ...(response.interactive?.footer ? { footer: response.interactive.footer } : {}),
      action: {
        button: labels.button,
        sections: [
          {
            title: labels.section,
            rows: actionsForRole(language, role).map(([action, title]) => ({
              id: `vle-services/${language}/${action}`,
              title,
              description: ['order', 'checkout'].includes(action) ? (checkoutText[language] || checkoutText.en)[action] : '',
            })),
          },
        ],
      },
    },
  };
}

function farmerServicesMenu(language, role, text) {
  const prompt = text || (menuLabels[language] || menuLabels.en).prompt;
  return farmerActionsList(
    { type: 'interactive', interactive: { type: 'list', body: { text: prompt } } },
    language,
    role,
  );
}

function replaceLegacyVleActionsMenu(response, currentNode, variables = {}) {
  if (
    !['@whatsapp/send-list-message', '@whatsapp/send-button-message'].includes(currentNode?.data?.key) ||
    currentNode.data.attributes?.variable !== 'vle_action' ||
    !['button', 'list'].includes(response?.interactive?.type)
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
  return farmerActionsList(response, language, role);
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
      return { response: farmerActionsList(response, language, role), role };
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
exports.farmerServicesMenu = farmerServicesMenu;
exports.replaceLegacyVleActionsMenu = replaceLegacyVleActionsMenu;
exports.uploadPrompt = uploadPrompt;
exports.getUploadRole = getUploadRole;
