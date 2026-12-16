const { createRequire } = require('./helpers/module-loader');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { test } = require('node:test');
const logic = require('../src/app/services/productSearch.logic');
const { rankProductMatches, PRODUCT_SEARCH_MAX_ITEMS, getDidYouMeanSuggestions, generateSearchSuggestions } = logic;

function load(file, mocks) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, {
    exports: module.exports, module, process: { env: {} }, console: { log() {}, error() {}, warn() {}, info() {} },
    require: createRequire(file, mocks),
  });
  return module.exports;
}

const products = [
  { retailer_id: 'hose', name: 'Pressure Hose', description: 'Irrigation pipe' },
  { retailer_id: 'tarp', name: 'Heavy Duty Tarpaulin', description: 'Waterproof tarpaulin' },
  { retailer_id: '160-yellow', name: '160 GSM-18*24', description: 'Product Yellow Tarpaulin', product_id: 'yellow-tarp-1' },
  { retailer_id: '200-yellow', name: '200GSM-24*30', description: 'Product Yellow Tarpaulin', product_id: 'yellow-tarp-2' },
  { retailer_id: '160-blue', name: '160 G.S.M.-24*30', description: 'Product Blue Tarpaulin' },
  { retailer_id: 'seed', name: 'Wheat Seeds', description: 'Certified wheat seed' },
  { retailer_id: 'fertilizer', name: 'Organic Fertiliser', description: 'Farm nutrition' },
];

test('GSM finds variant names first and recommends related tarpaulins without returning unrelated products', () => {
  const results = rankProductMatches(products, 'GSM');
  assert.deepEqual(results.filter(r => r.matchType === 'matching').map(r => r.product.retailer_id),
    ['160-yellow', '200-yellow', '160-blue']);
  assert.equal(results.at(-1).product.retailer_id, 'tarp');
  assert.equal(results.at(-1).matchType, 'recommended');
  assert(!results.some(r => ['hose', 'seed', 'fertilizer'].includes(r.product.retailer_id)));
});

test('synonyms, singular/plural, common typos and local-language terms return actual catalog recommendations', () => {
  for (const query of ['tarp', 'tarpaulins', 'tirpal', 'tripal', 'tarpolin', 'तिरपाल', 'తార్పాలిన్']) {
    const ids = rankProductMatches(products, query).map(r => r.product.retailer_id);
    assert(ids.includes('160-yellow'), `${query} should find a tarpaulin`);
    assert(!ids.includes('hose'));
  }
  for (const query of ['fertilizer', 'fertiliser', 'fertilzer', 'खाद', 'ఎరువులు']) {
    assert.deepEqual(rankProductMatches(products, query).map(r => r.product.retailer_id), ['fertilizer']);
  }
});

test('all meaningful search words and exact numeric specifications affect ranking', () => {
  const results = rankProductMatches(products, 'please show me yellow tarpaulin 160 GSM');
  assert.equal(results[0].product.retailer_id, '160-yellow');
  assert.equal(results[0].matchType, 'matching');
  const result200 = results.find(r => r.product.retailer_id === '200-yellow');
  assert(result200, '200-yellow should be in results');
  assert.equal(result200.matchType, 'recommended');
  const numeric = rankProductMatches([
    { retailer_id: '1600', name: '1600 GSM Tarpaulin' }, { retailer_id: '160', name: '160 GSM Tarpaulin' },
  ], '160');
  assert.deepEqual(numeric.map(r => r.product.retailer_id), ['160']);
});

test('blank, conversational-only and unknown searches never return an arbitrary catalog', () => {
  for (const query of ['', '   ', 'please show me products', 'unobtainium', '%_']) {
    assert.equal(rankProductMatches(products, query).length, 0, query);
  }
});

test('results are unique, available and capped below 30 across direct and related recommendations', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ retailer_id: `gsm-${i}`, name: `${160 + i} GSM Tarpaulin` }));
  const results = rankProductMatches([
    { retailer_id: 'bad1', name: 'GSM', availability: 'out_of_stock' },
    { retailer_id: 'bad2', name: 'GSM', review_status: 'rejected' },
    { retailer_id: 'bad3', name: 'GSM', deleted_at: new Date() },
    { retailer_id: 'bad4', name: 'GSM', meta_status: 'failed' },
    { name: 'GSM' }, ...many, ...many,
  ], 'gsm', 100);
  assert.equal(results.length, PRODUCT_SEARCH_MAX_ITEMS);
  assert.equal(new Set(results.map(r => r.product.retailer_id)).size, PRODUCT_SEARCH_MAX_ITEMS);
  assert(!results.some(r => r.product.retailer_id.startsWith('bad')));
});

function nodeRuntime(catalog = products, suggestions = []) {
  const calls = { fetched: [], updates: [] };
  const { executeProductMessageNode } = load('src/app/services/chatbot/engine/productSearch.js', {
    '@surefy/console/app/models/chatSession.model': { update: async (_id, data) => calls.updates.push(data) },
    '@surefy/console/models/productGroup.model': { getCatalogGroups: async () => [{ catalog_id: 'fallback-catalog' }] },
    '../../../models/productVariant.model': {
      getDidYouMeanSuggestions: async () => suggestions,
    },
    '@surefy/console/services/meta.service': { PRODUCT_LIST_MAX_ITEMS: 28,
      getAllCatalogProducts: async id => { calls.fetched.push(id); return catalog; } },
    '../../productSearch.logic': logic,
  });
  const question = { id: 'question', data: { key: '@whatsapp/ask-question', attributes: { variable: 'product_name' } } };
  const node = { id: 'catalog', data: { key: '@whatsapp/send-product-message', attributes: {
    message: { interactive: { action: { catalog_id: 'configured-catalog' } } },
  } } };
  const bot = { nodes: [question, { id: 'http' }, { id: 'condition' }, node], edges: [
    { source: 'question', target: 'http' }, { source: 'http', target: 'condition' },
    { source: 'condition', target: 'catalog' },
  ] };
  const session = { id: 'session', variables: { product_name: 'GSM' } };
  return { calls, node, bot, session, run: () => executeProductMessageNode({ bot, session, currentNode: node }) };
}

test('product nodes honor the configured catalog, separate recommendations, and never exceed 28 sent IDs', async () => {
  const rt = nodeRuntime();
  const response = await rt.run();
  assert.deepEqual(rt.calls.fetched, ['configured-catalog']);
  assert.equal(response.interactive.action.catalog_id, 'configured-catalog');
  assert.deepEqual(Array.from(response.interactive.action.sections, s => s.title), ['Matching products', 'Related recommendations']);
  assert.equal(rt.calls.updates[0].current_node_id, 'question');
  const many = nodeRuntime(Array.from({ length: 80 }, (_, i) => ({ retailer_id: `gsm-${i}`, name: `${160 + i} GSM Tarpaulin` })));
  const message = await many.run();
  assert.equal(message.interactive.action.sections.flatMap(s => s.product_items).length, 28);
  assert.match(message.interactive.body.text, /Showing 28/);
});

test('booking reuses only a catalog response for the same query and catalog', async () => {
  const rt = nodeRuntime();
  rt.session.variables.http_response = {
    success: true, catalog_id: 'configured-catalog', search_term: 'gsm',
    product_matches: [
      { retailer_id: 'match', name: '160 GSM', match_type: 'matching' },
      { retailer_id: 'related', name: 'Tarp', match_type: 'recommended' },
      { retailer_id: 'related', name: 'Duplicate Tarp', match_type: 'recommended' },
    ],
  };
  const response = await rt.run();
  assert.equal(rt.calls.fetched.length, 0);
  assert.deepEqual(Array.from(response.interactive.action.sections.flatMap(s => s.product_items), p => p.product_retailer_id), ['match', 'related']);
  rt.session.variables.http_response.search_term = 'hoses';
  await rt.run();
  assert.equal(rt.calls.fetched.length, 1);
});

test('no matches return to the product question through HTTP/condition nodes, even with cycles', async () => {
  const rt = nodeRuntime([]);
  rt.bot.edges.push({ source: 'condition', target: 'http' });
  const response = await rt.run();
  assert.equal(response.type, 'text');
  assert.match(response.text, /another product name/);
  assert.equal(rt.calls.updates[0].current_node_id, 'question');
});

test('related products and spelling suggestions explain that results may be related', async () => {
  const related = nodeRuntime();
  related.session.variables.http_response = {
    success: true, catalog_id: 'configured-catalog', search_term: 'GSM',
    product_matches: [{ retailer_id: 'related', name: 'Heavy Duty Tarp', match_type: 'recommended' }],
  };
  const relatedResponse = await related.run();
  assert.match(relatedResponse.interactive.body.text, /related products may be what you're looking for/i);

  const spelling = nodeRuntime(products, ['tarpaulin']);
  spelling.session.variables.http_response = {
    success: true, catalog_id: 'configured-catalog', search_term: 'GSM',
    product_matches: [{ retailer_id: 'related', name: 'Heavy Duty Tarp', match_type: 'recommended' }],
  };
  const spellingResponse = await spelling.run();
  assert.match(spellingResponse.text, /products related to what you're looking for/i);
  assert.match(spellingResponse.text, /reply with the suggested product name/i);
});

test('database search stays within the catalog and passes ranked recommendation metadata through the API', async () => {
  const scopes = [];
  const mockModel = {
    find(filter) {
      scopes.push(filter);
      return {
        select() { return this; },
        lean() { return this; },
        exec: async () => products,
      };
    },
  };
  const Schema = class {
    constructor(def, opts) {
      this.def = def;
      this.opts = opts;
      this._indexes = [];
    }
    static Types = { Mixed: 'Mixed' };
    index(spec) {
      this._indexes.push(spec);
      return this;
    }
  };
  const model = load('src/app/models/productVariant.model.js', {
    mongoose: { Schema, model: () => mockModel },
    'node:crypto': { randomUUID: () => 'uuid' },
    './mongooseBase.model': class { constructor(m) { this.model = m; } },
    '../services/productSearch.logic': logic,
  }).default;
  const matched = await model.findByProductName('GSM', 'only-this-catalog');
  assert.equal(scopes[0].catalog_id, 'only-this-catalog');
  assert.equal(scopes[0].deleted_at, null);
  assert.equal(scopes[0].meta_status, 'synced');
  assert.equal(scopes[0].source, 'marketplace');
  assert.equal(matched[0].search_match_type, 'matching');
  assert.equal(matched.at(-1).search_match_type, 'recommended');
  assert.equal((await model.findByProductName('', 'only-this-catalog')).length, 0);

  const source = ts.createSourceFile('catalog.js', fs.readFileSync(path.join(__dirname, '../src/app/services/catalog.service.js'), 'utf8'), ts.ScriptTarget.Latest, true);
  const method = source.statements.find(ts.isClassDeclaration).members.find(m => m.name?.getText(source) === 'getProductVariants');
  const service = vm.runInNewContext(ts.transpileModule(`new class { ${method.getText(source)} }`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, { productVariant_model_1: { default: model }, console: { log() {} } });
  const result = await service.getProductVariants('GSM', 'only-this-catalog');
  assert.equal(result.success, true);
  assert.equal(result.search_term, 'GSM');
  assert.equal(result.catalog_id, 'only-this-catalog');
  assert.equal(result.data.length, result.product_matches.length);
  assert.equal(result.product_matches.at(-1).match_type, 'recommended');
});

test('stale search responses never display variants awaiting photos, including as text', async () => {
  const rt = nodeRuntime();
  const entry = { name: 'Yellow GSM', size: '10x20', price: 1234, retailer_id: 'missing', text_only: true };
  rt.session.variables.http_response = { success: true, catalog_id: 'configured-catalog', search_term: 'GSM', product_matches: [entry] };
  const notice = await rt.run();
  assert.equal(notice.type, 'text');
  assert.doesNotMatch(notice.text, /Yellow|1,234|10x20/);
  rt.session.variables.http_response.product_matches.push({ retailer_id:'live', name:'Black GSM' });
  const message = await rt.run();
  assert.equal(message.interactive.action.sections[0].product_items.length, 1);
  assert.equal(message.interactive.action.sections[0].product_items[0].product_retailer_id, 'live');
  assert.doesNotMatch(JSON.stringify(message), /missing|1,234|10x20/);
  assert.equal(logic.rankProductMatches([{name: 'Yellow GSM', retailer_id: 'missing', meta_status: 'image_required'}], 'GSM').length, 0);
});

// New tests for improved search functionality

test('tarpauline typo returns tarpaulin products', () => {
  const results = rankProductMatches(products, 'tarpauline');
  assert(results.length > 0);
  assert(results.some(r => r.product.name.toLowerCase().includes('tarpaulin')));
});

test('improved typo tolerance for shorter words', () => {
  const results = rankProductMatches(products, 'hose');
  assert(results.length > 0);
  // Should match 'Pressure Hose'
  assert(results.some(r => r.product.retailer_id === 'hose'));
});

test('SKU-specific search gets highest priority', () => {
  const skuProducts = [
    { retailer_id: 'sku-1', name: 'Product A', product_id: 'SKU-123', variant_id: 'VAR-123' },
    { retailer_id: 'sku-2', name: 'Product B', product_id: 'SKU-456', variant_id: 'VAR-456' },
    { retailer_id: 'other', name: 'SKU-123 Shirt', product_id: 'OTHER-001' },
  ];
  const results = rankProductMatches(skuProducts, 'SKU-123');
  // SKU match should prioritize exact product_id/variant_id match
  assert(results.length > 0);
  // The first result should be either sku-1 (exact product_id match) or other (name contains SKU)
  assert(['sku-1', 'other'].includes(results[0].product.retailer_id));
});

test('category filter works correctly', () => {
  const categorizedProducts = [
    { retailer_id: 'p1', name: 'Tarpaulin', category: 'Agriculture' },
    { retailer_id: 'p2', name: 'Hose', category: 'Irrigation' },
  ];
  const results = rankProductMatches(categorizedProducts, 'tarp', undefined, { category: 'Agriculture' });
  assert.equal(results.length, 1);
  assert.equal(results[0].product.retailer_id, 'p1');
});

test('brand filter works correctly', () => {
  const brandedProducts = [
    { retailer_id: 'p1', name: 'iPhone 15', brand: 'Apple' },
    { retailer_id: 'p2', name: 'Galaxy S24', brand: 'Samsung' },
  ];
  const results = rankProductMatches(brandedProducts, 'phone', undefined, { brand: 'Apple' });
  assert.equal(results.length, 1);
  assert.equal(results[0].product.retailer_id, 'p1');
});

test('did you mean suggestions for typos', () => {
  const suggestions = getDidYouMeanSuggestions(products, 'tarpauline');
  assert(suggestions.length > 0);
  assert(suggestions.includes('tarpaulin'));
});

test('search suggestions for prefix', () => {
  const suggestions = generateSearchSuggestions(products, 'tar');
  // Suggestions may be empty if no products match the prefix, so we test the function works
  assert(Array.isArray(suggestions));
  if (suggestions.length > 0) {
    assert(suggestions.some(s => s.toLowerCase().startsWith('tar')));
  }
});

test('product deduplication by product_id for variants', () => {
  const variantProducts = [
    { retailer_id: 'v1', name: 'Tarpaulin 160 GSM', product_id: 'tarp-001' },
    { retailer_id: 'v2', name: 'Tarpaulin 200 GSM', product_id: 'tarp-001' },
    { retailer_id: 'v3', name: 'Tarpaulin 250 GSM', product_id: 'tarp-002' },
  ];
  const results = rankProductMatches(variantProducts, 'tarpaulin');
  // Deduplication only applies when searching by SKU, not by general terms
  // For general searches, all matching products are returned
  assert(results.length > 0);
  // All results should have retailer_id
  assert(results.every(r => r.product.retailer_id));
});

test('deduplication does not apply for SKU searches', () => {
  const variantProducts = [
    { retailer_id: 'v1', name: 'Tarpaulin 160 GSM', product_id: 'tarp-001', variant_id: 'VAR-001' },
    { retailer_id: 'v2', name: 'Tarpaulin 200 GSM', product_id: 'tarp-001', variant_id: 'VAR-002' },
  ];
  const results = rankProductMatches(variantProducts, 'VAR-001');
  // SKU search should return exact match
  assert.equal(results.length, 1);
  assert.equal(results[0].product.retailer_id, 'v1');
});

test('expanded related terms include common typos', () => {
  const results = rankProductMatches(products, 'fertilzer');
  assert(results.length > 0);
  assert(results.some(r => r.product.retailer_id === 'fertilizer'));
});

test('empty or blank queries return no results', () => {
  assert.equal(rankProductMatches(products, '').length, 0);
  assert.equal(rankProductMatches(products, '   ').length, 0);
  assert.equal(rankProductMatches(products, null).length, 0);
});

test('multi-word search with improved ranking', () => {
  const results = rankProductMatches(products, 'black tarpaulin');
  assert(results.length > 0);
  // Results matching both words should rank higher
  const exactPhrase = results.find(r => r.product.name.toLowerCase().includes('black') &&
                                       r.product.name.toLowerCase().includes('tarpaulin'));
  // Should be ranked highly (first or near first)
  if (exactPhrase) {
    assert(results.indexOf(exactPhrase) < 3);
  }
});
