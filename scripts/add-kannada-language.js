const { v5: uuid } = require('uuid');
const kannadaId = (value) => uuid(`https://krishivan.com/flows/kannada/v1/${value}`, uuid.URL);
const registrationLanguageId = '3f7e0e2e-1ff7-4f43-8508-54747fbecb5d';
const englishStart = 'c1e2d5fc-97c6-4589-a477-03642c3e7c32';
const registrationCopy = {
  'Please enter your name': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
  'please enter your email': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.',
  'Please enter your email': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.',
  'Please enter your location': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸ್ಥಳವನ್ನು ಹಂಚಿಕೊಳ್ಳಿ.',
  'Pleas enter your profile photo': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರೊಫೈಲ್ ಫೋಟೋವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
  'Please enter your gst number': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ GST ಸಂಖ್ಯೆಯನ್ನು ನಮೂದಿಸಿ.',
  '{{http_response_message}}\n\nPlease enter your gst number':
    'GST ಸಂಖ್ಯೆಯನ್ನು ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸರಿಯಾದ GST ಸಂಖ್ಯೆಯನ್ನು ಮತ್ತೆ ನಮೂದಿಸಿ.',
  'Registration could not be completed. {{http_response_message}}':
    'ನೋಂದಣಿಯನ್ನು ಪೂರ್ಣಗೊಳಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  'We could not check your registration. Please try again in a few minutes.':
    'ನಿಮ್ಮ ನೋಂದಣಿಯನ್ನು ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಲವು ನಿಮಿಷಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  'User Already Exists': 'ನೀವು ಈಗಾಗಲೇ ನೋಂದಾಯಿಸಿಕೊಂಡಿದ್ದೀರಿ. ಕೃಷಿವನ್‌ಗೆ ಮತ್ತೆ ಸ್ವಾಗತ!',
  'Please Import excel file for onboarding fpo leads':
    'FPO ಸಂಪರ್ಕಗಳನ್ನು ಸೇರಿಸಲು ದಯವಿಟ್ಟು ಪೂರ್ಣಗೊಳಿಸಿದ Excel ಕಡತವನ್ನು ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
  'Please Select your Role': 'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪಾತ್ರವನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
  'Select your role': 'ಪಾತ್ರ ಆಯ್ಕೆಮಾಡಿ',
  Farmer: 'ರೈತ',
  Trader: 'ವ್ಯಾಪಾರಿ',
  'Agri-Transport': 'ಕೃಷಿ ಸಾರಿಗೆ ಸೇವೆ',
  'Micro-Entrepreneur': 'ಕಿರು ಉದ್ಯಮಿ',
  FPO: 'ರೈತ ಉತ್ಪಾದಕ ಸಂಘ (FPO)',
  VLE: 'VLE',
  'Agri-Machine': 'ಕೃಷಿ ಯಂತ್ರ ಸೇವೆ',
  'Agri Input Supplier': 'ಕೃಷಿ ಪರಿಕರ ಪೂರೈಕೆದಾರ',
  Livestock: 'ಪಶುಪಾಲಕ',
};
function choices(node) {
  const action = node.data.attributes.message.interactive.action;
  return action.buttons?.map((button) => button.reply) || action.sections.flatMap((section) => section.rows);
}
function makeLanguageList(node, rows) {
  node.data.key = '@whatsapp/send-list-message';
  node.data.attributes.variable = 'native_language';
  node.data.attributes.message = {
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: 'Welcome to Krishivan. Please select your preferred language.\nನಿಮ್ಮ ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.' },
      action: {
        button: 'Choose language',
        sections: [
          { title: 'Languages / ಭಾಷೆಗಳು', rows: rows.map(({ id, title }) => ({ id, title, description: '' })) },
        ],
      },
    },
  };
}
function addKannadaRegistration(input) {
  const flow = JSON.parse(JSON.stringify(input));
  const language = flow.nodes.find((node) => node.id === registrationLanguageId);
  if (!language) throw new Error('Registration language menu not found');
  if (choices(language).some((row) => row.title === 'ಕನ್ನಡ')) return flow;
  const pending = [englishStart],
    originals = new Set(pending);
  while (pending.length) {
    const current = pending.shift();
    for (const edge of flow.edges.filter((edge) => edge.source === current)) {
      if (!originals.has(edge.target)) {
        originals.add(edge.target);
        pending.push(edge.target);
      }
    }
  }
  const identifiers = new Map([...originals].map((id) => [id, kannadaId(id)]));
  for (const node of flow.nodes.filter((node) => originals.has(node.id))) {
    if (node.data.attributes?.message?.interactive)
      for (const row of choices(node)) identifiers.set(row.id, `registration/kn/${row.id}`);
  }
  const rewrite = (value) => {
    if (typeof value === 'string') {
      for (const [oldId, newId] of identifiers) value = value.split(oldId).join(newId);
      return value;
    }
    if (Array.isArray(value)) return value.map(rewrite);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewrite(item)]));
    return value;
  };
  const translate = (value) => {
    if (typeof value === 'string') return registrationCopy[value] ?? value;
    if (Array.isArray(value)) return value.map(translate);
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, translate(item)]));
    return value;
  };
  const newNodes = flow.nodes
    .filter((node) => originals.has(node.id))
    .map((original) => {
      const node = rewrite(original);
      node.data.locale = 'kn';
      node.data.title = `${original.data.title} (kn)`;
      delete node.data.dataOut;
      node.selected = false;
      node.dragging = false;
      node.position = { x: (node.position?.x || 0) + 16000, y: node.position?.y || 0 };
      if (node.data.attributes?.message) node.data.attributes.message = translate(node.data.attributes.message);
      if (node.data.attributes?.variable === 'excel_file') node.data.attributes.leadImportTemplate = true;
      return node;
    });
  const newEdges = flow.edges
    .filter((edge) => originals.has(edge.source))
    .map((original) => ({ ...rewrite(original), id: kannadaId(`edge/${original.id}`) }));
  flow.nodes.push(...newNodes);
  flow.edges.push(...newEdges);
  const handle = 'registration-language/kn';
  flow.edges.push({
    id: kannadaId('registration-language/edge'),
    source: language.id,
    target: kannadaId(englishStart),
    sourceHandle: handle,
    targetHandle: 'in',
    data: { sourceHandle: handle, button_id: handle, row_id: handle, targetHandle: 'in' },
  });
  makeLanguageList(language, [
    ...choices(language).map((row) => ({ ...row, title: row.title === 'తెలుగులో' ? 'తెలుగు' : row.title })),
    { id: handle, title: 'ಕನ್ನಡ' },
  ]);
  return flow;
}
module.exports = { addKannadaRegistration, kannadaId, makeLanguageList, choices };
if (require.main === module) {
  const fs = require('node:fs'),
    path = require('node:path');
  const file = path.join(__dirname, '../customer-registration.fixed.json');
  fs.writeFileSync(file, JSON.stringify(addKannadaRegistration(JSON.parse(fs.readFileSync(file))), null, 2) + '\n');
}
