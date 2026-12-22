'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const template_controller_1 = __importDefault(require('../app/http/controllers/template.controller.js'));
const TemplateRoute = (0, express_1.Router)();
// All template endpoints require authentication (applied at route group level)
TemplateRoute.post('/sync', template_controller_1.default.syncTemplates);
TemplateRoute.post('/', template_controller_1.default.createTemplate);
TemplateRoute.get('/', template_controller_1.default.getTemplates);
TemplateRoute.get('/:id', template_controller_1.default.getTemplateById);
TemplateRoute.delete('/:id', template_controller_1.default.deleteTemplate);
exports.default = TemplateRoute;
