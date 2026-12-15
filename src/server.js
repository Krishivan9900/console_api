"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const server_1 = __importDefault(require("../library/surefy/src/server.js"));
const api_route_1 = __importDefault(require("./routes/api.route.js"));
const campaignScheduler_service_1 = __importDefault(require("./app/services/campaignScheduler.service.js"));
// Only start the HTTP server and scheduler outside worker and Lambda modes.
if (process.env.WORKER_MODE !== 'true' &&
    process.env.LAMBDA_MODE !== 'true') {
    // Start the campaign scheduler
    campaignScheduler_service_1.default.start();
    (0, server_1.default)([{ basePath: '/v1', route: api_route_1.default }]);
}
else if (process.env.WORKER_MODE === 'true') {
    console.log('Worker mode detected - skipping server startup');
}
else {
    console.log('Lambda mode detected - skipping server startup');
}
