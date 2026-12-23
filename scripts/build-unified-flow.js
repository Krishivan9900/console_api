const fs = require('node:fs');
const path = require('node:path');
const { v5: uuid } = require('uuid');
const { addKannadaRegistration, kannadaId, makeLanguageList, choices } = require('./add-kannada-language');

const DEFAULT_API = 'https://nlnc7g62lm2rvsk7gm3gtjxug40yvclm.lambda-url.ap-south-1.on.aws';
const DEFAULT_FARMER_API = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
const DEFAULT_PHONE = require('../src/whatsappNumber');
const DEFAULT_CATALOG = '795853123055079';
const id = (name) => uuid(`https://krishivan.com/flows/unified/v1/${name}`, uuid.URL);

function buildUnifiedFlow({
  apiBaseUrl = DEFAULT_API,
  farmerApiBaseUrl = process.env.FARMER_SERVICE_BASE_URL?.trim() || DEFAULT_FARMER_API,
  phoneNumberId = DEFAULT_PHONE,
  catalogId = DEFAULT_CATALOG,
  registrationFlow = require('../customer-registration.fixed.json'),
} = {}) {
  const flow = addKannadaRegistration(registrationFlow);
  const api = apiBaseUrl.replace(/\/+$/, '');
  const farmerApi = farmerApiBaseUrl.replace(/\/+$/, '');
  flow.name = 'Krishivan registration and services';
  flow.phoneNumberIds = [phoneNumberId];
  const node = (nodeId) => flow.nodes.find((n) => n.id === nodeId);
  const add = (name, key, title, attributes) => {
    const nodeId = id(name);
    flow.nodes.push({
      id: nodeId,
      type: 'action',
      position: { x: 6400 + (flow.nodes.length % 5) * 500, y: Math.floor(flow.nodes.length / 5) * 300 },
      data: {
        key,
        title,
        type: 'action',
        ...(name.includes('/kn/') || name.endsWith('/kn') ? { locale: 'kn' } : {}),
        nextHandle: !key.startsWith('@condition/'),
        attributes,
      },
    });
    return nodeId;
  };
  const edge = (source, target, handle = 'default', branch) => {
    const sourceHandle = branch === undefined ? handle : `condition-${branch}-${source}`;
    const connection = {
      id: id(`edge/${source}/${sourceHandle}/${target}`),
      source,
      target,
      sourceHandle,
      targetHandle: 'in',
      data: { sourceHandle, targetHandle: 'in', ...(branch === undefined ? {} : { condition: branch, branch }) },
    };
    flow.edges.push(connection);
    return connection;
  };
  const redirect = (source, target) => {
    flow.edges = flow.edges.filter((e) => e.source !== source);
    edge(source, target);
  };
  const condition = (name, title, conditions, operator = 'and') =>
    add(name, '@condition/condition-action', title, { conditions, operator });
  const equals = (field, value) => ({ field: `{{${field}}}`, comparator: 'equals', value });
  const notEmpty = (field) => ({ field: `{{${field}}}`, comparator: 'is_not_empty' });
  const text = (name, title, body) =>
    add(name, '@whatsapp/send-text-message', title, {
      message: { type: 'text', text: { body, preview_url: false } },
    });
  const question = (name, title, body, variable, type = 'text') =>
    add(name, '@whatsapp/ask-question', title, {
      variable,
      message: { type: 'text', text: { body, preview_url: false } },
      format: { type },
    });
  const optionalQuestion = (name, title, body, variable, skipTitle) => {
    const nodeId = question(name, title, body, variable);
    const skipButton = { id: `${name}/skip`, title: skipTitle };
    node(nodeId).data.attributes.skipButton = skipButton;
    return {
      nodeId,
      connect: (target) => {
        edge(nodeId, target);
        const skip = edge(nodeId, target, skipButton.id);
        skip.data.action = 'skip-question';
        skip.data.button_id = skipButton.id;
      },
    };
  };
  const http = (name, title, endpoint, body, method = 'POST', params = []) =>
    add(name, '@http/http-request', title, {
      method,
      url: `${endpoint.startsWith('/api/vle/farmers') ? farmerApi : api}${endpoint}`,
      headers: [{ key: 'Content-Type', value: 'application/json' }],
      params,
      body: JSON.stringify(body, null, 2),
      continueOnHttpError: true,
    });
  const list = (name, title, body, button, sectionTitle, options, variable) => {
    const nodeId = add(name, '@whatsapp/send-list-message', title, {
      variable,
      message: {
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: body },
          action: {
            button,
            sections: [
              {
                title: sectionTitle,
                rows: options.map(([value, label]) => ({ id: `${name}/${value}`, title: label, description: '' })),
              },
            ],
          },
        },
      },
    });
    return { nodeId, connect: (value, target) => edge(nodeId, target, `${name}/${value}`) };
  };
  const buttons = (name, title, body, options, variable) => {
    const nodeId = add(name, '@whatsapp/send-button-message', title, {
      ...(variable ? { variable } : {}),
      message: {
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: body },
          action: {
            buttons: options.map(([value, label]) => ({
              type: 'reply',
              reply: { id: `${name}/${value}`, title: label },
            })),
          },
        },
      },
    });
    return { nodeId, connect: (value, target) => edge(nodeId, target, `${name}/${value}`) };
  };

  const trigger = flow.nodes.find((n) => n.type === 'trigger');
  trigger.data.attributes.receiverIds = [phoneNumberId];
  trigger.data.attributes.keywords = [
    'hii',
    'hi',
    'hello',
    'hey',
    'hii i need help',
    'hii i want to register under',
    'register',
    'registration',
    'menu',
    'services',
    'ai',
  ];
  const registrationLanguage = node('3f7e0e2e-1ff7-4f43-8508-54747fbecb5d');
  registrationLanguage.data.attributes.variable = 'native_language';
  choices(registrationLanguage).find((row) => row.title === 'తెలుగు' || row.title === 'తెలుగులో').title = 'తెలుగు';

  // FPO verifies GST; VLE collects name, optional email, location and optional photo.
  for (const menu of flow.nodes.filter((n) => n.data.attributes?.variable === 'role')) {
    for (const selection of flow.edges.filter((e) => e.source === menu.id)) {
      const emailQuestion = node(selection.target);
      if (emailQuestion?.data.attributes?.variable !== 'email') continue;
      const gstQuestion = flow.edges
        .filter((e) => e.source === emailQuestion.id)
        .map((e) => node(e.target))
        .find((n) => n?.data.attributes?.variable === 'gstin');
      if (gstQuestion) selection.target = gstQuestion.id;
    }
    const sections = menu.data.attributes.message.interactive.action.sections;
    const rows = sections.flatMap((section) => section.rows);
    const fpoSelection = flow.edges.find(
      (e) =>
        e.source === menu.id &&
        rows.some((row) => row.id === e.sourceHandle) &&
        node(e.target)?.data.attributes?.variable === 'gstin',
    );
    const existingVle = rows.find((row) => row.title === 'VLE');
    const vleId = existingVle?.id || `registration/${menu.id}/vle`;
    const fpoSection = sections.find((section) => section.rows.some((row) => row.id === fpoSelection.sourceHandle));
    const fpoIndex = fpoSection.rows.findIndex((row) => row.id === fpoSelection.sourceHandle);
    if (!existingVle) fpoSection.rows.splice(fpoIndex + 1, 0, { id: vleId, title: 'VLE', description: '' });
    const regularStart = flow.edges
      .filter((e) => e.source === menu.id)
      .map((e) => node(e.target))
      .find((n) => n?.data.attributes?.variable === 'name');
    if (!flow.edges.some((e) => e.source === menu.id && e.sourceHandle === vleId)) {
      edge(menu.id, regularStart.id, vleId);
    }
  }

  // Retain free-form answers and add a separate Skip reply to optional questions.
  for (const question of flow.nodes.filter(
    (n) => n.data.key === '@whatsapp/ask-question' && ['email', 'photo'].includes(n.data.attributes?.variable),
  )) {
    const attrs = question.data.attributes;
    const prompt = attrs.message.text.body;
    const title = /[\u0900-\u097f]/.test(prompt)
      ? 'छोड़ें'
      : /[\u0c00-\u0c7f]/.test(prompt)
        ? 'దాటవేయి'
        : /[\u0c80-\u0cff]/.test(prompt)
          ? 'ಬಿಟ್ಟುಬಿಡಿ'
          : 'Skip';
    attrs.skipButton = { id: `registration/${question.id}/skip`, title };
    const next = flow.edges.find((e) => e.source === question.id && e.sourceHandle === 'default');
    const skip = edge(question.id, next.target, attrs.skipButton.id);
    skip.data.action = 'skip-question';
    skip.data.button_id = attrs.skipButton.id;
  }

  // Check the local users database, the same database used by registration and orders.
  // The GST verification service remains on its existing AWS endpoint.
  for (const n of flow.nodes) {
    const a = n.data.attributes || {};
    if (a.url?.includes('/check-user')) {
      a.url = `${api}/v1/auth/check-user`;
      a.body = JSON.stringify({ session_data: '{{phone_number}}' }, null, 2);
      a.headers = [{ key: 'Content-Type', value: 'application/json' }];
      a.params = [];
    } else if (a.url?.includes('/stored-chat-session')) {
      a.url = `${api}/v1/auth/stored-chat-session`;
      a.headers = [{ key: 'Content-Type', value: 'application/json' }];
      a.params = [];
    }
  }

  const languageMenu = buttons(
    'service-language',
    'Choose service language',
    'Welcome to Krishivan. Please select your preferred language.',
    [
      ['en', 'English'],
      ['hi', 'हिंदी'],
      ['te', 'తెలుగు'],
      ['kn', 'ಕನ್ನಡ'],
    ],
    'native_language',
  );
  makeLanguageList(node(languageMenu.nodeId), choices(node(languageMenu.nodeId)));
  const registrationStart = registrationLanguage.id;
  const lookupFailure = '1a7e3ca8-74e0-408a-9164-4e490ea3cb50';
  const registeredConditions = () => [
    equals('http_response.success', true),
    notEmpty('http_response.data.id'),
    { field: '{{http_response.data.deleted_at}}', comparator: 'is_empty' },
  ];
  // A failed lookup is never evidence that a customer needs to register.
  const missing = condition('service-user-missing', 'Service user confirmed missing', [
    equals('http_status', 200),
    equals('http_response.success', false),
    equals('http_response.message', 'User not found'),
  ]);
  edge(missing, registrationStart, undefined, true);
  edge(missing, lookupFailure, undefined, false);
  const missingKn = condition('service-user-missing/kn', 'Service user confirmed missing (kn)', [
    equals('http_status', 200),
    equals('http_response.success', false),
    equals('http_response.message', 'User not found'),
  ]);
  edge(missingKn, kannadaId('c1e2d5fc-97c6-4589-a477-03642c3e7c32'), undefined, true);
  edge(missingKn, kannadaId(lookupFailure), undefined, false);
  const gate = (name, destination) => {
    const lookup = http(`${name}/lookup`, 'Check registration before service', '/v1/auth/check-user', {
      session_data: '{{phone_number}}',
    });
    const exists = condition(`${name}/exists`, 'Registered for this service?', registeredConditions());
    edge(lookup, exists);
    edge(exists, destination, undefined, true);
    edge(exists, name.includes('/kn') ? missingKn : missing, undefined, false);
    return lookup;
  };

  const translations = {
    en: {
      service: 'Please choose a Krishivan service.',
      leads: 'Farmer upload',
      vleGreeting: 'Namaste! 👋\nHow can I assist you today?',
      registerFarmer: 'Register Farmer',
      addFarmerOrder: 'Add Farmer Order',
      viewFarmers: 'View VLE Farmers',
      krishivanTasks: 'Krishivan Tasks',
      registerWithRequirement: 'Register + requirement',
      addRequirement: 'Add Farmer Req.',
      chooseAction: 'Choose an action',
      tasksMenu: 'Krishivan Tasks',
      categorySection: 'Category',
      farmerName: 'Please enter the farmer name.',
      farmerMobile: 'Enter the farmer mobile number.',
      farmerVillage: 'Enter the farmer village.',
      farmerSaved: 'Farmer registered. Farmer ID: {{http_response.data.farmer_id}}',
      farmerAlreadyRegistered: 'This farmer is already registered. Farmer ID: {{http_response.data.farmer_id}}',
      farmerSaveFailed:
        'We could not register this farmer (HTTP {{http_status}}): {{http_response_message}}. Please check the details and try again.',
      farmerPageActions: 'Choose a page action.',
      nextFarmerPage: 'Next page',
      farmerMenu: 'Farmer menu',
      noMoreFarmerPages: 'There are no more farmer pages.',
      requirementFarmer: 'Enter the farmer ID to add a requirement.',
      requirementCategory: 'Choose the requirement category.',
      moreCategories: 'More categories',
      requirementProduct: 'Enter the product name (optional). Tap Skip to leave it blank.',
      requirementQuantity: 'Enter the quantity (optional). Tap Skip to leave it blank.',
      requirementUnit: 'Enter the unit (optional, e.g. kg). Tap Skip to leave it blank.',
      requirementDescription: 'Describe the requirement (optional). Tap Skip to leave it blank.',
      skip: 'Skip',
      requirementSaved: 'Farmer requirement added successfully.',
      requirementSaveFailed:
        'We could not confirm the requirement was saved. Check this farmer’s requirements before trying again.',
      farmerList: '{{vle_farmers_summary}}',
      aiMenu: 'Choose an AI service.',
      chat: 'Chat support',
      image: 'Image detection',
      back: 'Main menu',
      product: 'Which product or service would you like to book? Enter its name. Type menu to return.',
      noProducts:
        "I couldn't find that exact product or service. It may be listed under a related name or a different spelling. Try another name, or type menu to return.",
      problem: 'Please describe your problem so we can guide you.',
      photo: 'Please upload a photo for image detection.',
      unavailable: 'This service is currently unavailable. Please try again later or choose another service.',
    },
    hi: {
      service: 'कृपया अपनी सेवा चुनें।',
      leads: 'किसान अपलोड',
      vleGreeting: 'नमस्ते! 👋\nमैं आपकी कैसे सहायता करूँ?',
      registerFarmer: 'किसान पंजीकरण',
      addFarmerOrder: 'किसान ऑर्डर जोड़ें',
      viewFarmers: 'मेरे किसान देखें',
      krishivanTasks: 'कृषिवन कार्य',
      registerWithRequirement: 'पंजीकरण + आवश्यकता',
      addRequirement: 'आवश्यकता जोड़ें',
      chooseAction: 'एक सेवा चुनें',
      tasksMenu: 'कृषिवन कार्य',
      categorySection: 'श्रेणी',
      farmerName: 'किसान का नाम दर्ज करें।',
      farmerMobile: 'किसान का मोबाइल नंबर दर्ज करें।',
      farmerVillage: 'किसान का गाँव दर्ज करें।',
      farmerSaved: 'किसान पंजीकृत है। किसान ID: {{http_response.data.farmer_id}}',
      farmerAlreadyRegistered: 'यह किसान पहले से पंजीकृत है। किसान ID: {{http_response.data.farmer_id}}',
      farmerSaveFailed:
        'किसान पंजीकृत नहीं हो सका (HTTP {{http_status}}): {{http_response_message}}। विवरण जाँचकर फिर कोशिश करें।',
      farmerPageActions: 'अगला पेज देखें या मेनू पर लौटें।',
      nextFarmerPage: 'अगला पेज',
      farmerMenu: 'किसान मेनू',
      noMoreFarmerPages: 'किसानों के और पेज नहीं हैं।',
      requirementFarmer: 'आवश्यकता जोड़ने के लिए किसान ID दर्ज करें।',
      requirementCategory: 'आवश्यकता की श्रेणी चुनें।',
      moreCategories: 'और श्रेणियाँ',
      requirementProduct: 'उत्पाद का नाम लिखें (वैकल्पिक)। खाली छोड़ने के लिए Skip दबाएँ।',
      requirementQuantity: 'मात्रा लिखें (वैकल्पिक)। खाली छोड़ने के लिए Skip दबाएँ।',
      requirementUnit: 'इकाई लिखें (वैकल्पिक, जैसे kg)। खाली छोड़ने के लिए Skip दबाएँ।',
      requirementDescription: 'आवश्यकता का विवरण लिखें (वैकल्पिक)। खाली छोड़ने के लिए Skip दबाएँ।',
      skip: 'छोड़ें',
      requirementSaved: 'किसान की आवश्यकता जोड़ दी गई है।',
      requirementSaveFailed:
        'आवश्यकता सेव होने की पुष्टि नहीं हो सकी। दोबारा कोशिश करने से पहले इस किसान की आवश्यकताएँ जाँचें।',
      farmerList: '{{vle_farmers_summary}}',
      aiMenu: 'कृपया एआई सेवा चुनें।',
      chat: 'चैट सहायता',
      image: 'छवि पहचान',
      back: 'मुख्य मेनू',
      product: 'किस उत्पाद या सेवा की बुकिंग करनी है? उसका नाम लिखें। वापस जाने के लिए menu लिखें।',
      noProducts:
        'इस नाम से उत्पाद या सेवा नहीं मिली। इसका नाम या वर्तनी अलग हो सकती है। कोई मिलता-जुलता नाम लिखें या वापस जाने के लिए menu लिखें।',
      problem: 'कृपया अपनी समस्या विस्तार से लिखें।',
      photo: 'कृपया छवि पहचान के लिए फोटो अपलोड करें।',
      unavailable: 'यह सेवा अभी उपलब्ध नहीं है। कृपया बाद में प्रयास करें या दूसरी सेवा चुनें।',
    },
    te: {
      service: 'దయచేసి మీ సేవను ఎంచుకోండి.',
      leads: 'రైతు అప్‌లోడ్',
      vleGreeting: 'నమస్తే! 👋\nనేను మీకు ఎలా సహాయం చేయగలను?',
      registerFarmer: 'రైతు నమోదు',
      addFarmerOrder: 'రైతు ఆర్డర్ జోడించండి',
      viewFarmers: 'నా రైతులను చూడండి',
      krishivanTasks: 'కృషివన కార్యాలు',
      registerWithRequirement: 'నమోదు + అవసరం',
      addRequirement: 'రైతు అవసరం',
      chooseAction: 'ఒక సేవను ఎంచుకోండి',
      tasksMenu: 'కృషివన కార్యాలు',
      categorySection: 'వర్గం',
      farmerName: 'రైతు పేరును నమోదు చేయండి.',
      farmerMobile: 'రైతు మొబైల్ నంబర్ నమోదు చేయండి.',
      farmerVillage: 'రైతు గ్రామాన్ని నమోదు చేయండి.',
      farmerSaved: 'రైతు నమోదు అయ్యారు. రైతు ID: {{http_response.data.farmer_id}}',
      farmerAlreadyRegistered: 'ఈ రైతు ఇప్పటికే నమోదు అయ్యారు. రైతు ID: {{http_response.data.farmer_id}}',
      farmerSaveFailed:
        'రైతును నమోదు చేయలేకపోయాము (HTTP {{http_status}}): {{http_response_message}}. వివరాలను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
      farmerPageActions: 'తదుపరి పేజీని ఎంచుకోండి లేదా మెనూకు తిరిగి వెళ్లండి.',
      nextFarmerPage: 'తదుపరి పేజీ',
      farmerMenu: 'రైతు మెనూ',
      noMoreFarmerPages: 'రైతుల పేజీలు ఇక లేవు.',
      requirementFarmer: 'అవసరాన్ని జోడించడానికి రైతు ID నమోదు చేయండి.',
      requirementCategory: 'అవసరపు వర్గాన్ని ఎంచుకోండి.',
      moreCategories: 'మరిన్ని వర్గాలు',
      requirementProduct: 'ఉత్పత్తి పేరును నమోదు చేయండి (ఐచ్ఛికం). ఖాళీగా ఉంచడానికి Skip నొక్కండి.',
      requirementQuantity: 'పరిమాణాన్ని నమోదు చేయండి (ఐచ్ఛికం). ఖాళీగా ఉంచడానికి Skip నొక్కండి.',
      requirementUnit: 'యూనిట్‌ను నమోదు చేయండి (ఐచ్ఛికం, ఉదా. kg). ఖాళీగా ఉంచడానికి Skip నొక్కండి.',
      requirementDescription: 'అవసరాన్ని వివరించండి (ఐచ్ఛికం). ఖాళీగా ఉంచడానికి Skip నొక్కండి.',
      skip: 'దాటవేయి',
      requirementSaved: 'రైతు అవసరం విజయవంతంగా జోడించబడింది.',
      requirementSaveFailed:
        'అవసరం సేవ్ అయిందని నిర్ధారించలేకపోయాము. మళ్లీ ప్రయత్నించే ముందు ఈ రైతు అవసరాలను తనిఖీ చేయండి.',
      farmerList: '{{vle_farmers_summary}}',
      aiMenu: 'AI సేవను ఎంచుకోండి.',
      chat: 'చాట్ సహాయం',
      image: 'చిత్ర గుర్తింపు',
      back: 'ప్రధాన మెనూ',
      product: 'ఏ ఉత్పత్తి లేదా సేవ కావాలి? దాని పేరు పంపండి. తిరిగి రావడానికి menu పంపండి.',
      noProducts:
        'ఈ పేరుతో ఉత్పత్తి లేదా సేవ కనుగొనబడలేదు. పేరు లేదా స్పెల్లింగ్ వేరుగా ఉండవచ్చు. దగ్గరగా ఉన్న మరో పేరు పంపండి లేదా menu పంపండి.',
      problem: 'దయచేసి మీ సమస్యను వివరంగా పంపండి.',
      photo: 'చిత్ర గుర్తింపు కోసం ఫోటోను అప్లోడ్ చేయండి.',
      unavailable: 'ఈ సేవ ప్రస్తుతం అందుబాటులో లేదు. తరువాత ప్రయత్నించండి లేదా మరొక సేవను ఎంచుకోండి.',
    },
  };
  translations.kn = {
    service: 'ದಯವಿಟ್ಟು ಕೃಷಿವನ್ ಸೇವೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    leads: 'FPO ಸಂಪರ್ಕ ಆಮದು',
    vleGreeting: 'ನಮಸ್ಕಾರ! 👋\nನಾನು ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಬಹುದು?',
    registerFarmer: 'ರೈತರ ನೋಂದಣಿ',
    addFarmerOrder: 'ರೈತರ ಆರ್ಡರ್ ಸೇರಿಸಿ',
    viewFarmers: 'ನನ್ನ ರೈತರನ್ನು ನೋಡಿ',
    krishivanTasks: 'ಕೃಷಿವನ ಕಾರ್ಯಗಳು',
    registerWithRequirement: 'ನೋಂದಣಿ + ಅವಶ್ಯಕತೆ',
    addRequirement: 'ಅವಶ್ಯಕತೆ ಸೇರಿಸಿ',
    chooseAction: 'ಆಯ್ಕೆಮಾಡಿ',
    tasksMenu: 'ಕೃಷಿವನ ಕಾರ್ಯಗಳು',
    categorySection: 'ವರ್ಗ',
    farmerName: 'ರೈತರ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
    farmerMobile: 'ರೈತರ ಮೊಬೈಲ್ ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
    farmerVillage: 'ರೈತರ ಹಳ್ಳಿಯನ್ನು ನಮೂದಿಸಿ.',
    farmerSaved: 'ರೈತರನ್ನು ನೋಂದಾಯಿಸಲಾಗಿದೆ. ರೈತ ID: {{http_response.data.farmer_id}}',
    farmerAlreadyRegistered: 'ಈ ರೈತರು ಈಗಾಗಲೇ ನೋಂದಾಯಿಸಿಕೊಂಡಿದ್ದಾರೆ. ರೈತ ID: {{http_response.data.farmer_id}}',
    farmerSaveFailed:
      'ರೈತರನ್ನು ನೋಂದಾಯಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ (HTTP {{http_status}}): {{http_response_message}}. ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    farmerPageActions: 'ಮುಂದಿನ ಪುಟವನ್ನು ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ಮೆನುಗೆ ಹಿಂತಿರುಗಿ.',
    nextFarmerPage: 'ಮುಂದಿನ ಪುಟ',
    farmerMenu: 'ರೈತರ ಮೆನು',
    noMoreFarmerPages: 'ರೈತರ ಹೆಚ್ಚಿನ ಪುಟಗಳಿಲ್ಲ.',
    requirementFarmer: 'ಅವಶ್ಯಕತೆಯನ್ನು ಸೇರಿಸಲು ರೈತರ ID ನಮೂದಿಸಿ.',
    requirementCategory: 'ಅವಶ್ಯಕತೆಯ ವರ್ಗವನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    moreCategories: 'ಇನ್ನಷ್ಟು ವರ್ಗಗಳು',
    requirementProduct: 'ಉತ್ಪನ್ನದ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಐಚ್ಛಿಕ). ಖಾಲಿ ಬಿಡಲು Skip ಒತ್ತಿರಿ.',
    requirementQuantity: 'ಪ್ರಮಾಣವನ್ನು ನಮೂದಿಸಿ (ಐಚ್ಛಿಕ). ಖಾಲಿ ಬಿಡಲು Skip ಒತ್ತಿರಿ.',
    requirementUnit: 'ಘಟಕವನ್ನು ನಮೂದಿಸಿ (ಐಚ್ಛಿಕ, ಉದಾ. kg). ಖಾಲಿ ಬಿಡಲು Skip ಒತ್ತಿರಿ.',
    requirementDescription: 'ಅವಶ್ಯಕತೆಯನ್ನು ವಿವರಿಸಿ (ಐಚ್ಛಿಕ). ಖಾಲಿ ಬಿಡಲು Skip ಒತ್ತಿರಿ.',
    skip: 'ಬಿಟ್ಟುಬಿಡಿ',
    requirementSaved: 'ರೈತರ ಅವಶ್ಯಕತೆಯನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಸೇರಿಸಲಾಗಿದೆ.',
    requirementSaveFailed:
      'ಅವಶ್ಯಕತೆ ಉಳಿಸಲಾಗಿದೆ ಎಂದು ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುವ ಮೊದಲು ಈ ರೈತರ ಅವಶ್ಯಕತೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
    farmerList: '{{vle_farmers_summary}}',
    aiMenu: 'ದಯವಿಟ್ಟು AI ಸೇವೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    chat: 'ಚಾಟ್ ಸಹಾಯ',
    image: 'ಚಿತ್ರ ಗುರುತಿಸುವಿಕೆ',
    back: 'ಮುಖ್ಯ ಮೆನು',
    product:
      'ನೀವು ಯಾವ ಉತ್ಪನ್ನ ಅಥವಾ ಸೇವೆಯನ್ನು ಬುಕ್ ಮಾಡಲು ಬಯಸುತ್ತೀರಿ? ಅದರ ಹೆಸರನ್ನು ನಮೂದಿಸಿ. ಹಿಂದಿರುಗಲು menu ಎಂದು ಕಳುಹಿಸಿ.',
    noProducts:
      'ಹೊಂದುವ ಉತ್ಪನ್ನಗಳು ಸಿಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಬೇರೊಂದು ಉತ್ಪನ್ನದ ಹೆಸರನ್ನು ನಮೂದಿಸಿ ಅಥವಾ ಹಿಂದಿರುಗಲು menu ಎಂದು ಕಳುಹಿಸಿ.',
    problem: 'ನಿಮಗೆ ಸಹಾಯ ಮಾಡಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸಮಸ್ಯೆಯನ್ನು ವಿವರವಾಗಿ ತಿಳಿಸಿ.',
    photo: 'ಚಿತ್ರ ಗುರುತಿಸುವಿಕೆಗಾಗಿ ದಯವಿಟ್ಟು ಫೋಟೋವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
    unavailable: 'ಈ ಸೇವೆ ಸದ್ಯಕ್ಕೆ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಬೇರೆ ಸೇವೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
  };
  const requirementKeys = [
    'seeds',
    'fertilisers',
    'pesticides',
    'farm_equipment',
    'sell_produce',
    'crop_advisory',
    'financial_assistance',
    'government_schemes',
    'irrigation',
    'soil_testing',
    'other',
  ];
  const requirementLabels = {
    en: [
      'Seeds',
      'Fertilisers',
      'Pesticides',
      'Farm equipment',
      'Sell produce',
      'Crop advisory',
      'Financial assistance',
      'Government schemes',
      'Irrigation',
      'Soil testing',
      'Other',
    ],
    hi: [
      'बीज',
      'उर्वरक',
      'कीटनाशक',
      'कृषि उपकरण',
      'उपज बेचें',
      'फसल सलाह',
      'वित्तीय सहायता',
      'सरकारी योजनाएँ',
      'सिंचाई',
      'मृदा परीक्षण',
      'अन्य',
    ],
    te: [
      'విత్తనాలు',
      'ఎరువులు',
      'పురుగుమందులు',
      'వ్యవసాయ పరికరాలు',
      'పంటలను అమ్మండి',
      'పంట సలహా',
      'ఆర్థిక సహాయం',
      'ప్రభుత్వ పథకాలు',
      'నీటిపారుదల',
      'నేల పరీక్ష',
      'ఇతర',
    ],
    kn: [
      'ಬೀಜಗಳು',
      'ರಸಗೊಬ್ಬರಗಳು',
      'ಕೀಟನಾಶಕಗಳು',
      'ಕೃಷಿ ಉಪಕರಣಗಳು',
      'ಉತ್ಪನ್ನ ಮಾರಾಟ',
      'ಬೆಳೆ ಸಲಹೆ',
      'ಹಣಕಾಸು ಸಹಾಯ',
      'ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು',
      'ನೀರಾವರಿ',
      'ಮಣ್ಣಿನ ಪರೀಕ್ಷೆ',
      'ಇತರೆ',
    ],
  };
  const serviceMenus = {};
  const importPrompts = {};
  for (const [language, t] of Object.entries(translations)) {
    const serviceMenu = buttons(
      `services/${language}`,
      `Services (${language})`,
      t.service,
      [['import', t.leads]],
      'service',
    );
    serviceMenus[language] = serviceMenu.nodeId;
    languageMenu.connect(language, serviceMenu.nodeId);

    const vleMenu = list(
      `vle-services/${language}`,
      `VLE farmer services (${language})`,
      t.vleGreeting,
      t.chooseAction,
      t.farmerMenu,
      [
        ['register', t.registerFarmer],
        ['register-requirement', t.registerWithRequirement],
        ['requirement', t.addRequirement],
        ['farmers', t.viewFarmers],
      ],
      'vle_action',
    );

    const isVleUploader = condition(
      `import/${language}/vle-role`,
      'VLE dashboard account?',
      [equals('dashboard_role', 'vle'), equals('dashboard_role', 'VLE')],
      'or',
    );

    const importPrompt =
      language === 'en'
        ? 'd9dd4067-8559-4f77-9988-9940228a534a'
        : question(
            `import/${language}/upload`,
            `FPO lead upload (${language})`,
            'Please Import excel file for onboarding {{lead_import_role}} leads',
            'excel_file',
            'document',
          );

    serviceMenu.connect('import', gate(`import/${language}`, isVleUploader));

    const promptNode = node(importPrompt);
    promptNode.data.title = `Farmer upload (${language})`;
    promptNode.data.attributes.message.text.body =
      language === 'kn'
        ? '{{lead_import_role}} ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.'
        : 'Please Import excel file for onboarding {{lead_import_role}} leads';
    if (language === 'kn') promptNode.data.attributes.leadImportTemplate = true;
    promptNode.data.attributes.resumeOnFpoImport = true;
    edge(isVleUploader, importPrompt, undefined, false);
    importPrompts[language] = importPrompt;
    redirect(importPrompt, serviceMenu.nodeId);

    edge(isVleUploader, vleMenu.nodeId, undefined, true);

    const unavailable = text(`unavailable/${language}`, `Service unavailable (${language})`, t.unavailable);
    edge(unavailable, serviceMenu.nodeId);

    const farmerRegistrationForm = add(
      `vle/${language}/register/form`,
      '@whatsapp/send-business-flow',
      `Farmer Registration Form (${language})`,
      { language },
    );
    const combinedRegistrationForm = add(
      `vle/${language}/register-requirement/form`,
      '@whatsapp/send-business-flow',
      `Farmer and Requirement Form (${language})`,
      { language, registrationWithRequirement: true },
    );
    const farmerOrderForm = add(
      `vle/${language}/order/form`,
      '@whatsapp/send-business-flow',
      `Farmer Order Form (${language})`,
      { language, isOrderForm: true },
    );

    // Pincode lookup for auto-filling district/village/mandal
    const pincodeLookup = http(
      `vle/${language}/register/pincode-lookup`,
      'Lookup pincode details',
      '/search-pincode/{{farmer_pincode}}',
      {},
      'GET',
    );

    const registerFarmer = http(`vle/${language}/register/save`, 'Register VLE farmer', '/api/vle/farmers', {
      name: '{{farmer_name}}',
      mobile: '{{farmer_mobile}}',
      pincode: '{{farmer_pincode}}',
      district: '{{http_response.data.District}}',
      mandal: '{{http_response.data.Talukka}}',
      village: '{{http_response.data.Talukka}}',
    });
    const alreadyRegistered = condition(`vle/${language}/register/already-registered`, 'Farmer already registered?', [
      equals('http_response.data.registration_status', 'already_registered'),
      notEmpty('http_response.data.farmer_id'),
    ]);
    const registrationSaved = condition(`vle/${language}/register/saved`, 'Farmer registered?', [
      equals('http_response.success', true),
      notEmpty('http_response.data.farmer_id'),
    ]);
    const farmerAlreadyRegistered = text(
      `vle/${language}/register/already-registered/result`,
      'Farmer already registered',
      t.farmerAlreadyRegistered,
    );
    const farmerSaved = text(`vle/${language}/register/success`, 'Farmer registration result', t.farmerSaved);
    const farmerFailed = text(`vle/${language}/register/failure`, 'Farmer registration failed', t.farmerSaveFailed);
    vleMenu.connect('register', farmerRegistrationForm);
    vleMenu.connect('register-requirement', combinedRegistrationForm);
    vleMenu.connect('order', farmerOrderForm);
    edge(farmerRegistrationForm, pincodeLookup);
    edge(combinedRegistrationForm, pincodeLookup);
    edge(pincodeLookup, registerFarmer);
    edge(registerFarmer, alreadyRegistered);
    edge(alreadyRegistered, farmerAlreadyRegistered, undefined, true);
    edge(alreadyRegistered, registrationSaved, undefined, false);
    edge(registrationSaved, farmerSaved, undefined, true);
    edge(registrationSaved, farmerFailed, undefined, false);
    const hasFormRequirement = condition(
      `vle/${language}/register-requirement/provided`,
      'Form includes a requirement?',
      [equals('farmer_registration_with_requirement', true), notEmpty('requirement_category')],
    );
    edge(farmerSaved, hasFormRequirement);
    edge(farmerAlreadyRegistered, hasFormRequirement);
    edge(hasFormRequirement, vleMenu.nodeId, undefined, false);
    edge(farmerFailed, vleMenu.nodeId);

    const requirementFarmer = question(
      `vle/${language}/requirement/farmer`,
      `Requirement farmer (${language})`,
      t.requirementFarmer,
      'farmer_id',
    );
    const categories = requirementKeys.map((value, index) => [value, requirementLabels[language][index]]);
    const requirementCategory = list(
      `vle/${language}/requirement/category`,
      `Requirement category (${language})`,
      t.requirementCategory,
      t.chooseAction,
      t.categorySection,
      [...categories.slice(0, 9), ['more', t.moreCategories]],
      'requirement_category',
    );
    const moreRequirementCategories = list(
      `vle/${language}/requirement/category-more`,
      `More requirement categories (${language})`,
      t.requirementCategory,
      t.chooseAction,
      t.categorySection,
      categories.slice(9),
      'requirement_category',
    );
    const requirementProduct = optionalQuestion(
      `vle/${language}/requirement/product`,
      `Requirement product (${language})`,
      t.requirementProduct,
      'requirement_product_name',
      t.skip,
    );
    const requirementQuantity = optionalQuestion(
      `vle/${language}/requirement/quantity`,
      `Requirement quantity (${language})`,
      t.requirementQuantity,
      'requirement_quantity',
      t.skip,
    );
    const requirementUnit = optionalQuestion(
      `vle/${language}/requirement/unit`,
      `Requirement unit (${language})`,
      t.requirementUnit,
      'requirement_unit',
      t.skip,
    );
    const requirementDescription = optionalQuestion(
      `vle/${language}/requirement/description`,
      `Requirement description (${language})`,
      t.requirementDescription,
      'requirement_description',
      t.skip,
    );
    const saveRequirement = http(
      `vle/${language}/requirement/save`,
      'Save farmer requirement',
      '/api/vle/farmers/{{farmer_id}}/requirements',
      {
        requirements: [
          {
            category: '{{requirement_category}}',
            product_name: '{{requirement_product_name}}',
            quantity: '{{requirement_quantity}}',
            unit: '{{requirement_unit}}',
            description: '{{requirement_description}}',
          },
        ],
      },
    );
    const requirementSaved = condition(`vle/${language}/requirement/saved`, 'Requirement saved?', [
      equals('http_response.success', true),
      notEmpty('http_response.data.requirement_ids'),
    ]);
    const requirementAdded = text(`vle/${language}/requirement/success`, 'Requirement saved', t.requirementSaved);
    const requirementFailed = text(
      `vle/${language}/requirement/failure`,
      'Requirement save failed',
      t.requirementSaveFailed,
    );
    vleMenu.connect('requirement', requirementFarmer);
    edge(requirementFarmer, requirementCategory.nodeId);
    for (const [value] of categories.slice(0, 9)) requirementCategory.connect(value, requirementProduct.nodeId);
    requirementCategory.connect('more', moreRequirementCategories.nodeId);
    for (const [value] of categories.slice(9)) moreRequirementCategories.connect(value, requirementProduct.nodeId);
    requirementProduct.connect(requirementQuantity.nodeId);
    requirementQuantity.connect(requirementUnit.nodeId);
    requirementUnit.connect(requirementDescription.nodeId);
    requirementDescription.connect(saveRequirement);
    edge(saveRequirement, requirementSaved);
    edge(requirementSaved, requirementAdded, undefined, true);
    edge(requirementSaved, requirementFailed, undefined, false);
    edge(requirementAdded, vleMenu.nodeId);
    edge(requirementFailed, vleMenu.nodeId);

    const saveFormRequirement = http(
      `vle/${language}/register-requirement/save`,
      'Save registration form requirement',
      '/api/vle/farmers/{{http_response.data.farmer_id}}/requirements',
      {
        requirements: [
          {
            category: '{{requirement_category}}',
            product_name: '{{requirement_product_name}}',
            quantity: '{{requirement_quantity}}',
            unit: '{{requirement_unit}}',
            description: '{{requirement_description}}',
          },
        ],
      },
    );
    node(saveFormRequirement).data.attributes.continueOnRequestError = true;
    edge(hasFormRequirement, saveFormRequirement, undefined, true);
    edge(saveFormRequirement, requirementSaved);

    const listFarmers = http(`vle/${language}/farmers/list`, 'View VLE farmers', '/api/vle/farmers', {}, 'GET', [
      { key: 'page', value: '1' },
      { key: 'limit', value: '10' },
    ]);
    const farmerPages = buttons(
      `vle/${language}/farmers/pages`,
      'Farmer list pages',
      t.farmerPageActions,
      [
        ['next', t.nextFarmerPage],
        ['menu', t.farmerMenu],
        ['add-order', t.addFarmerOrder],
      ],
      'farmer_list_action',
    );
    const nextFarmersPage = http(
      `vle/${language}/farmers/next-page`,
      'View next VLE farmers page',
      '/api/vle/farmers?page={{vle_farmers_next_page}}&limit=10',
      {},
      'GET',
    );
    const hasNextFarmersPage = condition(`vle/${language}/farmers/has-next-page`, 'Another farmer page exists?', [
      equals('vle_farmers_has_next', true),
    ]);
    const noMoreFarmers = text(`vle/${language}/farmers/no-more-pages`, 'No more farmer pages', t.noMoreFarmerPages);
    const farmerList = text(`vle/${language}/farmers/result`, 'VLE farmers', t.farmerList);
    vleMenu.connect('farmers', listFarmers);
    edge(listFarmers, farmerList);
    edge(farmerList, farmerPages.nodeId);
    farmerPages.connect('next', hasNextFarmersPage);
    farmerPages.connect('menu', vleMenu.nodeId);
    farmerPages.connect('add-order', farmerOrderForm);
    edge(hasNextFarmersPage, nextFarmersPage, undefined, true);
    edge(hasNextFarmersPage, noMoreFarmers, undefined, false);
    edge(nextFarmersPage, farmerList);
    edge(noMoreFarmers, farmerPages.nodeId);

    // Save farmer order
    const saveFarmerOrder = http(`vle/${language}/order/save`, 'Save farmer order', '/api/vle/farmers/orders', {
      mobile: '{{farmer_mobile}}',
      product: '{{product}}',
    });
    const orderSaved = condition(`vle/${language}/order/saved`, 'Order saved?', [
      equals('http_response.success', true),
      notEmpty('http_response.data.order_id'),
    ]);
    const orderSuccess = text(
      `vle/${language}/order/success`,
      'Order saved',
      'Order saved successfully. Order ID: {{http_response.data.order_id}}',
    );
    const orderFailed = text(
      `vle/${language}/order/failure`,
      'Order save failed',
      'We could not save the order. Please try again.',
    );
    edge(farmerOrderForm, saveFarmerOrder);
    edge(saveFarmerOrder, orderSaved);
    edge(orderSaved, orderSuccess, undefined, true);
    edge(orderSaved, orderFailed, undefined, false);
    edge(orderSuccess, vleMenu.nodeId);
    edge(orderFailed, vleMenu.nodeId);

    // Krishivan Tasks placeholder
    const tasksMenu = text(
      `vle/${language}/tasks/menu`,
      'Krishivan Tasks',
      'Krishivan Tasks feature coming soon. Please check back later.',
    );
    vleMenu.connect('tasks', tasksMenu);
    edge(tasksMenu, vleMenu.nodeId);
  }

  // Language routing after language selection
  const hindi = condition(
    'registration-services/hindi',
    'Continue in Hindi?',
    [equals('native_language', 'हिंदी'), equals('native_language', 'hindi')],
    'or',
  );
  const telugu = condition(
    'registration-services/telugu',
    'Continue in Telugu?',
    [equals('native_language', 'తెలుగు'), equals('native_language', 'telugu')],
    'or',
  );
  edge(hindi, serviceMenus.hi, undefined, true);
  edge(hindi, telugu, undefined, false);
  edge(telugu, serviceMenus.te, undefined, true);
  edge(telugu, serviceMenus.en, undefined, false);

  // FPO receives the upload prompt; VLE continues to the service menu.
  const fpoWelcomeLanguages = {
    '19b0b848-0763-40b8-94f4-5e1360f40434': 'en',
    [kannadaId('19b0b848-0763-40b8-94f4-5e1360f40434')]: 'kn',
    '20804977-a74d-4e8c-bd50-64d3b1064ee2': 'hi',
    'dd6c1d42-01f1-43fd-a630-4a9e3b89ec36': 'te',
  };
  const regularWelcomeLanguages = {
    'fee66286-c634-40af-8625-b88d3a7dc5b3': 'en',
    [kannadaId('fee66286-c634-40af-8625-b88d3a7dc5b3')]: 'kn',
    'c49d7141-f97c-4926-bdb6-5c6c0ecc294f': 'hi',
    '8f9e27b2-83d3-42ff-9f05-c84921ec42de': 'te',
  };
  for (const n of flow.nodes) {
    if (n.data.attributes?.message?.text?.body === '{{registration_welcome}}') {
      const fpoLanguage = fpoWelcomeLanguages[n.id];
      if (fpoLanguage) {
        // FPO: redirect to import prompt
        const importPrompt =
          fpoLanguage === 'en'
            ? 'd9dd4067-8559-4f77-9988-9940228a534a'
            : question(
                `import/${fpoLanguage}/upload`,
                `FPO lead upload (${fpoLanguage})`,
                'Please Import excel file for onboarding {{lead_import_role}} leads',
                'excel_file',
                'document',
              );
        const promptNode = node(importPrompt);
        promptNode.data.title = `Farmer upload (${fpoLanguage})`;
        promptNode.data.attributes.message.text.body =
          fpoLanguage === 'kn'
            ? '{{lead_import_role}} ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.'
            : 'Please Import excel file for onboarding {{lead_import_role}} leads';
        if (fpoLanguage === 'kn') promptNode.data.attributes.leadImportTemplate = true;
        promptNode.data.attributes.resumeOnFpoImport = true;
        redirect(n.id, importPrompt);
      } else {
        // VLE: redirect to service menu
        const language = regularWelcomeLanguages[n.id];
        redirect(n.id, serviceMenus[language]);
      }
    }
  }

  // Redirect existing "already exists" nodes to language menu
  for (const nodeId of [
    '82f4c893-a7ea-4fe9-b551-d8e7730e12bc',
    '5a0f6f4c-3d00-4f3b-977e-e2557926fa52',
    '708c9957-d4df-42f2-ae7d-9ef2969c7545',
    'd0136e35-35b2-4534-a728-45f80003c2d1',
  ]) {
    if (node(nodeId)) {
      node(nodeId).data.attributes.message.text.body = 'Welcome back to Krishivan.';
      redirect(nodeId, languageMenu.nodeId);
    }
  }

  // Remove obsolete, unreachable nodes.
  const reachable = new Set([trigger.id]);
  const pending = [trigger.id];
  while (pending.length) {
    const sourceId = pending.shift();
    for (const e of flow.edges.filter((e) => e.source === sourceId)) {
      if (!reachable.has(e.target)) {
        reachable.add(e.target);
        pending.push(e.target);
      }
    }
  }
  flow.nodes = flow.nodes.filter((n) => reachable.has(n.id));
  flow.edges = flow.edges.filter((e) => reachable.has(e.source) && reachable.has(e.target));
  // Interactive handles must be stored in edge JSON, because database rows have no sourceHandle column.
  for (const e of flow.edges) {
    const source = node(e.source);
    if (['@whatsapp/send-button-message', '@whatsapp/send-list-message'].includes(source.data.key)) {
      e.data = { ...e.data, button_id: e.sourceHandle, sourceHandle: e.sourceHandle };
    }
  }
  return flow;
}

if (require.main === module) {
  const output = path.join(__dirname, '..', 'krishivan-unified.flow.json');
  const flow = buildUnifiedFlow();
  fs.writeFileSync(output, `${JSON.stringify(flow, null, 2)}\n`);
  console.log(`Wrote ${output}: ${flow.nodes.length} nodes, ${flow.edges.length} edges.`);
}

module.exports = { buildUnifiedFlow };
