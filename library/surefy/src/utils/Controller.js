"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorResponse = exports.successResponse = exports.tryCatchAsync = void 0;
const HttpStatusCode_1 = require("./HttpStatusCode");
const Response_1 = require("./Response");
const tryCatchAsync = (fn) => {
    return async (req, res, next) => {
        try {
            await fn(req, res, next);
        }
        catch (error) {
            next(error);
        }
    };
};
exports.tryCatchAsync = tryCatchAsync;
const successResponse = (req, res, message, data, statusCode = HttpStatusCode_1.HttpStatusCode.OK) => {
    return (0, Response_1.sendResponse)(res, statusCode, true, message, data);
};
exports.successResponse = successResponse;
const errorResponse = (req, res, message, error, statusCode = HttpStatusCode_1.HttpStatusCode.INTERNAL_SERVER_ERROR) => {
    return (0, Response_1.sendResponse)(res, statusCode, false, message, undefined, error);
};
exports.errorResponse = errorResponse;
