'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { requireMarketplaceAdmin } = require('../src/app/http/requireMarketplaceAdmin');
async function check(t, authorization, result, error) {
  t.mock.method(axios, 'get', async () => {
    if (error) throw error;
    return { data: result };
  });
  const req = { get: () => authorization },
    res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
  let allowed = false;
  await requireMarketplaceAdmin(req, res, () => {
    allowed = true;
  });
  return { req, res, allowed };
}
test('missing or invalid dashboard authentication is rejected', async (t) => {
  const result = await check(t, undefined);
  assert.equal(result.res.statusCode, 401);
  assert.equal(result.allowed, false);
});
test('employees and organizations cannot administer the workspace even with admin role', async (t) => {
  for (const type of ['employee', 'branch', 'organization', 'hr']) {
    const result = await check(t, 'Bearer test', { valid: true, user: { type, role: 'superadmin' } });
    assert.equal(result.res.statusCode, 403);
    assert.equal(result.allowed, false);
  }
});
test('verified Super Admin identity is attached for audit', async (t) => {
  const result = await check(t, 'Bearer test', { valid: true, user: { id: 'admin-id', type: 'admin', role: 'admin' } });
  assert.equal(result.allowed, true);
  assert.equal(result.req.marketplaceAdmin.id, 'admin-id');
});
test('identity service outages fail closed without treating them as expired login', async (t) => {
  const result = await check(t, 'Bearer test', null, new Error('timeout'));
  assert.equal(result.allowed, false);
  assert.equal(result.res.statusCode, 503);
});
