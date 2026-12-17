const fs = require('node:fs');
const { buildUnifiedFlow } = require('./build-unified-flow');
const { choices, makeLanguageList, kannadaId } = require('./add-kannada-language');

/** Add Kannada to an exported service bot without remapping existing node or reply IDs. */
function addKannadaToSavedFlow(input) {
  const flow = structuredClone(input);
  const menus = flow.nodes.filter(
    (node) => node.data.attributes?.variable === 'native_language' && choices(node).length,
  );
  if (menus.length !== 2) throw new Error('Expected registration and service language menus');
  const service = menus.find((node) => choices(node).some((row) => row.id === 'service-language/en'));
  const registration = menus.find((node) => node !== service);
  if (!service || !registration) throw new Error('Could not identify both language menus');
  const existing = menus.filter((node) => choices(node).some((row) => row.title === 'ಕನ್ನಡ'));
  if (existing.length === 2) return flow;
  if (existing.length) throw new Error('Partial Kannada update found; inspect the saved flow before proceeding');
  const unique = (values, label) => {
    const distinct = [...new Set(values.filter(Boolean))];
    if (distinct.length !== 1) throw new Error(`Expected one ${label}`);
    return distinct[0];
  };
  const attributes = flow.nodes.map((node) => node.data.attributes || {});
  const apiBaseUrl = unique(
    attributes.map((a) => a.url?.match(/^(.*)\/v1\/auth\/check-user\/?$/)?.[1]),
    'API base URL',
  );
  const gstUrl = unique(
    attributes.map((a) => (a.url?.includes('/verify-gstin') ? a.url : null)),
    'GST endpoint',
  );
  const catalogId = unique(
    attributes.map((a) => a.catalogId || a.message?.interactive?.action?.catalog_id),
    'catalog',
  );
  const phoneNumberId = unique(flow.phoneNumberIds || [], 'receiving phone number');
  const generated = buildUnifiedFlow({ apiBaseUrl, catalogId, phoneNumberId });
  const nodes = generated.nodes.filter((node) => node.data.locale === 'kn');
  const ids = new Set(nodes.map((node) => node.id));
  const edges = generated.edges.filter((edge) => ids.has(edge.source));
  if (edges.some((edge) => !ids.has(edge.target))) throw new Error('Kannada branch has an external dependency');
  const originalIds = new Set(flow.nodes.map((node) => node.id));
  if (nodes.some((node) => originalIds.has(node.id))) throw new Error('Kannada node ID collision');
  for (const node of nodes) if (node.data.attributes?.url?.includes('/verify-gstin')) node.data.attributes.url = gstUrl;
  flow.nodes.push(...nodes);
  flow.edges.push(...edges);
  for (const menu of menus) {
    const optionId = menu === service ? 'service-language/kn' : 'registration-language/kn';
    const sourceEdge = generated.edges.find((edge) => edge.data?.button_id === optionId);
    if (!sourceEdge || !ids.has(sourceEdge.target)) throw new Error('Kannada language route missing');
    makeLanguageList(menu, [...choices(menu), { id: optionId, title: 'ಕನ್ನಡ' }]);
    flow.edges.push({ ...sourceEdge, id: kannadaId(`saved-edge/${menu.id}`), source: menu.id });
  }
  const allIds = new Set(flow.nodes.map((node) => node.id));
  if (
    new Set(flow.edges.map((edge) => edge.id)).size !== flow.edges.length ||
    flow.edges.some((edge) => !allIds.has(edge.source) || !allIds.has(edge.target))
  ) {
    throw new Error('Updated flow contains duplicate edges or dangling connections');
  }
  return flow;
}
module.exports = { addKannadaToSavedFlow };
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || input === output)
    throw new Error('Usage: node scripts/add-kannada-to-saved-flow.js <export.json> <updated.json>');
  fs.writeFileSync(
    output,
    JSON.stringify(addKannadaToSavedFlow(JSON.parse(fs.readFileSync(input, 'utf8'))), null, 2) + '\n',
    { flag: 'wx' },
  );
}
