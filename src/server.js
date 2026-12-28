'use strict';
var __importDefault =
  (this && this.__importDefault) ||
  function (mod) {
    return mod && mod.__esModule ? mod : { default: mod };
  };
Object.defineProperty(exports, '__esModule', { value: true });
const server_1 = __importDefault(require('../library/surefy/src/server.js'));
const api_route_1 = __importDefault(require('./routes/api.route.js'));
const campaignScheduler_service_1 = __importDefault(require('./app/services/campaignScheduler.service.js'));
const mongo_database_1 = require('./database/mongo.database.js');

async function startApplication() {
  await (0, mongo_database_1.connectMongo)();
  campaignScheduler_service_1.default.start();
  await (0, server_1.default)([{ basePath: '/v1', route: api_route_1.default }]);
}

// Only start the HTTP server and scheduler outside worker and Lambda modes.
if (process.env.WORKER_MODE !== 'true' && process.env.LAMBDA_MODE !== 'true') {
  startApplication().catch((error) => {
    console.error('Application startup failed:', (0, mongo_database_1.getSafeErrorMessage)(error));
    process.exitCode = 1;
  });
} else if (process.env.WORKER_MODE === 'true') {
  console.log('Worker mode detected - skipping server startup');
} else {
  console.log('Lambda mode detected - skipping server startup');
}
