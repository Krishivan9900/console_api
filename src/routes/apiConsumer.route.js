'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const auth_middleware_1 = require('../../library/surefy/src/middleware/auth.middleware.js');
const user_route_1 = __importDefault(require('./user.route'));
const waba_route_1 = __importDefault(require('./waba.route'));
const template_route_1 = __importDefault(require('./template.route'));
const message_route_1 = __importDefault(require('./message.route'));
const contact_route_1 = __importDefault(require('./contact.route'));
const campaign_route_1 = __importDefault(require('./campaign.route'));
const ApiConsumerRoute = (0, express_1.Router)();
// Apply API key authentication to all API consumer routes
ApiConsumerRoute.use(auth_middleware_1.authMiddleware);
// Mount all API consumer routes
ApiConsumerRoute.use('/companies', user_route_1.default);
ApiConsumerRoute.use('/waba', waba_route_1.default);
ApiConsumerRoute.use('/templates', template_route_1.default);
ApiConsumerRoute.use('/messages', message_route_1.default);
ApiConsumerRoute.use('/contacts', contact_route_1.default);
ApiConsumerRoute.use('/campaigns', campaign_route_1.default);
exports.default = ApiConsumerRoute;
