'use strict';
const { Router } = require('express');
const mongoose = require('mongoose');
const { requireMarketplaceAdmin } = require('../app/http/requireMarketplaceAdmin');
const { createChatflowService } = require('../app/services/chatflow/service');
const router = Router();
router.use(requireMarketplaceAdmin);
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
const endpoint = (fn) => async (req, res, next) => {
  try {
    const service = createChatflowService(
      mongoose.connection.db,
      () => mongoose.connection.getClient().startSession(),
      process.env.META_PHONE_NUMBER_ID?.trim() || '760184003848443',
    );
    const actor = String(req.marketplaceAdmin?.id || req.marketplaceAdmin?.userId || 'superadmin');
    res.json({ success: true, data: await fn(service, req, actor) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    next(error);
  }
};
router.get(
  '/config',
  endpoint((s) => s.config()),
);
router.get(
  '/',
  endpoint((s) => s.list()),
);
router.post(
  '/',
  endpoint((s, r, a) => s.create(r.body || {}, a)),
);
router.get(
  '/:id',
  endpoint((s, r) => s.get(r.params.id)),
);
router.put(
  '/:id',
  endpoint((s, r, a) => s.save(r.params.id, r.body || {}, a)),
);
router.post(
  '/:id/publish',
  endpoint((s, r, a) => s.publish(r.params.id, r.body || {}, a)),
);
router.post(
  '/:id/unpublish',
  endpoint((s, r) => s.unpublish(r.params.id, r.body || {})),
);
router.delete(
  '/:id',
  endpoint((s, r) => s.remove(r.params.id, r.body || {})),
);
module.exports = router;
