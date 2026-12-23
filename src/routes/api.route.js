'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const express_1 = require('express');
const auth_route_1 = __importDefault(require('./auth.route'));
const admin_route_1 = __importDefault(require('./admin.route'));
const apiConsumer_route_1 = __importDefault(require('./apiConsumer.route'));
const webhookPublic_route_1 = __importDefault(require('./webhookPublic.route'));
const ApiRoute = (0, express_1.Router)();
/**
 * Route Structure:
 * - /v1/auth/* - Authentication routes (login, register)
 * - /v1/admin/* - JWT-protected routes for admin/company dashboard users
 * - /v1/api/* - API key protected routes for external API consumers
 * - /v1/webhooks/* - Public webhook endpoints (Meta webhooks)
 *
 * User Flow:
 * 1. Admin creates company + initial user via POST /v1/admin/companies (JWT required, includes user credentials)
 * 2. Admin shares login credentials with company user
 * 3. Company user logs in via POST /v1/auth/login (gets JWT token)
 * 4. Company user connects WhatsApp Business account via POST /v1/admin/waba (JWT required)
 */
const { uploadVariantImage } = require('../app/http/variantImage');
ApiRoute.post('/internal/variant-images/:variantId', uploadVariantImage);

const { requireMarketplaceAdmin } = require('../app/http/requireMarketplaceAdmin');
const catalog = require('../app/http/controllers/catalog.controller').default;
ApiRoute.post('/whatsapp/catalog/sync', requireMarketplaceAdmin, catalog.syncOrganizationVariants);
const { handleFlowDataExchange } = require('../app/services/chatbot/flowDataExchange');
ApiRoute.post('/whatsapp/flows/farmer-pincode/data-exchange', async (req, res) => {
  try {
    const encryptedResponse = await handleFlowDataExchange(req.body);
    res.type('text/plain').send(encryptedResponse);
  } catch (error) {
    console.error('WhatsApp Flow data exchange failed:', error.message);
    res.status(error.status || 500).json({ error: 'WhatsApp Flow request could not be processed.' });
  }
});
ApiRoute.use('/whatsapp/chatflows', require('./chatflow.route'));

// Public routes - no authentication
ApiRoute.use('/auth', auth_route_1.default); // Login, register
// Public AI routes - no authentication
// ApiRoute.use
// Public webhook routes - no authentication (Meta webhooks validated with their own signature)
ApiRoute.use('/webhooks', webhookPublic_route_1.default);
// Admin routes - JWT authentication required (for dashboard users)
ApiRoute.use('/admin', admin_route_1.default);
// API Consumer routes - API key authentication required (for programmatic access)
ApiRoute.use('/api', apiConsumer_route_1.default);
exports.default = ApiRoute;
