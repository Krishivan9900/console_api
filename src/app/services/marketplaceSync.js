'use strict';

const { createHash } = require('node:crypto');

const text = value => String(value ?? '').trim();
const field = value => text(value).toLowerCase();
const sourceId = item => text(item.variant_id) || text(item._id);
const variantName = item => text(item.variantsName) || text(item.variantName) || text(item.productName);

function active(item) {
    return !item.deleted_at && !item.is_deleted && !item.isDeleted && item.active !== false &&
        item.visibility?.active !== false && item.visibilityActive !== false &&
        (!item.approvalStatus || field(item.approvalStatus) === 'approved') &&
        (!item.activeStatus || field(item.activeStatus) === 'active') &&
        !['inactive', 'deleted', 'rejected', 'disabled'].includes(field(item.status)) &&
        (['yes', 'true'].includes(field(item.isUnlimited)) || !text(item.stock) || Number(item.stock) > 0);
}

// The same source ID can have historical Meta entries with different names/prices.
// Prefer the deterministic current ID and retain a saved ID across future renames.
function retailerId(item, previous, remote) {
    const id = sourceId(item);
    const prefix = variantName(item).replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'product';
    const expected = prefix.slice(0, 99 - id.length) + '_' + id;
    if (remote.has(expected)) return expected;
    if (previous?.retailer_id?.endsWith('_' + id)) return previous.retailer_id;
    return expected;
}

// Source prices may contain half a paisa. Round the decimal representation
// before converting to minor units so e.g. 1080.975 becomes 108098.
const rupees = new Intl.NumberFormat('en-US', {
    useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2, roundingMode: 'halfExpand',
});
function paise(value) {
    const price = text(value);
    if (!/^\d+(?:\.\d+)?$/.test(price)) return NaN;
    return Number(rupees.format(price).replace('.', ''));
}

function matchesRemote(product, row, old) {
    if (!product || field(product.review_status) === 'rejected' || field(product.availability) !== 'in stock') return false;
    if (old?.source_hash && old.source_hash !== row.source_hash) return false;
    if (old?.meta_status === 'failed') return false;
    const price = text(product.price).replace(/^(₹|INR)\s*/i, '').replace(/,/g, '');
    return field(product.name) === field(row.name) && paise(price) === paise(row.price);
}

async function prepare(item, snapshot, imageUrl) {
    const id = sourceId(item);
    const name = variantName(item);
    const amount = paise(item.salePrice ?? item.sellingPrice);
    const category = text(item.categoryName);
    const gst = text(item.gst ?? item.gstRate).replace(/%/g, '');
    if (!name || !category || !Number.isSafeInteger(amount) || amount <= 0 || (gst && !Number.isFinite(Number(gst)))) {
        throw new Error('Check the product name, category, sale price and GST.');
    }
    const old = snapshot.local.get(id);
    const retailer_id = retailerId(item, old, snapshot.remote);
    const remote = snapshot.remote.get(retailer_id);
    const image = [item.productImage, ...(Array.isArray(item.additionalImages) ? item.additionalImages : [])]
        .find(v => typeof v === 'string' && /^(https?:\/\/|data:image\/)/i.test(v.trim()));
    const row = {
        variant_id: id, marketplace_id: text(item._id), product_id: text(item.product_id),
        name, retailer_id, category, sub_category: text(item.subCategoryName),
        description: 'Product ' + text(item.productName),
        category_type: text(item.catalogue), brand: text(item.brandName), size: text(item.sizeColor), color: text(item.color),
        price: amount / 100, gst: gst ? Number(gst) : null, unit: text(item.unit),
        quantity: text(item.quantity), currency: 'INR', condition: 'new',
        availability: 'in stock', url: item.url || process.env.CATALOG_PRODUCT_URL || 'https://fpo-krishivan.web.app/',
    };
    row.source_hash = createHash('sha256').update(JSON.stringify([row, image])).digest('hex');
    if (image && matchesRemote(remote, row, old)) {
        row.image_url = image?.startsWith('https:') ? image : remote.image_url;
        row.meta_status = 'synced';
        return { row };
    }
    if (!image) {
        row.meta_status = 'image_required';
        row.image_url = null;
        return { row };
    }
    row.image_url = await imageUrl(image);
    row.meta_status = 'pending';
    const { description, brand, url, image_url, currency, availability, condition } = row;
    return { row, request: {
        method: 'UPDATE', item_type: 'PRODUCT_ITEM', retailer_id,
        data: { name, description, price: amount, brand, url, image_url, currency, availability, condition,
            ...(row.color && { color: row.color }), ...(row.size && { size: row.size }) },
    } };
}

async function syncMarketplace({ source, remote, local, imageUrl, publish, save }) {
    if (!Array.isArray(source) || !source.length) throw new Error('Empty marketplace response. Existing catalog preserved.');
    const ids = source.map(sourceId);
    if (ids.some(id => !id || id.length > 90) || new Set(ids).size !== ids.length) {
        throw new Error('Missing or duplicate variant ID. Existing catalog preserved.');
    }
    const snapshot = {
        local: new Map(local.map(row => [row.variant_id, row])),
        remote: new Map(remote.map(item => [item.retailer_id, item])),
    };
    const eligible = source.filter(active);
    const errors = [];
    const prepared = [];
    for (let i = 0; i < eligible.length; i += 8) {
        const part = await Promise.all(eligible.slice(i, i + 8).map(async item => {
            try {
                return await prepare(item, snapshot, imageUrl);
            } catch {
                errors.push({ variant_id: sourceId(item), error: 'Check the image, name, price, GST and category.' });
                return null;
            }
        }));
        prepared.push(...part.filter(Boolean));
    }
    if (eligible.length && !prepared.length) throw new Error('No valid marketplace records. Existing catalog preserved.');
    if (new Set(prepared.map(({row}) => row.retailer_id)).size !== prepared.length) {
        throw new Error('Duplicate retailer ID. Existing catalog preserved.');
    }
    const changes = prepared.filter(item => item.request);
    const batches = [];
    for (let offset = 0; offset < changes.length; offset += 100) batches.push(changes.slice(offset, offset + 100));
    // Only publish new or changed variants. Bound simultaneous uploads within the Lambda timeout.
    for (let i = 0; i < batches.length; i += 3) {
        await Promise.all(batches.slice(i, i + 3).map(async batch => {
            let results;
            try {
                results = (await publish(batch.map(item => item.request))).items || [];
            } catch {
                results = [];
            }
            for (const { row } of batch) {
                const result = results.find(item => item.retailer_id === row.retailer_id);
                row.meta_status = ['pending', 'synced'].includes(result?.status) ? result.status : 'failed';
                if (row.meta_status === 'failed') errors.push({ variant_id: row.variant_id, error: 'Meta did not accept the update.' });
            }
        }));
    }
    const rows = prepared.map(item => item.row);
    const count = status => rows.filter(row => row.meta_status === status).length;
    const missing = rows.filter(row => row.meta_status === 'image_required');
    // A missing image must retire a previously published variant from booking too.
    await save(rows.filter(row => row.meta_status !== 'image_required'));
    return {
        total: source.length, success: count('synced'), pending: count('pending'),
        failed: errors.length, excluded: source.length - eligible.length, imageRequired: missing.length,
        imageProducts: [...new Set(missing.map(row => row.description.slice('Product '.length)))],
        errors: errors.slice(0, 20),
    };
}

module.exports = { syncMarketplace, active };
