"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const HttpStatusCode_1 = require("../../../../library/surefy/src/utils/HttpStatusCode.js");
const catalog_service_1 = __importDefault(require("../../services/catalog.service"));
const Controller_2 = require("../../../../library/surefy/src/utils/Controller.js");
class catalogController {
    constructor() {
        /**
         * POST /v1/catalog/groups
         * Create New Product Group
         */
        this.createProductGroup = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { group_name, categories, catalog_id } = req.body;
            if (!Array.isArray(categories)) {
                throw new Error("Categories must be an array");
            }
            const productGroup = await catalog_service_1.default.createGroup({
                group_name,
                categories,
                catalog_id,
                user_id: req.userId,
                company_id: req.companyId,
                group_status: "active",
                group_item_counts: 0
            });
            (0, Controller_1.successResponse)(req, res, 'Group Created successfully', productGroup, HttpStatusCode_1.HttpStatusCode.CREATED);
        });
        /**
         * POST /v1/catalog/groups/:groupId/variants
         * Create New Group Variant
         */
        this.createGroupVariants = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const { groupId } = req.params;
                let variants;
                if (typeof req.body.requests === 'string') {
                    variants = JSON.parse(req.body.requests);
                }
                else {
                    variants = req.body.requests;
                }
                const catalog_id = req.body.catalog_id;
                const files = (req.files || []);
                const result = await catalog_service_1.default.createGroupVariants(groupId, catalog_id, variants, files);
                (0, Controller_1.successResponse)(req, res, "Groups variants created successfully", result, HttpStatusCode_1.HttpStatusCode.CREATED);
            }
            catch (error) {
                console.error("Created Group Variants Error:", error);
                return (0, Controller_2.errorResponse)(req, res, error.message || "Internal Server Error", error.details || null, error.statusCode || HttpStatusCode_1.HttpStatusCode.INTERNAL_SERVER_ERROR);
            }
        });
        /**
         * GET /v1/groups/
         */
        this.getCatalogGroups = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const catalogGroups = await catalog_service_1.default.getAllCatalogGroups(req.companyId, req.userId);
                (0, Controller_1.successResponse)(req, res, "Retrived successfully all catalog groups", catalogGroups, HttpStatusCode_1.HttpStatusCode.OK);
            }
            catch (error) {
                return res.status(error.statusCode || 500).json({
                    success: false,
                    message: error.message || "Something went wrong"
                });
            }
        });
        /**
         * GET /v1/catalog/search/suggestions
         * Get search suggestions for autocomplete
         */
        this.getSearchSuggestions = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const { prefix, catalog_id } = req.query;
                if (!prefix || !catalog_id) {
                    throw new Error("prefix and catalog_id are required");
                }
                const maxSuggestions = parseInt(req.query.max || '5', 10);
                const suggestions = await catalog_service_1.default.getSearchSuggestions(prefix, catalog_id, maxSuggestions);
                (0, Controller_1.successResponse)(req, res, "Search suggestions retrieved successfully", suggestions, HttpStatusCode_1.HttpStatusCode.OK);
            }
            catch (error) {
                return res.status(error.statusCode || 500).json({
                    success: false,
                    message: error.message || "Something went wrong"
                });
            }
        });
        /**
         * PUT /v1/groups/:groupId
         */
        this.updateGroupCatalog = (0, Controller_1.tryCatchAsync)(async (req, res) => {
        });
        /**
         * DELETE /v1/groups/:groupId
         */
        this.deleteGroupCatalog = (0, Controller_1.tryCatchAsync)(async (req, res) => {
        });
        /**
         * GET /v1/groups/:groupId/variants
         */
        this.getGroupVariants = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const { groupId } = req.params;
                const catalogGroups = await catalog_service_1.default.getAllGroupVariants(req.companyId, req.userId, groupId);
                (0, Controller_1.successResponse)(req, res, "Retrived successfully all catalog groups", catalogGroups, HttpStatusCode_1.HttpStatusCode.OK);
            }
            catch (error) {
                return res.status(error.statusCode || 500).json({
                    success: false,
                    message: error.message || "Something went wrong"
                });
            }
        });
        /**
         * PUT /v1/variants/:variantId
         */
        this.updateGroupVariant = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const { variantId } = req.params;
                const updateVariant = await catalog_service_1.default.updateGroupVariant(variantId);
                (0, Controller_1.successResponse)(req, res, "Update Product Variant successfully", updateVariant, HttpStatusCode_1.HttpStatusCode.OK);
            }
            catch (error) {
                return res.status(error.statusCode || 500).json({
                    success: false,
                    message: error.message || "Something went wrong"
                });
            }
        });
        /**
         * DELETE /variants/:variantId
         */
        this.deleteGroupVariants = (0, Controller_1.tryCatchAsync)(async (req, res) => {
        });
        /**
         * GET /variants/sync
         */
        this.syncMetaCatalogVariant = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            try {
                const { catalogId } = req.params;
                const syncMetaCatalog = await catalog_service_1.default.syncMetaCatalogVariant(catalogId);
                (0, Controller_1.successResponse)(req, res, "Sync Meta-variant successfully", syncMetaCatalog, HttpStatusCode_1.HttpStatusCode.OK);
            }
            catch (error) {
                return res.status(error.statusCode || 500).json({
                    success: false,
                    message: error.message || "Something went wrong"
                });
            }
        });
        /**
         * POST /v1/whatsapp/catalog/sync
         */
        this.syncOrganizationVariants = (0, Controller_1.tryCatchAsync)(async (_req, res) => {
            try {
                const data = await catalog_service_1.default.syncOrganizationCatalog();
                const status = data.failed > 0
                    ? (data.success || data.pending || data.imageRequired ? 207 : 502)
                    : data.pending ? 202 : 200;
                return res.status(status).json({
                    success: !data.failed, data,
                    message: data.failed ? "Some products could not sync to WhatsApp." :
                        data.pending ? "Waiting for Meta to process products." : "Catalog refreshed.",
                });
            } catch (error) {
                const busy = error.statusCode === 409;
                console.error("Catalog sync failed", { code: error.code || error.response?.status });
                return res.status(busy ? 409 : 502).json({
                    success: false,
                    message: busy ? "A catalog sync is already running." : "Could not refresh the WhatsApp catalog. Please retry.",
                    ...(typeof error.details?.code === 'number' && { details: { code: error.details.code } }),
                });
            }
        });
    }
}
exports.default = new catalogController();
