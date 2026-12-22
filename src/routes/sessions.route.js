'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const session_controller_1 = __importDefault(require('../app/http/controllers/session.controller'));
const SessionRoute = (0, express_1.Router)();
// Message operations - require authentication (applied at route group level)
SessionRoute.get('/data', session_controller_1.default.getStoredSessions);
SessionRoute.put('/:queryId/data', session_controller_1.default.updateCustomerQuery);
exports.default = SessionRoute;
