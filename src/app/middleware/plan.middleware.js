"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkPlanLimit = void 0;
const userPlans_model_1 = __importDefault(require("../models/userPlans.model.js"));
const checkPlanLimit = (type) => {
    return async (req, res, next) => {
        const userId = req.userId;
        const plan = await userPlans_model_1.default.getPlanByUserId(userId);
        if (!plan) {
            // throw new HTTP401Error({ message: 'User Plan Not found or inactive' });
            return res.status(403).json({ message: 'No Active plan found. Subscribe to use Latest Features' });
        }
        const now = new Date();
        if (now < plan.start_date || now > plan.end_date) {
            // throw new HTTP401Error({ message: 'User Plan Expired' });
            await userPlans_model_1.default.update(plan.id, { status: 'EXPIRED', active: false });
            return res.status(403).json({ message: `User ${plan.plan_name} Plan Expired` });
        }
        // ✅ JSON-based logic
        const limit = plan.limits?.[type]?.limit;
        console.log("Limit", limit);
        const used = plan.usage?.[type];
        console.log("Plan Limits", plan.limits, type, limit);
        if (used >= limit && limit !== null) {
            return res.status(403).json({
                message: `${type} Type Plan limit reached`
            });
        }
        next();
    };
};
exports.checkPlanLimit = checkPlanLimit;
