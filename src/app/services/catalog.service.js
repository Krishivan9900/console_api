"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const HTTP400Error_1 = __importDefault(require("../../../library/surefy/src/exceptions/HTTP400Error.js"));
const productGroup_model_1 = __importDefault(require("../models/productGroup.model"));
const productVariant_model_1 = __importDefault(require("../models/productVariant.model"));
const firebase_config_1 = require("../../../library/surefy/src/config/firebase.config.js");
const crypto_1 = require("crypto");
const meta_service_1 = __importDefault(require("./meta.service"));
const catalog_repository_1 = __importDefault(require("../repository/catalog.repository"));
const axios_1 = __importDefault(require("axios"));
class catalogService {
    /**
     *POST /v1/
     */
    async getAllOrgVariants() {
        const url = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/api/integrations/whatsapp/product-variants';
        const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
        if (!internalApiKey) {
            throw new Error('KRISHIVAN_INTERNAL_API_KEY must be configured.');
        }
        try {
            const { data } = await axios_1.default.get(url, 
            // {}, // Empty request body: this endpoint returns all organization variants.
            {
                timeout: 30000,
                headers: {
                    'X-Internal-Api-Key': internalApiKey,
                    // 'Content-Type': 'application/json',
                },
            });
            if (!data?.success || !Array.isArray(data?.data)) {
                throw new Error(data?.message || 'Invalid product variants response');
            }
            console.log(`Fetched ${data.data.length} organization variants`);
            return data.data;
        }
        catch (error) {
            const message = error.response?.data?.message || error.message;
            throw new Error(`Failed to fetch organization variants: ${message}`);
        }
    }
    /**
     * Sync /v1/
     */
    async catalogImageUrl(image) {
        const value = String(image || '').trim();
        if (/^https?:\/\//i.test(value))
            return new URL(value).href;
        if (value.startsWith('blob:'))
            throw new Error('Product image is a browser-only blob URL. Upload the product image in the product admin and save its public HTTPS URL before syncing.');
        const match = value.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/);
        if (!match)
            throw new Error('Product image must be an HTTP(S) URL or a supported base64 image');
        const content = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
        if (!content.length || content.length > 10 * 1024 * 1024)
            throw new Error('Product image is empty or exceeds 10 MB');
        const extension = match[1].split('/')[1];
        const hash = (0, crypto_1.createHash)('sha256').update(content).digest('hex');
        const objectName = `products/catalog/${hash}.${extension}`;
        this.catalogImageUploads ?? (this.catalogImageUploads = new Map());
        const existingUpload = this.catalogImageUploads.get(objectName);
        if (existingUpload)
            return existingUpload;
        const upload = (async () => {
            const file = firebase_config_1.bucket.file(objectName);
            await file.save(content, { metadata: { contentType: match[1] } });
            await file.makePublic();
            return `https://storage.googleapis.com/${firebase_config_1.bucket.name}/${objectName}`;
        })();
        this.catalogImageUploads.set(objectName, upload);
        try {
            return await upload;
        }
        finally {
            this.catalogImageUploads.delete(objectName);
        }
    }
    async syncVariant(variant, catalogId, groups) {
        try {
            const variantName = String(variant.variantsName ?? variant.variantName ?? variant.productName ?? "Unnamed variant");
            const productName = String(variant.productName ?? "");
            const categoryName = String(variant.categoryName ?? "");
            const subCategoryName = String(variant.subCategoryName ?? "");
            const sourceVariantId = String(variant.variant_id ?? variant._id ?? "");
            if (!sourceVariantId) {
                throw new Error("Variant id is missing");
            }
            console.log(`[SYNC] Processing Variant: ${sourceVariantId}`);
            // Find matching product group/category
            const existingCatalog = groups.find(group => group.catalog_id === catalogId &&
                Array.isArray(group.categories) && group.categories.some((category) => category.toLowerCase() === categoryName.toLowerCase()));
            if (!existingCatalog) {
                throw new Error(`Category '${categoryName}' does not exist`);
            }
            console.log(`[SYNC] Found Catalog: ${existingCatalog.id}`);
            // variant_id identifies one variant. product_id can have many variants.
            const existingVariant = await productVariant_model_1.default.findByVariantId(sourceVariantId, catalogId);
            const isNewVariant = !existingVariant;
            const retailer_id = `${variantName}-${sourceVariantId}`
                .replace(/[^a-zA-Z0-9]+/g, "_")
                .replace(/^_+|_+$/g, "");
            const imageUrl = await this.catalogImageUrl(variant.productImage);
            const price = Number(variant.salePrice);
            if (!Number.isFinite(price) || price <= 0)
                throw new Error('Product sale price must be greater than zero');
            const productUrl = variant.url || process.env.CATALOG_PRODUCT_URL || 'https://fpo-krishivan.web.app/';
            const rawGst = variant.gst ?? variant.gstRate;
            const gst = typeof rawGst === 'string'
                ? (rawGst.trim() ? Number(rawGst.replace(/%/g, '').trim()) : null)
                : rawGst ?? null;
            if (typeof gst === 'number' && !Number.isFinite(gst))
                throw new Error('Product GST rate must be numeric');
            const dbpayloadVariant = {
                // Older product-based syncs assigned the same retailer ID to sibling variants.
                // Only reuse an ID when it belongs to this source variant.
                retailer_id: existingVariant?.retailer_id?.endsWith(`_${sourceVariantId}`)
                    ? existingVariant.retailer_id : (retailer_id.length > 100
                    ? `${retailer_id.slice(0, 100 - sourceVariantId.length - 1)}_${sourceVariantId}` : retailer_id),
                product_group_id: existingCatalog.id,
                catalog_id: existingCatalog.catalog_id,
                product_id: variant.product_id || null,
                variant_id: sourceVariantId,
                name: variantName.toLowerCase(),
                description: `Product ${productName}`,
                brand: String(variant.brandName ?? ""),
                color: variant.color || null,
                size: variant.sizeColor || null,
                price,
                quantity: String(variant.quantity ?? "0"),
                unit: String(variant.unit ?? ""),
                currency: "INR",
                availability: "in stock",
                condition: "new",
                image_url: imageUrl,
                url: productUrl,
                gst,
                sub_category: subCategoryName.toLowerCase() || null,
                category: categoryName.toLowerCase(),
                product_added_by: variant.user_id,
                meta_status: "pending",
            };
            const metaPayloadVariant = {
                name: variantName,
                description: `Product ${productName}`,
                color: variant.color || null,
                price: Math.round(price * 100),
                size: variant.sizeColor || null,
                availability: "in stock",
                condition: "new",
                brand: String(variant.brandName ?? ""),
                image_url: imageUrl,
                url: productUrl,
                currency: "INR"
            };
            // Store locally before contacting Meta. This makes local sync durable.
            const savedVariant = isNewVariant
                ? await productVariant_model_1.default.create(dbpayloadVariant)
                : await productVariant_model_1.default.update(existingVariant.id, dbpayloadVariant);
            return {
                savedVariant,
                source: variant,
                request: {
                    // A previous failed attempt may exist locally without any corresponding Meta item.
                    method: 'UPDATE',
                    item_type: 'PRODUCT_ITEM',
                    retailer_id: dbpayloadVariant.retailer_id,
                    data: metaPayloadVariant,
                },
            };
        }
        catch (error) {
            console.error(`[SYNC ERROR] Variant ${variant?.variant_id}`, error.message);
            console.error(error);
            throw error;
        }
    }
    /**
    * POST /v1/catalog/groups
    * Create new group
    */
    async createGroup(data) {
        const productGroup = await productGroup_model_1.default.create(data);
        return productGroup;
    }
    /**
     * Create Group Variant
     */
    async createGroupVariants(groupId, catalog_id, variants, images) {
        try {
            const createdVariants = await Promise.all(variants.map(async (variant) => {
                if (!variant.data.image_url) {
                    const imageFile = images[variant.data.image_index];
                    if (!imageFile) {
                        throw new Error("Image File Missing");
                    }
                    const uploadImageUrl = await (0, firebase_config_1.uploadImage)(imageFile);
                    variant.data.image_url = uploadImageUrl;
                }
                delete variant.data.image_index;
                const response = await meta_service_1.default.createProductVariantBatch(catalog_id, variant);
                if (!response?.handles) {
                    throw new Error(response?.error?.message ||
                        "Meta Variant Upload Failed");
                }
                const savedVariant = await catalog_repository_1.default.createVariant({
                    ...variant.data,
                    retailer_id: variant.retailer_id,
                    product_group_id: groupId,
                    meta_status: response.sync_status || "pending"
                });
                return {
                    savedVariant,
                    metaHandle: response.handles[0]
                };
            }));
            return createdVariants;
        }
        catch (error) {
            console.error('[Campaign Scheduler] Error checking scheduled campaigns:', error.message);
        }
    }
    /**
     * Sync Meta Catalog Variant
     */
    async syncMetaCatalogVariant(catalogId) {
        try {
            const catalogVariants = await meta_service_1.default.syncCatalogVariant(catalogId);
            const results = await Promise.all(catalogVariants.map(async (variant) => {
                try {
                    const existingProduct = await productVariant_model_1.default.findByRetailerId(variant.retailer_id);
                    const productCategory = await productGroup_model_1.default.findGroupByCategory(variant.category, catalogId);
                    if (!productCategory) {
                        return {
                            retailer_id: variant.retailer_id,
                            operation: "skipped",
                            reason: "Category not found",
                        };
                    }
                    if (!existingProduct) {
                        const created = await productVariant_model_1.default.create({
                            product_group_id: productCategory.id,
                            retailer_id: variant.retailer_id,
                            name: variant.name,
                            description: variant.description,
                            color: variant.color,
                            size: variant.size,
                            price: variant.price,
                            url: variant.url,
                            condition: variant.condition,
                            availability: variant.availability,
                            currency: variant.currency,
                            brand: variant.brand,
                            image_url: variant.image_url,
                            category: variant.category,
                            catalog_id: catalogId
                        });
                        return {
                            retailer_id: variant.retailer_id,
                            operation: "created",
                            data: created,
                        };
                    }
                    const updated = await productVariant_model_1.default.update(existingProduct.id, {
                        product_group_id: productCategory.id,
                        name: variant.name,
                        description: variant.description,
                        color: variant.color,
                        size: variant.size,
                        price: variant.price,
                        url: variant.url,
                        condition: variant.condition,
                        availability: variant.availability,
                        currency: variant.currency,
                        brand: variant.brand,
                        image_url: variant.image_url,
                        category: variant.category,
                        catalog_id: catalogId
                    });
                    return {
                        retailer_id: variant.retailer_id,
                        operation: "updated",
                        data: updated,
                    };
                }
                catch (error) {
                    return {
                        retailer_id: variant.retailer_id,
                        operation: "failed",
                        error: error.message,
                    };
                }
            }));
            return {
                total: catalogVariants.length,
                created: results.filter(r => r.operation === "created").length,
                updated: results.filter(r => r.operation === "updated").length,
                skipped: results.filter(r => r.operation === "skipped").length,
                failed: results.filter(r => r.operation === "failed").length,
                results,
            };
        }
        catch (error) {
            console.error("[Campaign Scheduler] Error checking scheduled campaigns:", error.message);
            throw error;
        }
    }
    /**
     * Get Product Variant data
     */
    // async getProductVariants(category: string, catalog_id: string) {
    //     console.log("Category", category, catalog_id)
    //     const existingCategory = await productGroupModel.findGroupByCategory(category, catalog_id)
    //     const existingProductVariant = await productVariantModel.findByCategory(category, catalog_id,)
    //     if (!existingCategory || !existingProductVariant || existingProductVariant.length === 0) {
    //         return { success: false, message: "Product Variant with those category not exists" }
    //     }
    //     const retailerIds = existingProductVariant.map(
    //         (product) => product.retailer_id
    //     );
    //     return {
    //         success: true,
    //         data: retailerIds,
    //     };
    // }
    async getProductVariants(name, catalog_id) {
        console.log("Product Name:", name, "Catalog ID:", catalog_id);
        const existingProductVariants = await productVariant_model_1.default.findByProductName(name, catalog_id);
        console.log("Existing Products", existingProductVariants);
        if (!existingProductVariants || existingProductVariants.length === 0) {
            return {
                success: false,
                message: "No matching product variants found",
            };
        }
        const retailerIds = existingProductVariants.map((product) => product.retailer_id);
        return {
            success: true,
            data: retailerIds,
            search_term: name,
            catalog_id,
            product_matches: existingProductVariants.map((product) => ({
                retailer_id: product.retailer_id,
                name: product.name,
                match_type: product.search_match_type,
            })),
        };
    }
    /**
     * Get Catalog Groups
     */
    async getAllCatalogGroups(company_id, user_id) {
        return await productGroup_model_1.default.getCatalogGroups(company_id, user_id);
    }
    /**
     * Get Group Variants
     */
    async getAllGroupVariants(company_id, user_id, groupId) {
        return await productVariant_model_1.default.getGroupVariants(groupId);
    }
    /**
     * Update Group Variant
     */
    async updateGroupVariant(variantId) {
        // return await 
    }
    /**
     * Sync Organization variants
     */
    async syncOrganizationCatalog(user_id, company_id, catalogId = process.env.META_CATALOG_ID || '795853123055079') {
        try {
            const groups = (await productGroup_model_1.default.getCatalogGroups(company_id, user_id))
                .filter((group) => group.catalog_id === catalogId);
            if (!groups.length)
                throw new HTTP400Error_1.default({ message: 'No product groups found for this organization and catalog' });
            // Fail once with the actual OAuth/permissions error instead of repeating it for every variant.
            await meta_service_1.default.getCatalogDetails(catalogId);
            const orgData = await this.getAllOrgVariants();
            console.log(`Found ${orgData?.length || 0} variants to sync`);
            const results = {
                total: orgData.length,
                success: 0,
                failed: 0,
                pending: 0,
                errors: [],
                batches: [],
            };
            const prepared = [];
            const recordFailure = (variant, error) => {
                results.failed++;
                results.errors.push({
                    variant_id: variant.variant_id || variant._id,
                    product_id: variant.product_id,
                    error: error.message,
                    ...(error.details ? { details: error.details } : {}),
                });
            };
            // Bound database/image work so a large catalog does not make the request wait
            // for hundreds of sequential round trips, or exhaust the connection pool.
            for (let offset = 0; offset < orgData.length; offset += 8) {
                await Promise.all(orgData.slice(offset, offset + 8).map(async (variant) => {
                    try {
                        prepared.push(await this.syncVariant(variant, catalogId, groups));
                    }
                    catch (error) {
                        recordFailure(variant, error);
                    }
                }));
            }
            // Submit bounded batches, then apply each item's confirmed ingestion result.
            for (let offset = 0; offset < prepared.length; offset += 100) {
                const batch = prepared.slice(offset, offset + 100);
                let response;
                try {
                    response = await meta_service_1.default.createProductVariantsBatch(catalogId, batch.map(item => item.request));
                }
                catch (error) {
                    for (const item of batch) {
                        try {
                            await productVariant_model_1.default.update(item.savedVariant.id, { meta_status: 'failed' });
                        }
                        catch (storageError) {
                            console.error('Failed to persist Meta failure status:', storageError.message);
                        }
                        recordFailure(item.source, error);
                    }
                    continue;
                }
                results.batches.push({ handles: response.handles, retailer_ids: batch.map(item => item.request.retailer_id) });
                for (let index = 0; index < batch.length; index += 8) {
                    await Promise.all(batch.slice(index, index + 8).map(async (item) => {
                        try {
                            const outcome = response.items.find((result) => result.retailer_id === item.request.retailer_id);
                            const status = outcome?.status || 'failed';
                            await productVariant_model_1.default.update(item.savedVariant.id, { meta_status: status });
                            if (status === 'synced')
                                results.success++;
                            else if (status === 'pending')
                                results.pending++;
                            else
                                recordFailure(item.source, {
                                    message: outcome?.error || 'Meta did not return a result for this product', details: outcome?.details,
                                });
                        }
                        catch (storageError) {
                            recordFailure(item.source, { message: `Could not save Meta sync result: ${storageError.message}` });
                        }
                    }));
                }
            }
            console.log("Catalog Sync Completed", results);
            return {
                message: results.failed ? 'Organization catalog sync has failures'
                    : results.pending ? 'Organization catalog sync is still processing in Meta'
                        : 'Organization catalog sync completed',
                ...results,
            };
        }
        catch (error) {
            console.error("[Organization Catalog Sync Error]", error.message);
            throw error;
        }
    }
}
exports.default = new catalogService();
