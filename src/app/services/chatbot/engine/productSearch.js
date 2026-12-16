"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.executeProductMessageNode = void 0;
exports.searchProducts = searchProducts;
const chatSession_model_1 = __importDefault(require("../../../models/chatSession.model.js"));
const productGroup_model_1 = __importDefault(require("../../../models/productGroup.model.js"));
const meta_service_1 = __importStar(require("../../meta.service.js"));
const productSearch_logic_1 = require("../../productSearch.logic");
const productVariant_model_1 = __importDefault(require("../../../models/productVariant.model.js"));
// Meta product_list limits
const MAX_PRODUCTS = meta_service_1.PRODUCT_LIST_MAX_ITEMS;
const HEADER_MAX = 60;
const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
const catalogCache = new Map();
/**
 * Send Product Message node
 * - retailerId set  → send that single product
 * - retailerId empty → search the Meta catalog with the customer's last answer
 *   and send at most 28 matching/recommended products for the WhatsApp cart
 */
const executeProductMessageNode = async ({ bot, session, currentNode }) => {
    const attrs = currentNode.data?.attributes || {};
    const catalogId = attrs.catalogId || attrs.message?.interactive?.action?.catalog_id || (await resolveCatalogId(bot));
    if (!catalogId) {
        console.error("❌ Product message: no catalog id configured for bot", bot.id);
        return { type: "text", text: "Products are not available right now. Please try again later." };
    }
    if (attrs.retailerId) {
        return {
            type: "interactive",
            interactive: {
                type: "product",
                body: { text: attrs.body || "Tap to view this product" },
                ...(attrs.footer ? { footer: { text: attrs.footer } } : {}),
                action: { catalog_id: catalogId, product_retailer_id: attrs.retailerId },
            },
        };
    }
    const questionNode = findPreviousQuestionNode(bot, currentNode);
    const searchTerm = String(session.variables?.[attrs.searchVariable] ??
        session.variables?.[questionNode?.data?.attributes?.variable] ??
        session.last_message ??
        "").trim();
    let matches = [];
    try {
        // The booking flow already queried the local catalog through check-category.
        // Reuse that response only for this exact search and catalog, preserving rank.
        const response = session.variables?.http_response;
        if (response?.success === true && response.catalog_id === catalogId &&
            (0, productSearch_logic_1.normalizeProductSearch)(response.search_term) === (0, productSearch_logic_1.normalizeProductSearch)(searchTerm) &&
            Array.isArray(response.product_matches)) {
            const seen = new Set();
            matches = response.product_matches.filter((product) => {
                if (product.text_only || !product.retailer_id || seen.has(product.retailer_id))
                    return false;
                seen.add(product.retailer_id);
                return true;
            }).slice(0, MAX_PRODUCTS).map((product) => ({
                product, matchType: product.match_type === 'recommended' ? 'recommended' : 'matching', score: 0,
            }));
        }
        else {
            matches = (0, productSearch_logic_1.rankProductMatches)(await getCatalogProducts(catalogId), searchTerm, MAX_PRODUCTS);
        }
    }
    catch (error) {
        console.error("❌ Catalog search failed:", error?.response?.data || error.message);
    }
    console.log(`🔎 Catalog search "${searchTerm}" → ${matches.length} recommendation(s) (catalog_id: ${catalogId})`);

    // Check for "Did you mean" suggestions if no exact matches but we have related products
    const hasExactMatches = matches.some(m => m.matchType === 'matching');
    let didYouMean = [];
    if (!hasExactMatches && matches.length > 0) {
        didYouMean = await productVariant_model_1.default.getDidYouMeanSuggestions(searchTerm, catalogId, 3);
    }

    // No match: stay on the question so the next reply is searched again
    if (matches.length === 0) {
        if (questionNode) {
            await chatSession_model_1.default.update(session.id, { current_node_id: questionNode.id });
        }
        return {
            type: "text",
            text: `🔍 I couldn't find any products related to "${searchTerm}".\n\n💡 Try:\n• Typing a different product name\n• Checking the spelling\n• Using a simpler term like "tarpaulin" or "fertilizer"\n• Type "menu" to see all categories`,
        };
    }

    // If we have "Did you mean" suggestions but no exact matches, show them first
    if (!hasExactMatches && didYouMean.length > 0) {
        if (questionNode) {
            await chatSession_model_1.default.update(session.id, { current_node_id: questionNode.id });
        }
        const suggestionText = didYouMean.length === 1
            ? `Did you mean "${didYouMean[0]}"?`
            : `Did you mean one of these: ${didYouMean.map(s => `"${s}"`).join(', ')}?`;
        return {
            type: "text",
            text: `🔍 I couldn't find an exact match for "${searchTerm}", but I may have found products related to what you're looking for.\n\n💡 ${suggestionText}\n\nReply with the suggested product name to search again, or type "menu" to see all categories.`,
        };
    }
    // Continue the flow if the builder connected a next node, otherwise allow another search
    const nextEdge = bot.edges.find((e) => e.source === currentNode.id);
    const nextNodeId = nextEdge?.target || questionNode?.id;
    if (nextNodeId) {
        await chatSession_model_1.default.update(session.id, { current_node_id: nextNodeId });
    }
    const shown = matches.slice(0, MAX_PRODUCTS);
    let bodyText = attrs.body;
    if (!bodyText) {
        if (hasExactMatches) {
            bodyText = `✅ Found ${shown.length} product(s) for "{{search}}"\n\nTap "View items" to see details and add to cart.`;
        } else if (didYouMean.length > 0) {
            bodyText = `📋 I couldn't find an exact match for "{{search}}", but these related products may be what you're looking for.\n\n💡 Did you mean "${didYouMean[0]}"?\n\nTap "View items" to see details.`;
        } else {
            bodyText = `📋 I couldn't find an exact match for "{{search}}", but these related products may be what you're looking for.\n\nTap "View items" to see details and add to cart.`;
        }
    }
    const body = bodyText.replace(/\{\{\s*search\s*\}\}/g, searchTerm);
    return {
        type: "interactive",
        interactive: {
            type: "product_list",
            header: { type: "text", text: truncate(attrs.header || `Results for "${searchTerm}"`, HEADER_MAX) },
            body: { text: body },
            ...(attrs.footer ? { footer: { text: attrs.footer } } : {}),
            action: {
                catalog_id: catalogId,
                sections: buildSections(shown),
            },
        },
    };
};
exports.executeProductMessageNode = executeProductMessageNode;
/**
 * Shared matching rules for the local catalog API and Meta catalog fallback.
 */
function searchProducts(products, searchTerm) {
    return (0, productSearch_logic_1.rankProductMatches)(products, searchTerm, MAX_PRODUCTS).map(match => match.product);
}
async function getCatalogProducts(catalogId) {
    const cached = catalogCache.get(catalogId);
    if (cached && cached.expiresAt > Date.now())
        return cached.products;
    const products = await meta_service_1.default.getAllCatalogProducts(catalogId);
    catalogCache.set(catalogId, { products, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS });
    return products;
}
async function resolveCatalogId(bot) {
    const groups = await productGroup_model_1.default.getCatalogGroups(bot.company_id, bot.user_id);
    return groups.find((g) => g.catalog_id)?.catalog_id || process.env.META_CATALOG_ID;
}
function findPreviousQuestionNode(bot, node) {
    const visited = new Set([node.id]);
    let targets = [node.id];
    while (targets.length) {
        const previous = bot.edges.filter((edge) => targets.includes(edge.target) && !visited.has(edge.source))
            .map((edge) => bot.nodes.find((candidate) => candidate.id === edge.source)).filter(Boolean);
        const question = previous.find((candidate) => candidate.data?.key === '@whatsapp/ask-question');
        if (question)
            return question;
        targets = previous.map((candidate) => candidate.id);
        targets.forEach((id) => visited.add(id));
    }
    return undefined;
}
function buildSections(matches) {
    return ['matching', 'recommended'].map(matchType => ({
        title: matchType === 'matching' ? 'Matching products' : 'Related recommendations',
        product_items: matches.filter(match => match.matchType === matchType)
            .map(match => ({ product_retailer_id: match.product.retailer_id })),
    })).filter(section => section.product_items.length);
}
function truncate(value, max) {
    return value.length > max ? value.slice(0, max - 1) + "…" : value;
}
