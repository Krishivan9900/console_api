const mongoose = require('mongoose');
const { connectMongo } = require('../../database/mongo.database');

/**
 * @typedef {Object} MetaWebhookEventModel
 * @property {(eventKey: string, leaseExpiresAt: Date) => Promise<boolean>} claim
 * @property {(eventKey: string) => Promise<void>} markProcessed
 * @property {(eventKey: string, errorName: string) => Promise<void>} markFailed
 */

const metaWebhookEventSchema = new mongoose.Schema({
  event_key: { type: String, required: true },
  status: {
    type: String,
    enum: ['processing', 'completed', 'failed'],
    required: true,
  },
  attempt_count: { type: Number, default: 0, min: 0 },
  lease_expires_at: { type: Date, default: null },
  processed_at: { type: Date, default: null },
  last_error: { type: String, default: null, maxlength: 120 },
}, {
  collection: 'meta_webhook_events',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  versionKey: false,
});

metaWebhookEventSchema.index({ event_key: 1 }, { unique: true });
metaWebhookEventSchema.index({ status: 1, lease_expires_at: 1 });

metaWebhookEventSchema.statics.claim = async function (eventKey, leaseExpiresAt) {
  await connectMongo();
  const now = new Date();
  const claimed = await this.findOneAndUpdate(
    {
      event_key: eventKey,
      $or: [
        { status: 'failed' },
        { lease_expires_at: { $lte: now } },
      ],
    },
    {
      $set: {
        status: 'processing',
        lease_expires_at: leaseExpiresAt,
        processed_at: null,
        last_error: null,
        updated_at: now,
      },
      $inc: { attempt_count: 1 },
    },
    { new: true, runValidators: true },
  ).exec();

  if (claimed) return true;

  try {
    await this.create({
      event_key: eventKey,
      status: 'processing',
      attempt_count: 1,
      lease_expires_at: leaseExpiresAt,
    });
    return true;
  } catch (error) {
    if (error?.code === 11000) return false;
    throw error;
  }
};

metaWebhookEventSchema.statics.markProcessed = async function (eventKey) {
  await connectMongo();
  const now = new Date();
  const result = await this.updateOne(
    { event_key: eventKey, status: 'processing' },
    {
      $set: {
        status: 'completed',
        processed_at: now,
        lease_expires_at: null,
        last_error: null,
        updated_at: now,
      },
    },
  ).exec();

  if (result.matchedCount !== 1) {
    throw new Error('Webhook event processing claim was lost before completion.');
  }
};

metaWebhookEventSchema.statics.markFailed = async function (eventKey, errorName) {
  await connectMongo();
  await this.updateOne(
    { event_key: eventKey, status: 'processing' },
    {
      $set: {
        status: 'failed',
        lease_expires_at: null,
        last_error: errorName.slice(0, 120),
        updated_at: new Date(),
      },
    },
  ).exec();
};

/** @type {MetaWebhookEventModel} */
module.exports = mongoose.models.MetaWebhookEvent
  || mongoose.model('MetaWebhookEvent', metaWebhookEventSchema);
