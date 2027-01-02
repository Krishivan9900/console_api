'use strict';

const axios = require('axios');
const { createHash } = require('node:crypto');
const { connectMongo } = require('../../database/mongo.database');
const Checkout = require('../models/whatsappCheckout.model');
const variants = require('../models/productVariant.model');
const { findDashboardUploader } = require('./dashboardUploader');
const { normalizeFarmerMobile } = require('./chatbot/flows/farmerRegistration');

const api = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';
const text = body => ({ type: 'text', text: body });
const checkoutText = require('./chatbot/checkoutText');
const money = amount => '₹' + Number(amount).toFixed(2);
const lifetime = 30 * 60 * 1000;

function buttons({ token, language }, body, retry = false) {
  const copy = checkoutText[language];
  const choices = retry ? [['confirm', copy.check]] : [['confirm', copy.place], ['cancel', copy.cancel]];
  return { type: 'interactive', interactive: {
    type: 'button', body: { text: body },
    action: { buttons: choices.map(([action, title]) => ({
      type: 'reply', reply: { id: 'checkout:' + token + ':' + action, title },
    })) },
  } };
}

function review(draft, quote) {
  const copy = checkoutText[draft.language];
  const lines = quote.cart.map(item => [item.product_name, item.variantName, '×' + item.qty, money(item.price), copy.each].filter(Boolean).join(' '));
  const total = copy.delivery + ' ' + money(quote.delivery_charges) + '\n*' + copy.total + ' ' + money(quote.total_price) + '* (' + copy.cash + ')';
  const buyer = copy[draft.role];
  const summary = buyer + '\n' + quote.customer_name + ' · ' + quote.contact_phone +
    '\n' + quote.delivery_address + '\n\n' + total;
  const body = [summary, ...lines].join('\n');
  if (body.length <= 1024) return buttons(draft, body);
  // Keep all lines visible even for a long cart. WhatsApp button bodies are short.
  const messages = [];
  for (const line of [summary, ...lines]) {
    const last = messages.at(-1);
    if (last && last.text.length + line.length < 4000) last.text += '\n' + line;
    else messages.push(text(line));
  }
  messages.push(buttons(draft, buyer + '\n' + total));
  return { messages };
}

async function sendToFarmerService(sender, draft, preview) {
  const key = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
  if (!key) throw new Error('Farmer Service authentication is unavailable');
  const base = (process.env.FARMER_SERVICE_BASE_URL || api).replace(/\/+$/, '');
  const path = draft.role === 'fpo' ? '/api/fpo/orders' : '/api/vle/farmers/' + draft.mobile + '/requirements';
  const headers = { 'X-Internal-Api-Key': key, 'X-WhatsApp-Sender': sender };
  if (!preview) headers['Idempotency-Key'] = draft.token + ':checkout';
  const body = { cart: draft.cart, delivery_address: draft.address };
  if (!preview) body.quote_id = draft.quoteId;
  return axios.post(base + path + (preview ? '/preview' : ''), body, {
    headers, maxRedirects: 0, timeout: 15000, validateStatus: () => true,
  });
}

async function start(message, scope, language, verified) {
  const copy = checkoutText[language];
  const refused = () => text(copy.refused);
  let account;
  try {
    account = await findDashboardUploader(message.from);
  } catch {
    return text(copy.unavailable);
  }
  if (!['fpo', 'vle'].includes(account?.role)) return null; // Existing customer/parent orders.
  if (verified !== true) return text(copy.unavailable);
  const { product_items: items, catalog_id: catalog } = message.order || {};
  if (!message.id || !catalog || !Array.isArray(items) || !items.length || items.length > 100) return refused();
  const cart = [];
  for (const item of items) {
    if (typeof item?.product_retailer_id !== 'string' || !item.product_retailer_id ||
        !/^\d+$/.test(String(item.quantity)) || !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) < 1) return refused();
    const row = await variants.findByRetailerId(item.product_retailer_id, catalog);
    const marketplace_id = row?.marketplace_id || row?.variant_id;
    if (!marketplace_id || cart.some(line => line.marketplace_id === marketplace_id)) return refused();
    cart.push({ marketplace_id, qty: Number(item.quantity) });
  }
  const role = account.role;
  const prompt = text(copy[role] + '\n' + (role === 'fpo' ? copy.address : copy.mobile));
  const token = createHash('sha256').update(JSON.stringify([scope, message.id])).digest('hex');
  const draft = { _id: scope, token, role, language, step: role === 'fpo' ? 'address' : 'farmer',
    cart, prompt, lastMessageId: message.id, expiresAt: new Date(Date.now() + lifetime) };
  const existing = await Checkout.findById(scope).lean();
  if (existing?.token === token) return existing.expiresAt > new Date() ? existing.prompt : text(copy.expired);
  if (existing?.step === 'placing' && existing.expiresAt > new Date()) return existing.prompt;
  try {
    const saved = await Checkout.findOneAndReplace({ _id: scope, ...(existing ? { token: existing.token, step: existing.step } : { token: null }) },
      draft, { upsert: true, new: true });
    return saved.prompt;
  } catch (error) {
    if (error.code !== 11000) throw error;
    return text(copy.busy);
  }
}

async function handle(message, phoneNumberId, { language: selectedLanguage, verified } = {}) {
  const button = message.interactive?.button_reply?.id || '';
  const action = /^checkout:([a-f0-9]{64}):(confirm|cancel)$/.exec(button);
  const answer = message.type === 'text' ? message.text?.body?.trim() : '';
  if (!message.from || !phoneNumberId || (!action && !answer && message.type !== 'order')) return null;
  await connectMongo();
  const scope = phoneNumberId + ':' + message.from;
  const language = Object.hasOwn(checkoutText, selectedLanguage) ? selectedLanguage : 'en';
  if (message.type === 'order') return start(message, scope, language, verified);
  const draft = await Checkout.findOne({ _id: scope, expiresAt: { $gt: new Date() } }).lean();
  const copy = checkoutText[draft?.language || language];
  const expired = () => text(copy.expired);
  if (!draft || (action && action[1] !== draft.token)) return action ? expired() : null;
  if (verified !== true) return text(copy.unavailable);
  if (draft.step === 'placed') return action?.[2] === 'confirm' ? draft.prompt : null;
  if (message.id === draft.lastMessageId && draft.step !== 'placing') return draft.prompt;
  const filter = { _id: scope, token: draft.token, step: draft.step, expiresAt: { $gt: new Date() } };
  const advance = async (step, prompt, fields = {}) => {
    const update = { ...fields, step, prompt, lastMessageId: message.id };
    const result = await Checkout.updateOne(filter, { $set: update });
    return result.matchedCount ? prompt : expired();
  };
  if (draft.step !== 'placing' && (action?.[2] === 'cancel' || /^(cancel|menu)$/i.test(answer))) {
    const removed = await Checkout.deleteOne(filter);
    if (!removed.deletedCount) return expired();
    return /^menu$/i.test(answer) ? null : text(copy.cancelled);
  }
  if (draft.step === 'farmer') {
    const mobile = normalizeFarmerMobile(answer);
    if (!mobile || !/^(?:\+?91)?[6-9]\d{9}$/.test(answer)) return draft.prompt;
    return advance('address', text(copy.address), { mobile });
  }
  if (draft.step === 'address') {
    if (!answer || answer.length > 1000) return draft.prompt;
    const unavailable = text(copy.previewFailed);
    let response;
    try {
      response = await sendToFarmerService(message.from, { ...draft, address: answer }, true);
    } catch {
      return unavailable;
    }
    const quote = response.data?.data;
    if (response.status >= 500 || response.status === 429) return unavailable;
    if (response.status !== 200 || !response.data?.success || !quote?.quote_id || !quote.cart?.length) {
      await Checkout.deleteOne(filter);
      return text(response.status === 404 && draft.role === 'vle' ? copy.noFarmer : copy.refused);
    }
    return advance('review', review(draft, quote), { address: answer, quoteId: quote.quote_id });
  }
  if (action?.[2] !== 'confirm') return draft.prompt;
  const retry = buttons(draft, copy.pending, true);
  if (draft.step === 'review') {
    const claimed = await advance('placing', retry);
    if (claimed !== retry) return claimed;
    filter.step = 'placing';
  }
  let response;
  try {
    response = await sendToFarmerService(message.from, draft, false);
  } catch {
    // The server may already have committed. Reuse the original cart key.
    return retry;
  }
  const result = response.data;
  if (response.status >= 500 || [408, 429].includes(response.status)) return retry;
  if (response.status >= 400) {
    await Checkout.deleteOne(filter);
    return text(response.status === 409 ? copy.changed : copy.refused);
  }
  if (response.status !== 201 || result?.success !== true || !result.orderId || !result.invoice?.id || result.data?.total_price == null) return retry;
  const confirmation = text(copy.placed(result.orderId, money(result.data.total_price), result.invoice.prefix + result.invoice.number) +
    (draft.role === 'fpo' ? ' ' + copy.dashboard : ''));
  return advance('placed', confirmation, { cart: [], address: '', mobile: '', quoteId: '' });
}

module.exports = { handle };
