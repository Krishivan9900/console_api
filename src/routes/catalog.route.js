'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const upload_middleware_1 = require('../../library/surefy/src/middleware/upload.middleware.js');
const catalog_controller_1 = __importDefault(require('../app/http/controllers/catalog.controller'));
const catalogRoute = (0, express_1.Router)();
catalogRoute.get('/groups', catalog_controller_1.default.getCatalogGroups);
catalogRoute.get('/search/suggestions', catalog_controller_1.default.getSearchSuggestions);
catalogRoute.post('/groups', catalog_controller_1.default.createProductGroup);
// catalogRoute.get('/groups/:groupId',catalogController.createProductGroup)
// catalogRoute.put('/groups/:groupId',catalogController.updateProductGr)
// catalogRoute.delete('/groups/:groupId',catalogController.createProductGroup)
/**
 * Product Variants
 */
catalogRoute.post(
  '/groups/:groupId/variants',
  upload_middleware_1.uploadMutipleMedia,
  catalog_controller_1.default.createGroupVariants,
);
catalogRoute.get('/groups/:groupId/variants', catalog_controller_1.default.getGroupVariants);
// catalogRoute.put('/groups/variants/:variantId')
// catalogRoute.get('/groups/variants/:variantId')
// catalogRoute.delete('/groups/variants/:variantId')
catalogRoute.get('/groups/variants/:catalogId/sync', catalog_controller_1.default.syncMetaCatalogVariant);
exports.default = catalogRoute;
