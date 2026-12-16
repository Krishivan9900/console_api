"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const productVariant_model_1 = __importDefault(require("../models/productVariant.model"));
const mongoose = require("mongoose");
const { randomUUID } = require("node:crypto");

class catalogRepository {
    async withMarketplaceCatalog(catalogId, run) {
        const db = mongoose.connection.db;
        const phones = { deleted_at: null };
        if (process.env.META_PHONE_NUMBER_ID) phones.phone_number_id = process.env.META_PHONE_NUMBER_ID;
        const owners = await db.collection("phone_numbers").find(phones)
            .project({ company_id: 1, user_id: 1 }).limit(2).toArray();
        if (owners.length !== 1 || !owners[0].company_id || !owners[0].user_id) {
            throw new Error("Configure the WhatsApp number for this catalog.");
        }
        const { company_id, user_id } = owners[0];
        const scope = { company_id, user_id, catalog_id: catalogId, source: 'marketplace' };
        const locks = db.collection('catalog_sync_locks');
        const token = randomUUID();
        try {
            await locks.updateOne({ _id: catalogId, expires_at: { $lte: new Date() } },
                { $set: { token, expires_at: new Date(Date.now() + 90000) } }, { upsert: true });
        } catch (error) {
            if (error.code !== 11000) throw error;
            throw Object.assign(new Error('A catalog sync is already running.'), { statusCode: 409 });
        }
        try {
            const local = await db.collection('product_variants').find(scope)
                .project({ variant_id: 1, retailer_id: 1, source_hash: 1, meta_status: 1 }).toArray();
            return await run({ local, save: rows => this.saveMarketplaceCatalog(db, scope, rows) });
        } finally {
            await locks.deleteOne({ _id: catalogId, token });
        }
    }

    async saveMarketplaceCatalog(db, scope, rows) {
        const variants = db.collection('product_variants');
        const groups = db.collection('product_groups');
        const now = new Date();
        const categories = [...new Set(rows.map(row => row.category))];
        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                const ids = new Map();
                for (const category of categories) {
                    const filter = { ...scope, group_name: category };
                    const existing = await groups.findOne(filter, { session, projection: { id: 1 } });
                    const id = existing?.id || randomUUID();
                    ids.set(category, id);
                    await groups.updateOne(filter, {
                        $set: { id, categories: [category], updated_at: now, deleted_at: null },
                        $setOnInsert: { created_at: now },
                    }, { upsert: true, session });
                }
                if (rows.length) {
                    await variants.bulkWrite(rows.map(row => ({ updateOne: {
                        filter: { ...scope, variant_id: row.variant_id },
                        update: {
                            $set: { ...row, product_group_id: ids.get(row.category), updated_at: now, deleted_at: null },
                            $setOnInsert: { id: randomUUID(), created_at: now },
                        }, upsert: true,
                    } })), { session });
                }
                // Retire only records previously imported by this account's marketplace sync.
                const retire = { $set: { deleted_at: now, updated_at: now } };
                await variants.updateMany({ ...scope, deleted_at: null, variant_id: { $nin: rows.map(row => row.variant_id) } }, retire, { session });
                await groups.updateMany({ ...scope, deleted_at: null, group_name: { $nin: categories } }, retire, { session });
            });
        } finally {
            await session.endSession();
        }
    }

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
