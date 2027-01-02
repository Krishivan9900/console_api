'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
exports.executeNode = exports.endSession = void 0;
const i18n_1 = require('../i18n');
const axios_1 = __importDefault(require('axios'));
const { randomUUID } = require('node:crypto');
const chatSession_model_1 = __importDefault(require('../../../models/chatSession.model.js'));
const utils_1 = require('../../../../utils.js');
const utils_2 = require('../../../../utils.js');
const message_service_1 = __importDefault(require('../../message.service.js'));
const productSearch_1 = require('./productSearch');
const contact_model_1 = __importDefault(require('../../../models/contact.model.js'));
const contactTagRelation_model_1 = __importDefault(require('../../../models/contactTagRelation.model.js'));
const condition_logic_1 = require('./condition.logic');
const DEFAULT_FARMER_API_BASE_URL = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
const DEFAULT_FARMER_ORDER_FLOW_ID = '1715690416659313';
const endSession = async (sessionId) => {
  await chatSession_model_1.default.update(sessionId, {
    active: false,
    current_node_id: null,
    completed_at: new Date(),
  });
};
exports.endSession = endSession;
const executeNode = async ({ bot, session, currentNode }) => {
  if (!currentNode) return null;
  const data = currentNode.data;
  const key = data?.key;
  console.log('EXECUTING NODE:', key, data?.title, session?.id);
  if (key === '@whatsapp/send-business-flow') {
    const variablesBeforeForm = session.variables || {};
    const selectedLanguage = String(
      data.attributes?.language ||
        variablesBeforeForm.native_language ||
        variablesBeforeForm.primary_language ||
        variablesBeforeForm.farmer_language ||
        'en',
    )
      .trim()
      .toLowerCase();
    const language = /^(te|telugu|తెలుగు)$/.test(selectedLanguage)
      ? 'te'
      : /^(hi|hindi|हिंदी)$/.test(selectedLanguage)
        ? 'hi'
        : /^(kn|kannada|ಕನ್ನಡ)$/.test(selectedLanguage)
          ? 'kn'
          : 'en';
    const isOrderForm = data.attributes?.isOrderForm === true;
    const configKey = isOrderForm ? 'WHATSAPP_VLE_FARMER_ORDER_FLOW_ID' : 'WHATSAPP_VLE_FARMER_REGISTRATION_FLOW_ID';
    const localizedFlowId = process.env[`${configKey}_${language.toUpperCase()}`]?.trim();
    const flowId =
      localizedFlowId ||
      (language === 'en'
        ? process.env[configKey]?.trim() || (isOrderForm ? DEFAULT_FARMER_ORDER_FLOW_ID : undefined)
        : undefined);
    if (!flowId) {
      console.error(
        `WhatsApp farmer ${isOrderForm ? 'order' : 'registration'} Flow ID is not configured for language:`,
        language,
      );
      const unavailable = {
        en: {
          order: 'Farmer orders are temporarily unavailable. Please try again later.',
          registration: 'Farmer registration is temporarily unavailable. Please try again later.',
        },
        hi: {
          order: 'किसान ऑर्डर अभी उपलब्ध नहीं हैं। कृपया बाद में फिर कोशिश करें।',
          registration: 'किसान पंजीकरण अभी उपलब्ध नहीं है। कृपया बाद में फिर कोशिश करें।',
        },
        te: {
          order: 'రైతు ఆర్డర్లు ప్రస్తుతం అందుబాటులో లేవు. దయచేసి తర్వాత మళ్లీ ప్రయత్నించండి.',
          registration: 'రైతు నమోదు ప్రస్తుతం అందుబాటులో లేదు. దయచేసి తర్వాత మళ్లీ ప్రయత్నించండి.',
        },
        kn: {
          order: 'ರೈತರ ಆರ್ಡರ್‌ಗಳು ಈಗ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
          registration: 'ರೈತರ ನೋಂದಣಿ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
        },
      };
      return {
        type: 'text',
        text: unavailable[language][isOrderForm ? 'order' : 'registration'],
      };
    }
    const flowToken = randomUUID();
    const variables = {
      ...(session.variables || {}),
      farmer_registration_flow_token: flowToken,
    };
    await chatSession_model_1.default.update(session.id, { variables });
    const headerText = isOrderForm
      ? { en: 'Farmer Order', hi: 'किसान ऑर्डर', te: 'రైతు ఆర్డర్', kn: 'ರೈತರ ಆರ್ಡರ್' }[language]
      : language === 'kn'
        ? 'ರೈತರ ನೋಂದಣಿ'
        : language === 'te'
          ? 'రైతు నమోదు'
          : language === 'hi'
            ? 'किसान पंजीकरण'
            : 'Farmer Registration';
    const vleOrder = isOrderForm && variables.standalone_farmer_order_mode === 'self' && variables.dashboard_role === 'vle';
    const bodyText = vleOrder
      ? {
          en: 'Enter the product and optional farmer mobile number. Delivery is limited to your registered VLE state.',
          hi: 'उत्पाद दर्ज करें। किसान का मोबाइल नंबर वैकल्पिक है। डिलीवरी केवल आपके वीएलई पंजीकरण वाले राज्य में होगी।',
          te: 'ఉత్పత్తి వివరాలు నమోదు చేయండి. రైతు మొబైల్ నంబర్ ఐచ్ఛికం. మీ VLE నమోదైన రాష్ట్రంలో మాత్రమే డెలివరీ జరుగుతుంది.',
          kn: 'ಉತ್ಪನ್ನವನ್ನು ನಮೂದಿಸಿ. ರೈತರ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಐಚ್ಛಿಕ. ನಿಮ್ಮ VLE ನೋಂದಣಿಯಾದ ರಾಜ್ಯದಲ್ಲಿ ಮಾತ್ರ ವಿತರಣೆ ಮಾಡಲಾಗುತ್ತದೆ.',
        }[language]
      : isOrderForm
      ? {
          en: 'Enter the farmer mobile number and product to save an order.',
          hi: 'ऑर्डर सहेजने के लिए किसान का मोबाइल नंबर और उत्पाद दर्ज करें।',
          te: 'ఆర్డర్‌ను సేవ్ చేయడానికి రైతు మొబైల్ నంబర్ మరియు ఉత్పత్తిని నమోదు చేయండి.',
          kn: 'ಆರ್ಡರ್ ಉಳಿಸಲು ರೈತರ ಮೊಬೈಲ್ ಸಂಖ್ಯೆ ಮತ್ತು ಉತ್ಪನ್ನವನ್ನು ನಮೂದಿಸಿ.',
        }[language]
      : language === 'kn'
        ? 'ರೈತರ ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ ಮತ್ತು ಫಾರ್ಮ್ ಸಲ್ಲಿಸಿ.'
        : language === 'te'
          ? 'రైతు వివరాలను నమోదు చేసి ఫారమ్‌ను సమర్పించండి.'
          : language === 'hi'
            ? 'किसान का विवरण दर्ज करें और फॉर्म जमा करें।'
            : 'Enter the farmer details and submit the form.';
    const ctaText =
      language === 'kn' ? 'ಫಾರ್ಮ್ ತೆರೆಯಿರಿ' : language === 'te' ? 'ఫారమ్ తెరవండి' : language === 'hi' ? 'फॉर्म खोलें' : 'Open form';
    return {
      type: 'interactive',
      interactive: {
        type: 'flow',
        header: { type: 'text', text: headerText },
        body: { text: bodyText },
        action: {
          name: 'flow',
          parameters: {
            flow_message_version: '3',
            flow_token: flowToken,
            flow_id: flowId,
            flow_cta: ctaText,
            flow_action: 'navigate',
            flow_action_payload: isOrderForm ? { screen: 'FARMER_ORDER' } : { screen: 'FARMER_REGISTRATION' },
          },
        },
      },
    };
  }
  /**
   * HTTP Node
   */
  if (key === '@http/http-request') {
    let optionalFpoPincode = false;
    try {
      let requestUrl = data?.attributes?.url || '';
      requestUrl = requestUrl.replace(/\{\{([^}]+)\}\}/g, (_match, variable) =>
        encodeURIComponent((0, utils_2.replaceVariables)(`{{${variable}}}`, session.variables || {})),
      );
      const farmerApiBaseUrl = (process.env.FARMER_SERVICE_BASE_URL || DEFAULT_FARMER_API_BASE_URL).replace(/\/+$/, '');
      if (requestUrl.startsWith(DEFAULT_FARMER_API_BASE_URL)) {
        requestUrl = `${farmerApiBaseUrl}${requestUrl.slice(DEFAULT_FARMER_API_BASE_URL.length)}`;
      }
      const requestMethod = String(data?.attributes?.method || 'GET').toUpperCase();
      const farmerApiUrl = new URL(farmerApiBaseUrl);
      const parsedRequestUrl = new URL(requestUrl);
      const farmerApiPath = farmerApiUrl.pathname.replace(/\/+$/, '');
      let farmerRequestPath = parsedRequestUrl.pathname.slice(farmerApiPath.length) || '/';
      const isFarmerApiRequest =
        parsedRequestUrl.origin === farmerApiUrl.origin &&
        (!farmerApiPath ||
          parsedRequestUrl.pathname === farmerApiPath ||
          parsedRequestUrl.pathname.startsWith(`${farmerApiPath}/`));
      const isFarmerServiceRequest =
        isFarmerApiRequest && /^\/api\/(?:vle|fpo)\/farmers(?:\/|$)/.test(farmerRequestPath);
      const isFpo = String(session.variables?.dashboard_role || '').trim().toLowerCase() === 'fpo';
      // Installed flows share their HTTP nodes with VLEs. Resolve the path only
      // on the configured service, without changing its origin or pagination.
      if (isFarmerServiceRequest && isFpo) {
        farmerRequestPath = farmerRequestPath.replace(/^\/api\/vle\/farmers/, '/api/fpo/farmers');
        if (requestMethod === 'POST' && /^\/api\/fpo\/farmers\/[^/]*\/requirements\/?$/.test(farmerRequestPath)) {
          const mobile = String(session.variables?.farmer_mobile || '');
          if (!/^[6-9]\d{9}$/.test(mobile)) throw new Error('A valid farmer mobile is required for FPO requirements.');
          farmerRequestPath = '/api/fpo/farmers/' + mobile + '/requirements';
        }
        parsedRequestUrl.pathname = farmerApiPath + farmerRequestPath;
        requestUrl = parsedRequestUrl.toString();
      }
      optionalFpoPincode = isFpo && requestMethod === 'GET' &&
        /\/search-pincode\/\d{6}\/?$/.test(parsedRequestUrl.pathname) &&
        data?.attributes?.url?.includes('{{farmer_pincode}}');
      let requestBody = data?.attributes?.body;
      let requestHeaders = data?.attributes?.headers || {};
      let requestParams = data?.attributes?.params || {};
      // Parse body
      if (typeof requestBody === 'string') {
        try {
          requestBody = JSON.parse(requestBody);
        } catch {
          // Keep as raw string
        }
      }
      // Parse headers
      if (typeof requestHeaders === 'string') {
        try {
          requestHeaders = JSON.parse(requestHeaders);
        } catch {
          requestHeaders = {};
        }
      }
      // Parse params
      if (typeof requestParams === 'string') {
        try {
          requestParams = JSON.parse(requestParams);
        } catch {
          requestParams = {};
        }
      }
      // Replace variables
      requestBody = (0, utils_2.replaceVariables)(requestBody, session.variables || {});
      if (
        isFarmerServiceRequest &&
        requestMethod === 'POST' &&
        /^\/api\/(?:fpo|vle)\/farmers\/?$/.test(farmerRequestPath) &&
        requestBody &&
        typeof requestBody === 'object' &&
        !Array.isArray(requestBody)
      ) {
        const variables = session.variables || {};
        // Published templates can predate these fields. Bind them to the submitted farmer.
        const sameFarmer = variables.farmer_mobile && requestBody.mobile === variables.farmer_mobile;
        if (sameFarmer &&
            /^[1-9]\d{5}$/.test(variables.farmer_pincode)) {
          requestBody = { ...requestBody, pincode: variables.farmer_pincode };
        }
        if (sameFarmer && ['Male', 'Female', 'Other'].includes(variables.farmer_gender)) {
          requestBody = { ...requestBody, gender: variables.farmer_gender };
        } else {
          delete requestBody.gender;
        }
        if (sameFarmer && Number.isFinite(variables.farmer_total_land) && variables.farmer_total_land >= 0) {
          requestBody = { ...requestBody, total_land: variables.farmer_total_land };
        } else {
          delete requestBody.total_land;
        }
        if (farmerRequestPath.startsWith('/api/fpo/')) {
          const lookup = variables.http_response?.success === true ? variables.http_response.data : null;
          requestBody = {
            ...requestBody,
            district: variables.district || lookup?.District || '',
            mandal: variables.mandal || lookup?.Mandal || lookup?.Talukka || '',
            village: variables.village || lookup?.Village || '',
          };
        }
      }
      const isFarmerOrderRequest =
        /\/api\/vle\/farmers\/orders\/?$/.test(requestUrl) &&
        String(data?.attributes?.method || 'GET').toUpperCase() === 'POST';
      if (isFarmerOrderRequest && requestBody && typeof requestBody === 'object' && !Array.isArray(requestBody)) {
        requestBody = {
          mobile: requestBody.mobile,
          product: requestBody.product,
        };
      }
      if (
        /\/api\/(?:vle|fpo)\/farmers\/[^/]+\/requirements(?:\?.*)?$/.test(requestUrl) &&
        requestBody &&
        typeof requestBody === 'object' &&
        Array.isArray(requestBody.requirements)
      ) {
        requestBody = {
          ...requestBody,
          requirements: requestBody.requirements.map((requirement) => {
            const normalized = { ...requirement };
            for (const field of ['product_name', 'quantity', 'unit', 'description']) {
              const value = normalized[field];
              if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) {
                delete normalized[field];
              }
            }
            if (typeof normalized.quantity === 'string' && normalized.quantity.trim()) {
              const quantity = Number(normalized.quantity);
              if (Number.isFinite(quantity)) normalized.quantity = quantity;
            }
            return normalized;
          }),
        };
      }
      // Krishivan's lookup accepts national numbers, while WhatsApp sends 91-prefixed IDs.
      // Keep the session phone unchanged for WhatsApp replies and registration attribution.
      if (
        /\/farmer-function\/check-user\/?(?:\?.*)?$/.test(data?.attributes?.url || '') &&
        requestBody &&
        typeof requestBody === 'object' &&
        !Array.isArray(requestBody) &&
        requestBody.mobile_number != null
      ) {
        requestBody = {
          ...requestBody,
          mobile_number: (0, utils_2.normalizeRegistrationPhoneNumber)(requestBody.mobile_number),
        };
      }
      requestHeaders = (0, utils_2.replaceVariables)(requestHeaders, session.variables || {});
      requestParams = (0, utils_2.replaceVariables)(requestParams, session.variables || {});
      if (Array.isArray(requestParams)) {
        requestParams = requestParams.reduce((acc, item) => {
          if (item && typeof item.key === 'string' && item.key.trim()) {
            acc[item.key] = item.value;
          }
          return acc;
        }, {});
      }
      /**
       * Convert
       * [
       *   { key: "Content-Type", value: "application/json" }
       * ]
       *
       * =>
       *
       * {
       *   "Content-Type":"application/json"
       * }
       */
      if (Array.isArray(requestHeaders)) {
        requestHeaders = requestHeaders.reduce((acc, item) => {
          if (item && typeof item.key === 'string' && item.key.trim()) {
            acc[item.key] = item.value;
          }
          return acc;
        }, {});
      }
      if (isFarmerServiceRequest) {
        const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
        const whatsappSender = session.variables?.phone_number || session.phone_number;
        if (!internalApiKey) throw new Error('KRISHIVAN_INTERNAL_API_KEY must be configured for farmer requests.');
        if (!whatsappSender) throw new Error('Verified WhatsApp sender is missing for farmer request.');
        requestHeaders = {
          ...requestHeaders,
          'Content-Type': 'application/json',
          'X-Internal-Api-Key': internalApiKey,
          'X-WhatsApp-Sender': whatsappSender,
        };
        if (String(data?.attributes?.method || 'GET').toUpperCase() === 'POST') {
          const messageId = session.variables?.whatsapp_message_id;
          if (!messageId) throw new Error('WhatsApp message ID is required for farmer changes.');
          const operation = /\/orders\/?$/.test(requestUrl)
            ? 'order'
            : /\/requirements\/?$/.test(farmerRequestPath)
              ? (isFpo ? 'requirement' : 'requirements')
              : 'register';
          requestHeaders['Idempotency-Key'] = `${messageId}:${operation}`;
        }
      }
      console.log('HTTP REQUEST');
      console.log({
        method: data?.attributes?.method || 'GET',
        url: isFarmerServiceRequest
          ? requestUrl.replace(/(\/api\/(?:vle|fpo)\/farmers)\/[^/]+\/requirements.*$/, '$1/:farmer/requirements')
          : requestUrl,
        headers: Object.fromEntries(
          Object.entries(requestHeaders).map(([name, value]) => [
            name,
            /^(x-internal-api-key|x-whatsapp-sender|idempotency-key|authorization)$/i.test(name) ? '[REDACTED]' : value,
          ]),
        ),
        params: requestParams,
        body: isFarmerServiceRequest ? '[REDACTED]' : requestBody,
      });
      const response = await (0, axios_1.default)({
        method: data?.attributes?.method || 'GET',
        url: requestUrl,
        headers: requestHeaders,
        params: requestParams,
        data: requestBody,
        timeout: 30000,
        validateStatus: () => true,
      });
      console.log('HTTP STATUS:', response.status);
      console.log('HTTP RESPONSE:', isFarmerServiceRequest ? '[REDACTED]' : response.data);
      // Validation endpoints can return useful JSON with a 4xx response. Flows must
      // explicitly opt in and check the response before continuing registration.
      const continueOnClientError =
        data?.attributes?.continueOnHttpError === true &&
        response.status >= 400 &&
        response.status < 500 &&
        response.data &&
        typeof response.data === 'object';
      if (response.status >= 400 && !continueOnClientError) {
        throw Object.assign(new Error(`Request failed with status ${response.status}`), { response });
      }
      const responseMessage = [
        response.data?.message,
        response.data?.data?.message,
        response.data?.error?.message,
        response.data?.error,
      ].find((message) => typeof message === 'string' && message.trim());
      // Pincode lookup API handling
      const pincodeLookupUrl =
        /\/search-pincode\/?\d{6}(?:\?.*)?$/.test(requestUrl) &&
        String(data?.attributes?.method || 'GET').toUpperCase() === 'GET';
      const farmerListUrl =
        isFarmerServiceRequest &&
        /^\/api\/(?:vle|fpo)\/farmers\/?$/.test(farmerRequestPath) &&
        String(data?.attributes?.method || 'GET').toUpperCase() === 'GET';
      const farmerRegistrationUrl =
        isFarmerServiceRequest &&
        /^\/api\/(?:vle|fpo)\/farmers\/?$/.test(farmerRequestPath) &&
        String(data?.attributes?.method || 'GET').toUpperCase() === 'POST';
      const farmerAlreadyRegistered = response.data?.data?.registration_status === 'already_registered';
      const farmerRegistrationFailed =
        farmerRegistrationUrl && response.data?.success !== true && !farmerAlreadyRegistered;
      if (
        farmerRegistrationUrl &&
        response.status >= 200 &&
        response.status < 300 &&
        response.data?.success === true &&
        !farmerAlreadyRegistered
      ) {
        const farmerMobile = String(session.variables?.farmer_mobile || '');
        const phoneNumberId = session.phoneNumberId;
        console.log('[FarmerWelcome] Registration successful:', {
          sessionId: session.id,
          farmerName: String(session.variables?.farmer_name || 'Farmer').trim() || 'Farmer',
          farmerMobile,
          phoneNumberId,
          templateId: '4261358957440459',
        });
        if (/^[6-9]\d{9}$/.test(farmerMobile) && phoneNumberId) {
          const farmerName = String(session.variables?.farmer_name || 'Farmer').trim() || 'Farmer';
          const recipient = `91${farmerMobile}`;
          console.log('[FarmerWelcome] Sending welcome template:', {
            recipient,
            templateId: '4261358957440459',
            templateVariableName: farmerName,
          });
          try {
            const greeting = await message_service_1.default.sendChatBotMessage(
              phoneNumberId,
              recipient,
              {
                type: 'template',
                template: { template_id: '4261358957440459' },
                templateVariables: { 1: farmerName, name: farmerName },
                logContext: 'farmer-registration-greeting',
              },
            );
            if (!greeting) {
              console.error('[FarmerWelcome] Meta did not accept the welcome template:', {
                recipient,
                templateId: '4261358957440459',
              });
            } else {
              console.log('[FarmerWelcome] Welcome template accepted by Meta:', {
                recipient,
                templateId: '4261358957440459',
                wamid: greeting?.messages?.[0]?.id || null,
              });
            }
          } catch (error) {
            console.error(
              '[FarmerWelcome] Welcome template delivery failed:',
              {
                error: error instanceof Error ? error.name : 'UnknownError',
                recipient,
                templateId: '4261358957440459',
                details: error?.details || error?.response?.data || null,
              },
            );
          }
        } else {
          console.error(
            '[FarmerWelcome] Welcome template skipped:', {
              reason: 'Invalid farmer mobile or missing WhatsApp phone number ID',
              farmerMobile,
              phoneNumberId: phoneNumberId || null,
              templateId: '4261358957440459',
            },
          );
        }
      }
      const listData = response.data?.data;
      const farmers = Array.isArray(listData)
        ? listData
        : Array.isArray(listData?.farmers)
          ? listData.farmers
          : Array.isArray(listData?.items)
            ? listData.items
            : Array.isArray(response.data?.farmers)
              ? response.data.farmers
              : null;
      const pagination = response.data?.pagination || listData?.pagination;
      const requestedPage = Number(
        pagination?.page ??
          pagination?.current_page ??
          requestParams.page ??
          new URL(requestUrl).searchParams.get('page') ??
          1,
      );
      const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;
      const pageLimit = Number(pagination?.limit ?? requestParams.limit ?? 10);
      const totalPages = Number(pagination?.total_pages ?? pagination?.totalPages);
      const totalFarmers = Number(pagination?.total ?? pagination?.total_farmers ?? pagination?.total_count);
      const hasNextValue =
        pagination?.has_next_page ?? pagination?.hasNextPage ?? pagination?.has_more ?? pagination?.hasMore;
      const hasNextPage =
        hasNextValue !== undefined
          ? hasNextValue === true || hasNextValue === 1 || hasNextValue === 'true'
          : Number.isFinite(totalPages)
            ? page < totalPages
            : Number.isFinite(totalFarmers) && Number.isFinite(pageLimit)
              ? page * pageLimit < totalFarmers
              : false;
      const language = String(session.variables?.native_language || '')
        .trim()
        .toLowerCase();
      const farmerMessages = isFpo
        ? {
            en: {
              empty: 'No farmers were found for your FPO account.',
              failed: 'We could not load your farmers. Please try again later.',
            },
            hi: {
              empty: 'आपके FPO खाते में कोई किसान नहीं मिला।',
              failed: 'किसानों की सूची नहीं मिल सकी। कृपया बाद में फिर कोशिश करें।',
            },
            te: { empty: 'మీ FPO ఖాతాకు రైతులు కనుగొనబడలేదు.', failed: 'రైతుల జాబితాను పొందలేకపోయాము. తర్వాత మళ్లీ ప్రయత్నించండి.' },
            kn: {
              empty: 'ನಿಮ್ಮ FPO ಖಾತೆಗೆ ರೈತರು ಕಂಡುಬಂದಿಲ್ಲ.',
              failed: 'ನಿಮ್ಮ ರೈತರ ಪಟ್ಟಿಯನ್ನು ಪಡೆಯಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
            },
          }
        : {
            en: {
              empty: 'No farmers were found for your VLE account.',
              failed: 'We could not load your farmers. Please try again later.',
            },
            hi: {
              empty: 'आपके VLE खाते में कोई किसान नहीं मिला।',
              failed: 'किसानों की सूची नहीं मिल सकी। कृपया बाद में फिर कोशिश करें।',
            },
            te: { empty: 'మీ VLE ఖాతాకు రైతులు కనుగొనబడలేదు.', failed: 'రైతుల జాబితాను పొందలేకపోయాము. తర్వాత మళ్లీ ప్రయత్నించండి.' },
            kn: {
              empty: 'ನಿಮ್ಮ VLE ಖಾತೆಗೆ ರೈತರು ಕಂಡುಬಂದಿಲ್ಲ.',
              failed: 'ನಿಮ್ಮ ರೈತರ ಪಟ್ಟಿಯನ್ನು ಪಡೆಯಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
            },
          };
      const languageKey = /^(hi|hindi|हिंदी)$/.test(language)
        ? 'hi'
        : /^(te|telugu|తెలుగు)$/.test(language)
          ? 'te'
          : /^(kn|kannada|ಕನ್ನಡ)$/.test(language)
            ? 'kn'
            : 'en';
      const createdDateLabels = {
        en: 'Created',
        hi: 'बनाया गया',
        te: 'సృష్టించబడింది',
        kn: 'ರಚಿಸಲಾಗಿದೆ',
      };
      const dateLocales = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN', kn: 'kn-IN' };
      const listSucceeded =
        farmerListUrl &&
        response.status >= 200 &&
        response.status < 300 &&
        response.data?.success === true &&
        Array.isArray(farmers);
      const farmerSummary =
        listSucceeded && farmers.length
          ? [
              ...farmers.map((farmer, index) => {
                const requirementCount =
                  farmer.requirement_count ??
                  farmer.requirements_count ??
                  farmer.requirementsCount ??
                  farmer.total_requirements;
                const requirementSummary =
                  requirementCount === undefined || requirementCount === null
                    ? ''
                    : ` — Requirements: ${requirementCount}`;
                const orderDate = farmer.order_date || farmer.last_order_date || farmer.orderDate;
                const orderDateSummary = orderDate ? ` — Order Date: ${orderDate}` : '';
                const createdAt = farmer.created_at ?? farmer.createdAt ?? farmer.created_date ?? farmer.createdDate;
                let createdDateSummary = '';
                if (createdAt !== undefined && createdAt !== null && createdAt !== '') {
                  const createdDate = new Date(createdAt);
                  const formattedCreatedDate = Number.isNaN(createdDate.getTime())
                    ? String(createdAt)
                    : createdDate.toLocaleDateString(dateLocales[languageKey], {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'UTC',
                      });
                  createdDateSummary = ` — ${createdDateLabels[languageKey]}: ${formattedCreatedDate}`;
                }
                const name = String(farmer.name || 'Farmer').trim();
                const nameParts = name.split(/\s+/);
                const midpoint = nameParts.length / 2;
                const deDuplicatedName =
                  Number.isInteger(midpoint) &&
                  nameParts.slice(0, midpoint).join(' ').toLowerCase() ===
                    nameParts.slice(midpoint).join(' ').toLowerCase()
                    ? nameParts.slice(0, midpoint).join(' ')
                    : name;
                const pin = /^[1-9]\d{5}$/.test(farmer.pincode) ? `PIN ${farmer.pincode}` : '';
                const location = [farmer.village, pin].filter(Boolean).join(' · ') || 'No village';
                return `${index + 1}. ${deDuplicatedName} — ${farmer.mobile || 'No mobile'} — ${location}${createdDateSummary}${requirementSummary}${orderDateSummary}`;
              }),
              ...(pagination
                ? [
                    `Page ${pagination.page ?? pagination.current_page ?? 1}` +
                      `${(pagination.total_pages ?? pagination.totalPages) ? ` of ${pagination.total_pages ?? pagination.totalPages}` : ''}` +
                      `${
                        (pagination.total ?? pagination.total_farmers ?? pagination.total_count)
                          ? ` · ${pagination.total ?? pagination.total_farmers ?? pagination.total_count} farmers`
                          : ''
                      }`,
                  ]
                : []),
            ].join('\n')
          : farmerMessages[languageKey][listSucceeded ? 'empty' : 'failed'];
      const invalidGstin =
        /\/farmer-function\/verify-gstin\/?(?:\?.*)?$/.test(data?.attributes?.url || '') &&
        (response.data?.data?.valid === false || response.data?.success === false);
      // Extract pincode lookup data
      const pincodeData =
        pincodeLookupUrl && response.data?.success === true && response.data?.data
          ? {
              state: response.data.data.State || '',
              district: response.data.data.District || '',
              talukka: response.data.data.Talukka || '',
              mandal: response.data.data.Mandal || response.data.data.Talukka || '',
              village: response.data.data.Village || response.data.data.Talukka || '',
            }
          : null;
      const updatedVariables = {
        ...(session.variables || {}),
        http_response: response.data,
        http_status: response.status,
        http_headers: response.headers,
        ...(farmerListUrl ? { vle_farmers_summary: farmerSummary } : {}),
        ...(farmerListUrl
          ? {
              vle_farmers_page: page,
              vle_farmers_next_page: page + 1,
              vle_farmers_has_next: listSucceeded && hasNextPage,
            }
          : {}),
        ...(pincodeData
          ? {
              pincode_state: pincodeData.state,
              pincode_district: pincodeData.district,
              pincode_talukka: pincodeData.talukka,
              pincode_mandal: pincodeData.mandal,
              pincode_village: pincodeData.village,
            }
          : {}),
        http_error: continueOnClientError ? `Request failed with status ${response.status}` : null,
        http_response_message: invalidGstin
          ? (0, i18n_1.chatbotText)(
              session.variables,
              'gstInvalid',
              responseMessage || 'The GST number is invalid. Please enter a valid GST number.',
            )
          : responseMessage || (farmerRegistrationFailed ? 'The farmer service returned no error details.' : ''),
      };
      console.log('Updated HTTP variable names:', Object.keys(updatedVariables));
      const edge = bot.edges.find((e) => e.source === currentNode.id);
      if (!edge) {
        await (0, exports.endSession)(session.id);
        console.log('No outgoing edge found from HTTP node');
        return null;
      }
      const nextNode = bot.nodes.find((n) => n.id === edge.target);
      if (!nextNode) {
        console.log('Next node not found');
        return null;
      }
      await chatSession_model_1.default.update(session.id, {
        current_node_id: nextNode.id,
        variables: updatedVariables,
      });
      return await (0, exports.executeNode)({
        bot,
        session: {
          ...session,
          current_node_id: nextNode.id,
          variables: updatedVariables,
        },
        currentNode: nextNode,
      });
    } catch (error) {
      console.error('HTTP NODE ERROR');
      // Log the endpoint without query parameters or URL credentials.
      let endpoint = '(invalid URL)';
      try {
        const url = new URL(data?.attributes?.url);
        endpoint = url.origin + url.pathname.replace(/(\/api\/(?:vle|fpo)\/farmers)\/[^/]+\/requirements.*$/, '$1/:farmer/requirements');
      } catch {}
      console.error('Request:', {
        nodeId: currentNode.id,
        method: data?.attributes?.method || 'GET',
        endpoint,
      });
      if (error.response) {
        console.error('Status:', error.response.status);
        console.error(
          'Request ID:',
          error.response.headers?.['rndr-id'] ||
            error.response.headers?.['cf-ray'] ||
            error.response.headers?.['x-request-id'] ||
            null,
        );
      }
      console.error('Message:', error.message);
      const updatedVariables = {
        ...(session.variables || {}),
        http_error: error.message,
        http_status: error.response?.status ?? null,
        http_response: error.response?.data && typeof error.response.data === 'object' ? error.response.data : null,
        http_headers: error.response?.headers || {},
      };
      await chatSession_model_1.default.update(session.id, {
        variables: updatedVariables,
      });
      // Optional follow-up writes can report a partial result and return to
      // their menu even when the service times out or returns a server error.
      if (optionalFpoPincode || data?.attributes?.continueOnRequestError === true) {
        const edge = bot.edges.find((item) => item.source === currentNode.id);
        const nextNode = edge && bot.nodes.find((item) => item.id === edge.target);
        if (nextNode) {
          updatedVariables.http_response = { success: false };
          await chatSession_model_1.default.update(session.id, {
            current_node_id: nextNode.id,
            variables: updatedVariables,
          });
          return (0, exports.executeNode)({
            bot,
            currentNode: nextNode,
            session: { ...session, current_node_id: nextNode.id, variables: updatedVariables },
          });
        }
      }
      return {
        type: 'text',
        text:
          error.response?.status >= 500
            ? (0, i18n_1.chatbotText)(
                session.variables,
                'unavailable',
                'Our service is temporarily unavailable. Please try again in a few minutes.',
              )
            : error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
              ? (0, i18n_1.chatbotText)(
                  session.variables,
                  'timeout',
                  'The service took too long to respond. Please try again in a few minutes.',
                )
              : (0, i18n_1.chatbotText)(
                  session.variables,
                  'stepFailed',
                  'We could not complete this step. Please try again later.',
                ),
      };
    }
  }
  /**
   * CONDITION Node
   */
  if (key === '@condition/condition-action') {
    const updateVariable = {};
    const conditionVariable =
      typeof data?.attributes?.variable === 'string'
        ? data.attributes.variable
            .trim()
            .replace(/^\{\{\s*|\s*\}\}$/g, '')
            .trim()
        : '';
    const variables = session.variables || {};
    const responseData = variables.http_response?.data;
    if (conditionVariable) {
      const value = (0, condition_logic_1.getConditionValue)(responseData, conditionVariable);
      if (value !== undefined) {
        updateVariable[conditionVariable] = value;
      }
    }
    const extractedVariables = { ...variables, ...updateVariable };
    const mergedVariables = {
      ...extractedVariables,
      api_response: variables.http_response ?? variables.api_response,
      gstin: responseData?.gstin !== undefined ? responseData.gstin : extractedVariables.gstin,
      valid: responseData?.valid !== undefined ? responseData.valid : extractedVariables.valid,
      data: {
        ...variables.data,
        ...(responseData?.company_details !== undefined ? { company_details: responseData.company_details } : {}),
      },
      details: {
        ...variables.details,
        ...(responseData?.company_details !== undefined ? { company_details: responseData.company_details } : {}),
        gstin: extractedVariables.gstin ?? variables.details?.gstin,
        email: extractedVariables.email ?? variables.details?.email,
        name: extractedVariables.name ?? variables.details?.name,
        role: extractedVariables.role ?? variables.details?.role,
        photo: extractedVariables.photo ?? variables.details?.photo,
        location: {
          ...variables.details?.location,
          ...(extractedVariables.latitude !== undefined ? { latitude: extractedVariables.latitude } : {}),
          ...(extractedVariables.longitude !== undefined ? { longitude: extractedVariables.longitude } : {}),
        },
        phone_number: extractedVariables.phone_number ?? variables.details?.phone_number,
        parent_user_id:
          extractedVariables.parent_user_id !== undefined
            ? extractedVariables.parent_user_id
            : variables.details?.parent_user_id,
      },
    };
    let evaluation;
    let matchingEdges;
    try {
      evaluation = (0, condition_logic_1.evaluateConditions)(data.attributes, mergedVariables);
      matchingEdges = bot.edges.filter(
        (edge) => edge.source === currentNode.id && (0, condition_logic_1.getConditionBranch)(edge) === evaluation,
      );
    } catch (error) {
      console.error('CONDITION NODE ERROR', { nodeId: currentNode.id, message: error.message });
      await (0, exports.endSession)(session.id);
      return {
        type: 'text',
        text: (0, i18n_1.chatbotText)(
          session.variables,
          'conversationFailed',
          'We could not continue this conversation. Please try again later.',
        ),
      };
    }
    // Duplicate saved edges are harmless when they all lead to the same node.
    const matchingTargets = [...new Set(matchingEdges.map((edge) => edge.target))];
    const nextNode = matchingTargets.length === 1 ? bot.nodes.find((node) => node.id === matchingTargets[0]) : null;
    console.log('CONDITION RESULT', { nodeId: currentNode.id, evaluation, nextNodeId: nextNode?.id });
    if (!nextNode) {
      console.error('CONDITION BRANCH NOT FOUND OR AMBIGUOUS', {
        nodeId: currentNode.id,
        evaluation,
        matchingEdges: matchingEdges.length,
        matchingTargets,
      });
      await (0, exports.endSession)(session.id);
      return {
        type: 'text',
        text: (0, i18n_1.chatbotText)(
          session.variables,
          'conversationFailed',
          'We could not continue this conversation. Please try again later.',
        ),
      };
    }
    await chatSession_model_1.default.update(session.id, {
      variables: mergedVariables,
      current_node_id: nextNode.id,
    });
    return await (0, exports.executeNode)({
      bot,
      session: {
        ...session,
        current_node_id: nextNode.id,
        variables: mergedVariables,
      },
      currentNode: nextNode,
    });
  }
  /**
   * PRODUCT Node (single product or keyword search across the Meta catalog)
   */
  if (key === '@whatsapp/send-product-message') {
    return (0, productSearch_1.executeProductMessageNode)({ bot, session, currentNode });
  }
  /**
   * NORMAL Message NODES
   */
  const sender = session.phone_number || session.variables?.phone_number;
  // Keep registration welcome prompts separate from the services menu.
  if (
    key === '@whatsapp/ask-question' &&
    data.attributes?.variable === 'excel_file' &&
    data.attributes.resumeOnFpoImport &&
    session.variables?.service &&
    session.variables.http_response?.data?.id
  ) {
    return require('../uploadMenu').uploadPrompt(sender, session.variables);
  }
  const response = await (0, utils_1.buildResponse)(currentNode, session, bot);
  if (
    key === '@whatsapp/send-button-message' &&
    data.attributes?.variable === 'farmer_list_action' &&
    session.variables?.vle_farmers_has_next !== true
  ) {
    response.interactive.action.buttons = (response.interactive.action.buttons || []).filter(
      (button) => !/\/next$/.test(button.reply?.id || ''),
    );
  }
  const uploadMenu = require('../uploadMenu');
  const normalizedVleMenu = uploadMenu.replaceLegacyVleActionsMenu(response, currentNode, session.variables);
  if (normalizedVleMenu !== response) return normalizedVleMenu;
  if (key === '@whatsapp/send-button-message' && data.attributes?.variable === 'service') {
    const accountResponse = session.variables?.api_response;
    const verifiedRole =
      accountResponse?.success === true && accountResponse.data?.deleted_at == null
        ? String(accountResponse.data?.role || '')
            .trim()
            .toLowerCase()
        : null;
    const menu = await uploadMenu.uploadMenu(response, sender, verifiedRole);
    await chatSession_model_1.default.update(session.id, {
      variables: { ...(session.variables || {}), dashboard_role: menu.role },
    });
    return menu.response;
  }
  if (response?.stopChatbot) {
    console.log('Session ended:', session.id);
    return response;
  }
  // ----------------------------------------
  // UPDATE CONTACT TAGS
  // ----------------------------------------
  if (key === '@whatsapp/update-tag') {
    try {
      const tags = data?.attributes?.tags || [];
      if (!Array.isArray(tags) || tags.length === 0) {
        console.log('No tags provided');
        return null;
      }
      console.log('Sessions variable', session);
      const phone = session?.phone_number;
      const userId = session?.variables?.user_id ?? bot?.user_id;
      if (!phone) {
        console.log('Phone number not found in session');
        return null;
      }
      console.log('Updating tags:', {
        phone,
        tags,
      });
      // Get the contact
      if (!userId) {
        console.log('Bot owner user_id not found');
        return null;
      }
      const contact = await contact_model_1.default.findByPhone(userId, phone);
      if (!contact) {
        console.log('Contact not found for:', phone);
        return null;
      }
      // Add tags to contact
      await contactTagRelation_model_1.default.bulkAddTags(contact.user_id, contact.id, tags);
      console.log('Tags updated successfully');
      // ----------------------------------------
      // Continue to next node
      // ----------------------------------------
      const edge = bot.edges.find((e) => e.source === currentNode.id);
      if (!edge) {
        await (0, exports.endSession)(session.id);
        return null;
      }
      const nextNode = bot.nodes.find((n) => n.id === edge.target);
      if (!nextNode) {
        await (0, exports.endSession)(session.id);
        return null;
      }
      await chatSession_model_1.default.update(session.id, {
        current_node_id: nextNode.id,
      });
      return await (0, exports.executeNode)({
        bot,
        session: {
          ...session,
          current_node_id: nextNode.id,
        },
        currentNode: nextNode,
      });
    } catch (error) {
      console.error('UPDATE TAG NODE ERROR:', error);
      return null;
    }
  }
  // ---------------------------------------
  // Update Contact
  // --------------------------------------
  if (key === '@whatsapp/update-column') {
    try {
      const updates = data?.attributes?.columnUpdates || [];
      console.log('Update column', updates);
      if (!updates.length) {
        console.log('No column updates provided');
        return null;
      }
      const phone = session?.variables?.phone_number;
      if (!phone) {
        console.log('Phone number not found');
        return null;
      }
      const contact = await contact_model_1.default.findByUserPhoneNumber(phone);
      if (!contact) {
        console.log('Contact not found');
        return null;
      }
      const customFields = {
        ...(contact.custom_fields || {}),
      };
      for (const update of updates) {
        const column = update?.column;
        const value = update?.value;
        if (!column) {
          console.log('Column missing');
          continue;
        }
        customFields[column] = value;
      }
      await contact_model_1.default.update(contact.id, {
        custom_fields: customFields,
      });
      console.log('Contact custom fields updated', {
        contactId: contact.id,
        customFields,
      });
      const edge = bot.edges.find((e) => e.source === currentNode.id);
      if (!edge) {
        await (0, exports.endSession)(session.id);
        return null;
      }
      const nextNode = bot.nodes.find((n) => n.id === edge.target);
      if (!nextNode) {
        await (0, exports.endSession)(session.id);
        return null;
      }
      await chatSession_model_1.default.update(session.id, {
        current_node_id: nextNode.id,
      });
      return await (0, exports.executeNode)({
        bot,
        session: {
          ...session,
          current_node_id: nextNode.id,
        },
        currentNode: nextNode,
      });
    } catch (error) {
      console.error('UPDATE COLUMN ERROR:', error);
      return null;
    }
  }
  // Text nodes, such as the welcome message, do not wait for user input.
  // Follow their outgoing edge immediately and persist the next node.
  if (!['@whatsapp/send-text-message', '@whatsapp/send-media-message'].includes(key)) return response;
  const edge = bot.edges.find((e) => e.source === currentNode.id);
  if (!edge) {
    // await chatSessionModel.update(session.id, {
    //     active: false,
    //     current_node_id: null,
    //     completed_at: new Date()
    // });
    await (0, exports.endSession)(session.id);
    return response;
  }
  const nextNode = bot.nodes.find((n) => n.id === edge.target);
  if (!nextNode) return response;
  await chatSession_model_1.default.update(session.id, { current_node_id: nextNode.id });
  const nextResponse = await (0, exports.executeNode)({
    bot,
    session: { ...session, current_node_id: nextNode.id },
    currentNode: nextNode,
  });
  const messages = (result) => result?.messages || (result ? [result] : []);
  return { messages: [...messages(response), ...messages(nextResponse)] };
};
exports.executeNode = executeNode;
