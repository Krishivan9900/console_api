"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const Controller_1 = require("../../../../library/surefy/src/utils/Controller.js");
const session_service_1 = __importDefault(require("../../services/session.service"));
class SessionController {
    constructor() {
        /**
         * GET
         * stored_chatbot_session_data
         */
        this.getStoredSessions = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const filters = {
                status: req.query.status,
                phone_number_id: req.query.phone_number,
                search: req.query.search,
                page: req.query.page,
                limit: req.query.limit,
            };
            const storedSessions = await session_service_1.default.storedSession(req.companyId, filters);
            (0, Controller_1.successResponse)(req, res, "Stored session retrived succesfully", storedSessions);
        });
        this.updateCustomerQuery = (0, Controller_1.tryCatchAsync)(async (req, res) => {
            const { queryId } = req.params;
            const updateSession = await session_service_1.default.updateStoredSession(req.companyId, req.userId, queryId, req.body);
            (0, Controller_1.successResponse)(req, res, "Update Query Session", updateSession);
        });
    }
}
exports.default = new SessionController();
