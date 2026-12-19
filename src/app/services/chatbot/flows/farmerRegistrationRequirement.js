'use strict';

const { normalizeFarmerMobile, parseFarmerRegistrationSubmission } = require('./farmerRegistration');
const CATEGORIES = new Set(['seeds', 'fertilisers', 'pesticides', 'farm_equipment', 'sell_produce',
  'crop_advisory', 'financial_assistance', 'government_schemes', 'irrigation', 'soil_testing', 'other']);

function parseFarmerRegistrationRequirementSubmission(message, expectedFlowToken) {
  const registration = parseFarmerRegistrationSubmission(message, expectedFlowToken);
  if (registration.error) return registration;
  const response = JSON.parse(message.interactive.nfm_reply.response_json);
  const values = response.data && typeof response.data === 'object' && !Array.isArray(response.data) ? response.data : response;
  const data = { ...registration.data };
  for (const [field, maximum] of [['category', 100], ['product_name', 100], ['unit', 20], ['description', 500]]) {
    const value = values[`requirement_${field}`];
    if (value != null && (typeof value !== 'string' || value.trim().length > maximum)) {
      return { error: `Enter a valid requirement ${field.replace('_', ' ')} (up to ${maximum} characters).` };
    }
    data[`requirement_${field}`] = value?.trim() || '';
  }
  const quantity = values.requirement_quantity;
  const hasQuantity = quantity != null && String(quantity).trim() !== '';
  if (hasQuantity && (!['string', 'number'].includes(typeof quantity) ||
      !Number.isFinite(Number(quantity)) || Number(quantity) <= 0 || Number(quantity) > 1e9)) {
    return { error: 'Enter a positive quantity of at most 1,000,000,000, or leave it blank.' };
  }
  data.requirement_quantity = hasQuantity ? Number(quantity) : '';
  if (!data.requirement_category && [data.requirement_product_name, data.requirement_unit, data.requirement_description, hasQuantity].some(Boolean)) {
    return { error: 'Choose a requirement category, or clear the optional requirement fields.' };
  }
  if (data.requirement_category && !CATEGORIES.has(data.requirement_category)) {
    return { error: 'Choose a valid requirement category.' };
  }
  return { data };
}

module.exports = { normalizeFarmerMobile, parseFarmerRegistrationRequirementSubmission };
