'use strict';

const { createHmac, timingSafeEqual } = require('node:crypto');

// Express calls this before JSON parsing. Re-serializing the payload can
// change whitespace and Unicode escapes and invalidate a genuine signature.
function captureMetaBody(req, _res, buffer) {
  if (req.headers['x-hub-signature-256']) req.metaBody = buffer;
}

function verifyMetaWebhook(req, res, next) {
  const secret = process.env.META_APP_SECRET?.trim();
  req.metaSignatureVerified = false;
  // Older installations can still handle existing messages. Checkout will
  // refuse to start or advance a partner cart without a verified signature.
  if (!secret) return next();
  const header = req.get('X-Hub-Signature-256');
  if (req.metaBody && /^sha256=[a-f0-9]{64}$/i.test(header)) {
    const expected = createHmac('sha256', secret).update(req.metaBody).digest();
    req.metaSignatureVerified = timingSafeEqual(expected, Buffer.from(header.slice(7), 'hex'));
  }
  if (!req.metaSignatureVerified) return res.status(403).json({ success: false, message: 'Invalid Meta signature.' });
  return next();
}

module.exports = { captureMetaBody, verifyMetaWebhook };
