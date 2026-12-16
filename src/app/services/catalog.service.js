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
const { syncMarketplace } = require('./marketplaceSync');
class catalogService {
    /**
     * Fetch the complete Super Admin marketplace snapshot.
     */
    async getAllOrgVariants() {
        const url = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function/api/integrations/whatsapp/product-variants';
        const internalApiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
        if (!internalApiKey) {
            throw new Error('KRISHIVAN_INTERNAL_API_KEY must be configured.');
        }
        try {
            const { data } = await axios_1.default.get(url, {
                timeout: 10000, maxRedirects: 0,
                headers: {
                    'X-Internal-Api-Key': internalApiKey,
                },
            });
            if (!data?.success || !Array.isArray(data?.data) ||
                (data.total != null && Number(data.total) !== data.data.length)) {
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
    async getProductVariants(name, catalog_id, filters = {}) {
        console.log("🛒 Catalog Service: name=", name, "catalog_id=", catalog_id, "filters=", filters);
        const existingProductVariants = await productVariant_model_1.default.findByProductName(name, catalog_id, filters);

        // Get "Did you mean" suggestions if no exact matches found
        let didYouMean = [];
        const hasExactMatches = existingProductVariants.some(p => p.search_match_type === 'matching');
        if (!hasExactMatches && existingProductVariants.length > 0) {
            didYouMean = await productVariant_model_1.default.getDidYouMeanSuggestions(name, catalog_id, 3);
            console.log("💡 Did you mean suggestions:", didYouMean);
        }

        if (!existingProductVariants || existingProductVariants.length === 0) {
            console.log("❌ No products found for search:", name);
            return {
                success: false,
                message: "No matching products found",
                search_term: name,
                catalog_id,
                did_you_mean: didYouMean,
            };
        }
        const retailerIds = existingProductVariants.map((product) => product.retailer_id);
        console.log("✅ Found", retailerIds.length, "products for search:", name);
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
            did_you_mean: didYouMean.length > 0 ? didYouMean : undefined,
        };
    }
    /**
     * Get Catalog Groups
     */
    async getAllCatalogGroups(company_id, user_id) {
        return await productGroup_model_1.default.getCatalogGroups(company_id, user_id);
    }
    /**
     * Get Search Suggestions
     */
    async getSearchSuggestions(prefix, catalog_id, maxSuggestions = 5) {
        return await productVariant_model_1.default.getSearchSuggestions(prefix, catalog_id, maxSuggestions);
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
    async syncOrganizationCatalog() {
        const catalogId = process.env.META_CATALOG_ID || '795853123055079';
        return catalog_repository_1.default.withMarketplaceCatalog(catalogId, async ({ local, save }) => {
            const [source, remote] = await Promise.all([
                this.getAllOrgVariants(), meta_service_1.default.getAllCatalogProducts(catalogId),
            ]);
            return syncMarketplace({
                source, remote, local, save,
                imageUrl: image => this.catalogImageUrl(image),
                publish: requests => meta_service_1.default.createProductVariantsBatch(catalogId, requests),
            });
        });
    }
}
exports.default = new catalogService();
