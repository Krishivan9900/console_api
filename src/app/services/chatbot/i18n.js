"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.kannadaRoles = void 0;
exports.isKannada = isKannada;
exports.chatbotText = chatbotText;
/** Localize runtime replies that are not stored as message nodes. User data stays unchanged. */
function isKannada(variables = {}) {
    variables = variables || {};
    const user = variables.http_response?.user || {};
    const data = variables.http_response?.data?.data || variables.http_response?.data || {};
    const selected = variables.native_language ||
        variables.details?.native_language ||
        variables.primary_language ||
        user.native_language ||
        user.primary_language ||
        data.native_language ||
        data.primary_language;
    return ['kannada', 'kn', 'kan', 'ಕನ್ನಡ', 'ಕನ್ನಡದಲ್ಲಿ', 'कन्नड़', 'కన్నడ'].includes(String(selected || '')
        .trim()
        .toLowerCase());
}
exports.kannadaRoles = {
    farmer: 'ರೈತ',
    trader: 'ವ್ಯಾಪಾರಿ',
    fpo: 'FPO',
    vle: 'VLE',
    agricultural_transport_service: 'ಕೃಷಿ ಸಾರಿಗೆ ಸೇವೆ',
    micro_entrepreneur: 'ಕಿರು ಉದ್ಯಮಿ',
    agricultural_machinery_service_provider: 'ಕೃಷಿ ಯಂತ್ರ ಸೇವಾ ಪೂರೈಕೆದಾರ',
    agricultural_input_supplier: 'ಕೃಷಿ ಪರಿಕರ ಪೂರೈಕೆದಾರ',
    livestock_farmer: 'ಪಶುಪಾಲಕ',
};
const copy = {
    productsRelated: '"{search}"ಗೆ ನಿಖರವಾಗಿ ಹೊಂದುವ ಉತ್ಪನ್ನ ಸಿಗಲಿಲ್ಲ. ಈ ಸಂಬಂಧಿತ ಉತ್ಪನ್ನಗಳು ಉಪಯುಕ್ತವಾಗಬಹುದು. ವಿವರಗಳನ್ನು ನೋಡಲು ಮತ್ತು ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಲು ಉತ್ಪನ್ನಗಳ ಪಟ್ಟಿಯನ್ನು ತೆರೆಯಿರಿ.',
    uploadAccessFailed: 'ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ನಿಮಗಿರುವ ಅನುಮತಿಯನ್ನು ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    uploadAccountRequired: 'ರೈತರ ವಿವರಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಸಕ್ರಿಯ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಖಾತೆ ಅಗತ್ಯವಿದೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    uploadDenied: 'ರೈತರ ವಿವರಗಳನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಲು ಸಕ್ರಿಯ FPO ಅಥವಾ VLE ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಖಾತೆ ಅಗತ್ಯವಿದೆ. ನಿಮ್ಮ ನೋಂದಾಯಿತ WhatsApp ಸಂಖ್ಯೆಯಿಂದ ಕಡತವನ್ನು ಕಳುಹಿಸಿ.',
    uploadExpired: 'ಈ ದೃಢೀಕರಣದ ಅವಧಿ ಮುಗಿದಿದೆ. ದಯವಿಟ್ಟು ಕಡತವನ್ನು ಮತ್ತೆ ಕಳುಹಿಸಿ.',
    uploadConfirm: 'ನಿಮ್ಮ {role} ಖಾತೆಯ ಅಡಿಯಲ್ಲಿ “{filename}” ಕಡತದ {count} ಸಾಲುಗಳನ್ನು ಆಮದು ಮಾಡಬೇಕೇ? ಈ ಕಡತವನ್ನು ನೀವೇ ಕಳುಹಿಸಿದ್ದರೆ ಮಾತ್ರ 15 ನಿಮಿಷಗಳೊಳಗೆ ದೃಢೀಕರಿಸಿ.',
    uploadConfirmButton: 'ದೃಢೀಕರಿಸಿ',
    uploadPrompt: '{role} ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
    vleUploadGuidance: 'VLE ರೈತರ ಅಪ್‌ಲೋಡ್. ಪ್ರತಿ ರೈತರಿಗೆ ಒಂದು ಸಾಲು ಬಳಸಿ ಮತ್ತು role ಮೌಲ್ಯವನ್ನು farmer ಎಂದೇ ಇರಿಸಿ. ಕೆಳಗಿನ ಮಾದರಿಯಲ್ಲಿನ ಉದಾಹರಣೆಗಳನ್ನು ನಿಮ್ಮ ವಿವರಗಳಿಂದ ಬದಲಿಸಿ. ಎಲ್ಲಾ ಆರು ಕಾಲಮ್ ಹೆಸರುಗಳನ್ನು ಹಾಗೆಯೇ ಉಳಿಸಿ, name ಮತ್ತು state ತುಂಬಿ, ಕಡತವನ್ನು ಇಲ್ಲಿ ಕಳುಹಿಸಿ. ಉಳಿಸಲು ದೃಢೀಕರಿಸಿ ಬಟನ್ ಒತ್ತಿ.',
    fpoUploadGuidance: 'FPO ಅಪ್‌ಲೋಡ್. ಪ್ರತಿ ವ್ಯಕ್ತಿಗೆ ಒಂದು ಸಾಲು ಬಳಸಿ ಮತ್ತು ಅವರ role ತುಂಬಿ. ಕೆಳಗಿನ ಮಾದರಿಯಲ್ಲಿನ ಉದಾಹರಣೆಗಳನ್ನು ನಿಮ್ಮ ವಿವರಗಳಿಂದ ಬದಲಿಸಿ. ಎಲ್ಲಾ ಆರು ಕಾಲಮ್ ಹೆಸರುಗಳನ್ನು ಹಾಗೆಯೇ ಉಳಿಸಿ, name ಮತ್ತು state ತುಂಬಿ, ಕಡತವನ್ನು ಇಲ್ಲಿ ಕಳುಹಿಸಿ. ಉಳಿಸಲು ದೃಢೀಕರಿಸಿ ಬಟನ್ ಒತ್ತಿ.',

    orderSummary: '🛒 *ಆರ್ಡರ್ ವಿವರಗಳು*',
    orderTotal: 'ಒಟ್ಟು',
    orderConfirmed: 'ನಿಮ್ಮ ಆರ್ಡರ್ ಯಶಸ್ವಿಯಾಗಿ ದಾಖಲಾಗಿದೆ. ಆರ್ಡರ್ ಸಂಖ್ಯೆ: {orderId}',
    PRODUCT_NOT_FOUND: 'ಒಂದು ಅಥವಾ ಹೆಚ್ಚಿನ ಉತ್ಪನ್ನಗಳು ಈಗ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಉತ್ಪನ್ನಗಳ ಪಟ್ಟಿಯನ್ನು ಮತ್ತೆ ತೆರೆದು ಆರ್ಡರ್ ಮಾಡಿ.',
    CUSTOMER_NOT_FOUND: 'ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ನೋಂದಣಿಯನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ.',
    FPO_NOT_MAPPED: 'ನಿಮ್ಮ ಖಾತೆಯನ್ನು FPO ಸಂಖ್ಯೆಗೆ ಜೋಡಿಸಲಾಗಿಲ್ಲ. ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು ನೋಂದಣಿ ಪೂರ್ಣಗೊಳಿಸಲು ದಯವಿಟ್ಟು ಸಹಾಯ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    FPO_NOT_FOUND: 'ನಿಮ್ಮ ಖಾತೆಗೆ ಜೋಡಿಸಲಾದ FPO ಸಂಪರ್ಕ ಸಿಗಲಿಲ್ಲ. ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು ದಯವಿಟ್ಟು ಸಹಾಯ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    CUSTOMER_ROLE_MISSING: 'ನಿಮ್ಮ ನೋಂದಣಿ ಪೂರ್ಣಗೊಂಡಿಲ್ಲ. ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು ದಯವಿಟ್ಟು ಸಹಾಯ ಕೇಂದ್ರವನ್ನು ಸಂಪರ್ಕಿಸಿ.',
    importProcessFailed: 'ಈ Excel ಕಡತವನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸಂಪರ್ಕಗಳ ಆಮದು ಮಾದರಿಯನ್ನು ಬಳಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    importRetry: 'ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಅಥವಾ CSV ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ. ಸೇವೆಯನ್ನು ಆಯ್ಕೆಮಾಡಲು menu ಎಂದು ಕಳುಹಿಸಿ.',
    unavailable: 'ಸೇವೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    timeout: 'ಸೇವೆಯಿಂದ ಪ್ರತಿಕ್ರಿಯೆ ಬರಲು ಹೆಚ್ಚು ಸಮಯ ಹಿಡಿಯುತ್ತಿದೆ. ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    stepFailed: 'ಈ ಹಂತವನ್ನು ಪೂರ್ಣಗೊಳಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    conversationFailed: 'ಈ ಸಂಭಾಷಣೆಯನ್ನು ಮುಂದುವರಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    gstInvalid: 'GST ಸಂಖ್ಯೆ ಸರಿಯಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಸರಿಯಾದ GST ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
    catalogUnavailable: 'ಉತ್ಪನ್ನಗಳು ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    productView: 'ಈ ಉತ್ಪನ್ನವನ್ನು ನೋಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ.',
    productsMissing: '"{search}"ಗೆ ಹೊಂದುವ ಉತ್ಪನ್ನಗಳು ಸಿಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಬೇರೊಂದು ಉತ್ಪನ್ನದ ಹೆಸರನ್ನು ನಮೂದಿಸಿ ಅಥವಾ ಹಿಂದಿರುಗಲು menu ಎಂದು ಕಳುಹಿಸಿ.',
    productsFound: '"{search}"ಗಾಗಿ ಹೊಂದುವ ಮತ್ತು ಸಂಬಂಧಿತ {count} ಉತ್ಪನ್ನಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತಿದೆ. ಆಯ್ಕೆಮಾಡಲು ಉತ್ಪನ್ನಗಳ ಪಟ್ಟಿಯನ್ನು ತೆರೆಯಿರಿ.',
    resultsFor: '"{search}" ಹುಡುಕಾಟದ ಫಲಿತಾಂಶಗಳು',
    matching: 'ಹೊಂದುವ ಉತ್ಪನ್ನಗಳು',
    recommended: 'ಸಂಬಂಧಿತ ಸಲಹೆಗಳು',
    importProgress: 'ಸಂಪರ್ಕಗಳ ಆಮದು: {percent}% ಪ್ರಕ್ರಿಯೆ ಪೂರ್ಣಗೊಂಡಿದೆ.',
    audioTranscriptEmpty: 'ಆಡಿಯೊದಲ್ಲಿ ಸ್ಪಷ್ಟವಾದ ಮಾತು ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಕಳುಹಿಸಿ ಅಥವಾ ನಿಮ್ಮ ಉತ್ತರವನ್ನು ಟೈಪ್ ಮಾಡಿ.',
    importStored: '{total} ಸಂಪರ್ಕಗಳಲ್ಲಿ {count} ಸಂಪರ್ಕಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ.',
    importNoneYet: 'ಇನ್ನೂ ಯಾವುದೇ ಸಂಪರ್ಕಗಳನ್ನು ಉಳಿಸಲಾಗಿಲ್ಲ.',
    importRowsFailed: '{count} ಸಾಲುಗಳನ್ನು ಆಮದು ಮಾಡಲಾಗಲಿಲ್ಲ.',
    importRole: '{count} {role} ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲಾಗಿದೆ.',
    importComplete: 'ಸಂಪರ್ಕಗಳ ಆಮದು ಪೂರ್ಣಗೊಂಡಿದೆ: 100%.',
    importPartial: 'ಸಂಪರ್ಕಗಳ ಆಮದು ಪ್ರಕ್ರಿಯೆ 100% ಮುಗಿದಿದೆ. ಕೆಲವು ಸಾಲುಗಳಲ್ಲಿ ದೋಷಗಳಿವೆ.',
    importNone: 'ಯಾವುದೇ ಸಂಪರ್ಕಗಳನ್ನು ಆಮದು ಮಾಡಲಾಗಿಲ್ಲ.',
    importCorrect: 'ದಯವಿಟ್ಟು ವಿಫಲವಾದ ಸಾಲುಗಳನ್ನು ಮಾತ್ರ ಸರಿಪಡಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    importRejected: 'ನೋಂದಣಿ ಸೇವೆಯು ಕೆಲವು ಸಾಲುಗಳನ್ನು ಸ್ವೀಕರಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಅಪ್‌ಲೋಡ್ ಮಾಡುವ ಮೊದಲು ಆಮದು ಕಾರ್ಯದ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
    importRow: 'ಸಾಲು {row}',
    noPhone: ' (ಫೋನ್ ಸಂಖ್ಯೆ ಇಲ್ಲ)',
    importFailed: 'ಈ Excel ಆಮದನ್ನು ಪೂರ್ಣಗೊಳಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಅಪ್‌ಲೋಡ್ ಮಾಡುವ ಮೊದಲು ಆಮದು ಕಾರ್ಯದ ಫಲಿತಾಂಶಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
    importFormat: 'ದಯವಿಟ್ಟು ಮಾದರಿಯಲ್ಲಿರುವ ಸ್ವರೂಪದಲ್ಲೇ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ. ಕಾಲಮ್ ಹೆಸರುಗಳನ್ನು name, phone, role, village, state, district ಎಂದೇ ಉಳಿಸಿ. name, role ಮತ್ತು state ಕಡ್ಡಾಯವಾಗಿವೆ.',
};
function chatbotText(variables, key, fallback, values = {}) {
    if (!isKannada(variables))
        return fallback;
    return copy[key].replace(/\{(\w+)\}/g, (match, name) => (values[name] === undefined ? match : String(values[name])));
}
