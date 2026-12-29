'use strict';

const axios = require('axios');
const { findDashboardUploader } = require('./dashboardUploader');
const { normalizeRegistrationPhoneNumber } = require('../../phone');

const DEFAULT_FARMER_API_BASE_URL = 'https://l07yapr0ub.execute-api.ap-south-1.amazonaws.com/prod/farmer-function';

function validateFarmerDetails(details) {
  const name = typeof details?.farmer_name === 'string' ? details.farmer_name.trim() : '';
  const mobile = normalizeRegistrationPhoneNumber(details?.mobile);
  const pincode = typeof details?.pincode === 'string' ? details.pincode.trim() : '';
  const missingFields = [];
  if (!name || name.length > 80) missingFields.push('farmer name');
  if (!/^[6-9]\d{9}$/.test(mobile)) missingFields.push('valid Indian mobile number');
  if (!/^[1-9]\d{5}$/.test(pincode)) missingFields.push('6-digit pincode');
  return {
    valid: missingFields.length === 0,
    missingFields,
    data: { name, mobile, pincode },
  };
}

async function getVerifiedUploader(sender) {
  const owner = await findDashboardUploader(sender);
  return owner && ['fpo', 'vle'].includes(owner.role) ? owner : null;
}

function requestHeaders(sender, idempotencyKey) {
  const apiKey = process.env.KRISHIVAN_INTERNAL_API_KEY?.trim();
  if (!apiKey) throw new Error('KRISHIVAN_INTERNAL_API_KEY must be configured for farmer changes.');
  if (!sender) throw new Error('Verified WhatsApp sender is missing for farmer changes.');
  return {
    'Content-Type': 'application/json',
    'X-Internal-Api-Key': apiKey,
    'X-WhatsApp-Sender': sender,
    'Idempotency-Key': idempotencyKey,
  };
}

function farmerApiBaseUrl() {
  return (process.env.FARMER_SERVICE_BASE_URL || DEFAULT_FARMER_API_BASE_URL).replace(/\/+$/, '');
}

async function createFarmerRecord({ sender, audioMessageId, details }) {
  if (!audioMessageId) throw new Error('WhatsApp audio message ID is required for farmer registration.');
  const validation = validateFarmerDetails(details);
  if (!validation.valid) return { status: 'missing_fields', missingFields: validation.missingFields };
  const owner = await getVerifiedUploader(sender);
  if (!owner) return { status: 'unauthorized' };

  const response = await axios({
    method: 'POST',
    url: `${farmerApiBaseUrl()}/api/${owner.role}/farmers`,
    headers: requestHeaders(sender, `${audioMessageId}:register`),
    data: {
      name: validation.data.name,
      mobile: validation.data.mobile,
      pincode: validation.data.pincode,
      district: details.district || '',
      mandal: details.mandal || '',
      village: details.village || '',
    },
    timeout: 30000,
    validateStatus: () => true,
  });
  if (response.status < 200 || response.status >= 300 || response.data?.success !== true) {
    throw new Error(`Farmer Service rejected voice registration with HTTP ${response.status}.`);
  }
  if (response.data?.data?.registration_status === 'already_registered') {
    return { status: 'already_registered', role: owner.role };
  }

  const farmerId = response.data?.data?.farmer_id || response.data?.data?.farmerId || response.data?.data?.id || null;
  if (owner.role === 'vle' && Array.isArray(details.requirements) && details.requirements.length && !farmerId) {
    throw new Error('Farmer Service registered the farmer without returning an ID for requirement saving.');
  }
  return { status: 'created', role: owner.role, farmerId, mobile: validation.data.mobile };
}

async function saveFarmerRequirements({ sender, audioMessageId, details, role, farmerId, mobile }) {
  const requirements = Array.isArray(details?.requirements) ? details.requirements : [];
  if (requirements.length === 0) return { saved: 0 };
  if (!audioMessageId) throw new Error('WhatsApp audio message ID is required for requirement saving.');

  const owner = await getVerifiedUploader(sender);
  if (!owner || owner.role !== role) {
    return { status: 'unauthorized' };
  }
  const farmerPath =
    role === 'fpo'
      ? `/api/fpo/farmers/${encodeURIComponent(mobile)}/requirements`
      : `/api/vle/farmers/${encodeURIComponent(farmerId || '')}/requirements`;
  if (role === 'vle' && !farmerId) {
    throw new Error('Farmer Service did not return a farmer ID for VLE requirement saving.');
  }
  const requestRequirements = requirements.map((requirement) => {
    const item = typeof requirement?.item === 'string' ? requirement.item.trim() : '';
    if (!item) throw new Error('A spoken farmer requirement is missing its item name.');
    const entry = { category: 'other', product_name: item };
    if (requirement.quantity !== undefined && requirement.quantity !== null && requirement.quantity !== '') {
      const quantity = Number(requirement.quantity);
      entry.quantity = Number.isFinite(quantity) ? quantity : requirement.quantity;
    }
    if (requirement.unit) entry.unit = requirement.unit;
    if (details.required_by) entry.description = `Required by: ${details.required_by}`;
    return entry;
  });
  const response = await axios({
    method: 'POST',
    url: `${farmerApiBaseUrl()}${farmerPath}`,
    headers: requestHeaders(sender, `${audioMessageId}:${role === 'fpo' ? 'requirement' : 'requirements'}`),
    data: { requirements: requestRequirements },
    timeout: 30000,
    validateStatus: () => true,
  });
  const requirementIds = response.data?.data?.requirement_ids;
  if (
    response.status < 200 ||
    response.status >= 300 ||
    response.data?.success !== true ||
    !Array.isArray(requirementIds) ||
    requirementIds.length === 0
  ) {
    throw new Error(`Farmer Service rejected voice requirements with HTTP ${response.status}.`);
  }
  return { saved: requirementIds.length };
}

module.exports = {
  validateFarmerDetails,
  getVerifiedUploader,
  createFarmerRecord,
  saveFarmerRequirements,
};
