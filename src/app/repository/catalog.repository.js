"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const productVariant_model_1 = __importDefault(require("../models/productVariant.model"));
class catalogRepository {
    async createVariant(data) {
        const variant = await productVariant_model_1.default.create({
            product_group_id: data.product_group_id,
            retailer_id: data.retailer_id,
            name: data.name,
            description: data.description,
            availability: data.availability,
            condition: data.condition,
            price: data.price,
            currency: data.currency,
            brand: data.brand,
            url: data.url,
            image_url: data.image_url,
            color: data.color,
            size: data.size,
            inventory: 0,
            meta_status: data.meta_status
        });
        return variant;
    }
}
exports.default = new catalogRepository();
