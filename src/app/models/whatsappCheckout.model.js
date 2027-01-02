'use strict';

const mongoose = require('mongoose');

// One active cart per business number and sender, independent of the bot's
// current menu. Expiry is also checked on reads because TTL deletion is async.
const schema = new mongoose.Schema({
  _id: String,
  token: { type: String, required: true },
  role: { type: String, enum: ['fpo', 'vle'], required: true },
  language: { type: String, enum: ['en', 'hi', 'te', 'kn'], default: 'en' },
  step: { type: String, enum: ['farmer', 'address', 'review', 'placing', 'placed'] },
  cart: [{ _id: false, marketplace_id: String, qty: Number }],
  mobile: String,
  address: String,
  quoteId: String,
  prompt: mongoose.Schema.Types.Mixed,
  lastMessageId: String,
  expiresAt: { type: Date, expires: 0 },
}, { versionKey: false, collection: 'whatsapp_checkouts' });

module.exports = mongoose.models.WhatsAppCheckout || mongoose.model('WhatsAppCheckout', schema);
