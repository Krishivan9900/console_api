"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRODUCT_SEARCH_MAX_ITEMS = void 0;
exports.normalizeProductSearch = normalizeProductSearch;
exports.rankProductMatches = rankProductMatches;
exports.generateSearchSuggestions = generateSearchSuggestions;
exports.getDidYouMeanSuggestions = getDidYouMeanSuggestions;
// Keep the complete WhatsApp recommendation list below 30, across all sections.
exports.PRODUCT_SEARCH_MAX_ITEMS = 28;
const STOP_WORDS = new Set(('i a an the to for of and or in on me my want need book buy order please show some get give ' +
    'looking would like have search find recommend recommendations related product products item items with can you do is are').split(' '));
// Catalog vocabulary, not generated products. Extend these groups as new product
// families are added; GSM itself remains a specification rather than a synonym.
// Expanded with common typos and regional variations
const RELATED_TERMS = [
    ['tarpaulin', 'tarpaulins', 'tarp', 'tarps', 'tirpal', 'tripal', 'tarpoline', 'tarpulin', 'tarpauln', 'tarpauline', 'truline', 'trulines', 'trupline', 'truplines', 'तिरपाल', 'తార్పాలిన్'],
    ['fertilizer', 'fertilizers', 'fertiliser', 'fertilisers', 'fertilzer', 'khad', 'खाद', 'उर्वरक', 'ఎరువులు'],
    ['seed', 'seeds', 'beej', 'बीज', 'విత్తనాలు'],
    ['hose', 'hoses', 'pipe', 'pipes', 'hoze', 'नली', 'పైపు'],
    ['sprayer', 'sprayers', 'spraying', 'sprayr', 'स्प्रेयर', 'స్ప్రేయర్'],
    ['tractor', 'tractors', 'traktor', 'ट्रैक्टर', 'ట్రాక్టర్'],
    ['iphone', 'apple phone', 'apple', 'ios phone'],
    ['samsung', 'samsng', 'samsug', 'android phone', 'galaxy'],
    ['headphone', 'headphones', 'headfones', 'earphone', 'earphones'],
];
function normalizeProductSearch(value) {
    return String(value ?? '').normalize('NFKC').toLowerCase()
        .replace(/\bg\s*\.\s*s\s*\.\s*m\b\.?/g, 'gsm')
        .replace(/([0-9])([a-z])/g, '$1 $2').replace(/([a-z])([0-9])/g, '$1 $2')
        .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}
function words(value) {
    return normalizeProductSearch(value).split(/\s+/).filter(Boolean);
}
function singular(word) {
    return word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}
function literalMatch(candidate, term) {
    if (/^\d+$/.test(term))
        return candidate === term;
    return candidate === term || singular(candidate) === singular(term) ||
        (term.length >= 4 && candidate.startsWith(term));
}
/** Small edit distance for spelling mistakes; never apply it to numeric specs. */
function typoMatch(candidate, term) {
    if (!/^[a-z]+$/.test(candidate) || !/^[a-z]+$/.test(term) || Math.min(candidate.length, term.length) < 4)
        return false;
    // More flexible edit distance based on word length
    const maxEdits = Math.min(candidate.length, term.length) >= 8 ? 3 :
                    Math.min(candidate.length, term.length) >= 6 ? 2 : 1;
    if (Math.abs(candidate.length - term.length) > maxEdits)
        return false;
    let previous = Array.from({ length: term.length + 1 }, (_, i) => i);
    for (let i = 1; i <= candidate.length; i++) {
        const row = [i];
        for (let j = 1; j <= term.length; j++)
            row[j] = Math.min(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + (candidate[i - 1] === term[j - 1] ? 0 : 1));
        if (Math.min(...row) > maxEdits)
            return false;
        previous = row;
    }
    return previous[term.length] <= maxEdits;
}

/** Calculate edit distance between two strings for "Did you mean" suggestions */
function editDistance(a, b) {
    const matrix = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
    for (let j = 0; j <= b.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            matrix[i][j] = Math.min(
                matrix[i - 1][j] + 1,
                matrix[i][j - 1] + 1,
                matrix[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        }
    }
    return matrix[a.length][b.length];
}
function concepts(tokens, fuzzy = false) {
    return new Set(RELATED_TERMS.flatMap((group, index) => group.some(alias => tokens.some(token => literalMatch(token, alias) || (fuzzy && typoMatch(token, alias)))) ? [index] : []));
}
function isAvailable(product) {
    const availability = normalizeProductSearch(product.availability).replace(/ /g, '');
    return product.retailer_id && !product.deleted_at &&
        !['outofstock', 'discontinued', 'unavailable'].includes(availability) &&
        !product.text_only && !['rejected', 'failed', 'pending', 'image required'].includes(normalizeProductSearch(product.meta_status)) &&
        normalizeProductSearch(product.review_status) !== 'rejected';
}
/** Generate "Did you mean" suggestions based on product names */
function getDidYouMeanSuggestions(products, searchTerm, maxSuggestions = 3) {
    const query = words(String(searchTerm ?? '').slice(0, 256));
    if (query.length === 0 || query.length > 3)
        return [];

    const suggestions = new Map();
    const threshold = Math.max(2, Math.floor(query[0].length / 3));

    for (const product of products.filter(isAvailable)) {
        const name = words(product.name);
        for (const queryWord of query) {
            for (const nameWord of name) {
                if (literalMatch(nameWord, queryWord))
                    continue; // Already exact match

                const dist = editDistance(queryWord, nameWord);
                if (dist <= threshold && dist > 0) {
                    const key = nameWord;
                    const existing = suggestions.get(key);
                    if (!existing || dist < existing.distance) {
                        suggestions.set(key, { word: nameWord, distance: dist, product });
                    }
                }
            }
        }
    }

    // Also check RELATED_TERMS for suggestions
    for (const group of RELATED_TERMS) {
        for (const term of group) {
            for (const queryWord of query) {
                const dist = editDistance(queryWord, term);
                if (dist <= threshold && dist > 0) {
                    const key = term;
                    const existing = suggestions.get(key);
                    if (!existing || dist < existing.distance) {
                        suggestions.set(key, { word: term, distance: dist, isSynonym: true });
                    }
                }
            }
        }
    }

    return Array.from(suggestions.values())
        .sort((a, b) => a.distance - b.distance)
        .slice(0, maxSuggestions)
        .map(s => s.word);
}

/** Generate search suggestions from product names, brands, and categories */
function generateSearchSuggestions(products, prefix, maxSuggestions = 5) {
    const normalizedPrefix = normalizeProductSearch(prefix).trim();
    if (normalizedPrefix.length < 2)
        return [];

    const suggestions = new Set();
    const prefixLower = normalizedPrefix.toLowerCase();

    for (const product of products.filter(isAvailable)) {
        // Check product name
        const name = normalizeProductSearch(product.name);
        if (name.toLowerCase().startsWith(prefixLower) && name !== prefixLower) {
            suggestions.add(name);
        }

        // Check brand
        if (product.brand) {
            const brand = normalizeProductSearch(product.brand);
            if (brand.toLowerCase().startsWith(prefixLower) && brand !== prefixLower) {
                suggestions.add(brand);
            }
        }

        // Check category
        if (product.category) {
            const category = normalizeProductSearch(product.category);
            if (category.toLowerCase().startsWith(prefixLower) && category !== prefixLower) {
                suggestions.add(category);
            }
        }

        if (suggestions.size >= maxSuggestions * 2)
            break;
    }

    return Array.from(suggestions).slice(0, maxSuggestions);
}

/** Rank literal matches first, then synonyms, spelling corrections and related variants. */
function rankProductMatches(products, searchTerm, limit = exports.PRODUCT_SEARCH_MAX_ITEMS, filters = {}) {
    const { category, sub_category, brand, min_price, max_price } = filters;
    console.log(`🔍 rankProductMatches: searchTerm="${searchTerm}", products=${products.length}, filters=`, JSON.stringify(filters));
    const query = [...new Set(words(String(searchTerm ?? '').slice(0, 256))
            .filter(word => !STOP_WORDS.has(word) && (word.length >= 2 || /^\d+$/.test(word))))].slice(0, 20);
    console.log(`🔍 Query tokens: [${query.join(', ')}]`);
    if (!query.length)
        return [];
    const queryConcepts = concepts(query, true);
    const numeric = query.filter(token => /^\d+$/.test(token));
    const text = query.filter(token => !/^\d+$/.test(token));

    // Check if query looks like a SKU (alphanumeric with possible dashes)
    const looksLikeSku = query.length === 1 && /^[a-z0-9-]+$/i.test(query[0]) && query[0].length >= 4;

    // Apply filters
    const filteredProducts = products.filter(product => {
        if (!isAvailable(product))
            return false;
        if (category && product.category !== category)
            return false;
        if (sub_category && product.sub_category !== sub_category)
            return false;
        if (brand && product.brand !== brand)
            return false;
        if (min_price && product.price && product.price < min_price)
            return false;
        if (max_price && product.price && product.price > max_price)
            return false;
        return true;
    });

    const candidates = filteredProducts.map((product, index) => {
        const name = words(product.name);
        const other = words([product.brand, product.category, product.sub_category, product.description, product.size, product.color, product.retailer_id, product.variant_id, product.product_id].join(' '));
        const all = [...name, ...other];
        const literal = query.filter(term => all.some(word => literalMatch(word, term)));
        const fuzzy = text.filter(term => name.some(word => typoMatch(word, term)));
        const families = concepts(all);
        const hasConcept = [...queryConcepts].some(family => families.has(family));
        const specificationsMatch = numeric.every(term => all.includes(term));

        // SKU-specific matching (exact match gets highest priority)
        const skuMatch = looksLikeSku && (product.retailer_id?.toLowerCase() === query[0].toLowerCase() ||
            product.variant_id?.toLowerCase() === query[0].toLowerCase() ||
            product.product_id?.toLowerCase() === query[0].toLowerCase());

        const matchesText = text.some(term => all.some(word => literalMatch(word, term))) || fuzzy.length > 0 || hasConcept;
        const matching = literal.length === query.length || skuMatch;
        const eligible = text.length ? matchesText : specificationsMatch;

        // Improved scoring with stronger exact match bonuses
        const phraseBonus = name.join(' ').includes(query.join(' ')) ? 30 : 0;
        const exactNameBonus = name.join(' ') === query.join(' ') ? 50 : 0;
        const skuBonus = skuMatch ? 100 : 0;

        const score = skuBonus + exactNameBonus + phraseBonus +
            query.reduce((total, term) => total + (name.some(word => literalMatch(word, term)) ? 15 :
            other.some(word => literalMatch(word, term)) ? 5 : 0), 0) +
            fuzzy.length * 3 + (hasConcept ? 4 : 0) + (specificationsMatch ? numeric.length * 8 : 0);

        if (eligible || matching) {
            console.log(`  ✓ Product "${product.name}": matching=${matching}, eligible=${eligible}, score=${score}, literal=[${literal.join(',')}], fuzzy=[${fuzzy.join(',')}], hasConcept=${hasConcept}`);
        }

        return { product, index, families, matching, eligible, score, skuMatch };
    });
    // One-hop expansion from actual matched catalog products. For example a GSM
    // variant described as a tarpaulin also recommends tarps without GSM in the name.
    const relatedFamilies = new Set(queryConcepts);
    const relatedProductIds = new Set();
    for (const candidate of candidates.filter(candidate => candidate.matching)) {
        candidate.families.forEach(family => relatedFamilies.add(family));
        if (candidate.product.product_id)
            relatedProductIds.add(candidate.product.product_id);
    }
    const seen = new Set();
    const seenProductIds = new Set(); // Track parent product IDs for variant deduplication
    const finalResults = candidates.filter(candidate => candidate.eligible ||
        (text.length > 0 && ([...candidate.families].some(family => relatedFamilies.has(family)) ||
            (candidate.product.product_id && relatedProductIds.has(candidate.product.product_id)))))
        .sort((a, b) => Number(b.skuMatch) - Number(a.skuMatch) ||
            Number(b.matching) - Number(a.matching) || b.score - a.score || a.index - b.index)
        .filter(({ product }) => {
        const id = String(product.retailer_id).trim();
        if (!id || seen.has(id))
            return false;
        // If this is a variant of a product we've already shown, skip it
        // unless we're showing SKUs which should show all variants
        if (!looksLikeSku && product.product_id && seenProductIds.has(product.product_id))
            return false;
        seen.add(id);
        if (product.product_id)
            seenProductIds.add(product.product_id);
        return true;
    })
        .slice(0, Math.max(0, Math.min(limit, exports.PRODUCT_SEARCH_MAX_ITEMS)))
        .map(({ product, matching, score }) => ({ product, matchType: matching ? 'matching' : 'recommended', score }));

    console.log(`🔍 Final results: ${finalResults.length} products (matching: ${finalResults.filter(r => r.matchType === 'matching').length}, recommended: ${finalResults.filter(r => r.matchType === 'recommended').length})`);
    return finalResults;
}
