'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const waba_controller_1 = __importDefault(require('../app/http/controllers/waba.controller.js'));
const WabaRoute = (0, express_1.Router)();
// All WABA endpoints require authentication (applied at route group level)
WabaRoute.post('/onboard', waba_controller_1.default.onboardingWaba);
// WABA Account Management
WabaRoute.post('/', waba_controller_1.default.createWaba);
WabaRoute.get('/', waba_controller_1.default.getWabas);
// Phone Number Management
WabaRoute.post('/:wabaId/phone-numbers', waba_controller_1.default.addPhoneNumber);
WabaRoute.get('/phone-numbers', waba_controller_1.default.getPhoneNumbers);
WabaRoute.get('/:wabaId/phone-numbers', waba_controller_1.default.getWabaPhoneNumbers);
WabaRoute.post('/:wabaId/sync-phone-numbers', waba_controller_1.default.syncPhoneNumbers);
WabaRoute.put('/phone-numbers/:id', waba_controller_1.default.updatePhoneNumber);
WabaRoute.delete('/phone-numbers/:id', waba_controller_1.default.deletePhoneNumber);
exports.default = WabaRoute;
