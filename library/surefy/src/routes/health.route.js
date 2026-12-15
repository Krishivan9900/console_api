"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mongo_database_1 = require("../../../../src/database/mongo.database.js");
const HealthRoute = (0, express_1.Router)();
HealthRoute.get('/', async (req, res) => {
    try {
        await (0, mongo_database_1.connectMongo)();
        const mongoose = require('mongoose');
        await mongoose.connection.db.admin().ping();
        const mongoConnected = (0, mongo_database_1.isMongoConnected)();
        res.status(mongoConnected ? 200 : 503).json({
            success: mongoConnected,
            message: mongoConnected ? 'Service is healthy' : 'MongoDB is disconnected',
            data: {
                status: mongoConnected ? 'UP' : 'DOWN',
                timestamp: new Date().toISOString(),
                database: 'Connected',
                mongodb: mongoConnected ? 'Connected' : 'Disconnected',
            },
        });
    }
    catch (error) {
        console.error('DB ERROR 👉', error); // 👈 ADD THIS
        res.status(503).json({
            success: false,
            message: 'Service is unhealthy',
            data: {
                status: 'DOWN',
                timestamp: new Date().toISOString(),
                database: 'Disconnected',
                error: error?.message, // 👈 ADD THIS
            },
        });
    }
});
exports.default = HealthRoute;
