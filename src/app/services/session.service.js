"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const storesSession_model_1 = __importDefault(require("../models/storesSession.model"));
class SessionService {
    async storedSession(company_id, filters) {
        const session_data = await storesSession_model_1.default.getSessionsByCompanyId(company_id, filters);
        return session_data || [];
    }
    async updateStoredSession(company_id, user_id, queryId, data) {
        return await storesSession_model_1.default.update(queryId, {
            user_id: user_id,
            company_id: company_id,
            status: data.status
        });
    }
}
exports.default = new SessionService();
