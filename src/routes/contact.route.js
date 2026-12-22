'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const upload_middleware_1 = require('../../library/surefy/src/middleware/upload.middleware.js');
const contact_controller_1 = __importDefault(require('../app/http/controllers/contact.controller.js'));
const ContactRoute = (0, express_1.Router)();
// All contact endpoints require authentication (applied at route group level)
// Lists management
ContactRoute.get('/lists', contact_controller_1.default.getLists);
ContactRoute.get('/lists/:id', contact_controller_1.default.getListById);
ContactRoute.get('/lists/:id/contacts', contact_controller_1.default.getListContacts);
ContactRoute.delete('/lists/:id', contact_controller_1.default.deleteList);
// Tags CRUD
ContactRoute.post('/tags', contact_controller_1.default.createTag);
ContactRoute.get('/tags', contact_controller_1.default.getTags);
ContactRoute.put('/tags/:id', contact_controller_1.default.updateTag);
ContactRoute.delete('/tags/:id', contact_controller_1.default.deleteTag);
// Contact CRUD
// ContactRoute.post('/', checkPlanLimit('Contact'), ContactController.createContact);
ContactRoute.post('/', contact_controller_1.default.createContact);
ContactRoute.get('/', contact_controller_1.default.getContacts);
ContactRoute.post('/:contactId/assigned', contact_controller_1.default.assignedContactToUser);
ContactRoute.get('/:contactId/assigned', contact_controller_1.default.getContactAssignedUser);
ContactRoute.delete('/:contactId/removeAssignment', contact_controller_1.default.removeAssignedContact);
ContactRoute.get('/:id', contact_controller_1.default.getContactById);
ContactRoute.put('/:id', contact_controller_1.default.updateContact);
ContactRoute.delete('/:id', contact_controller_1.default.deleteContact);
// Contact import
ContactRoute.get('/import/sample', contact_controller_1.default.downloadSampleTemplate);
ContactRoute.get('/import/jobs', contact_controller_1.default.getImportJobs);
ContactRoute.get('/import/:jobId/status', contact_controller_1.default.getImportStatus);
ContactRoute.post(
  '/import/preview',
  upload_middleware_1.uploadXLSXMiddleware,
  contact_controller_1.default.previewImport,
);
ContactRoute.post('/import', upload_middleware_1.uploadXLSXMiddleware, contact_controller_1.default.importContacts);
// Contact tags management
ContactRoute.post('/:id/tags', contact_controller_1.default.addTags);
// ContactRoute.post('/:id/tags',checkPlanLimit('Contact'), ContactController.addTags);
ContactRoute.delete('/:id/tags', contact_controller_1.default.removeTags);
// ContactRoute.get()
exports.default = ContactRoute;
