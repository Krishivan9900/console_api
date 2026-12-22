'use strict';

const { normalizeFarmerMobile, parseFarmerRegistrationSubmission } = require('./farmerRegistration');

function parseFarmerRegistrationRequirementSubmission(message, expectedFlowToken) {
  const registration = parseFarmerRegistrationSubmission(message, expectedFlowToken);
  if (registration.error) return registration;
  const response = JSON.parse(message.interactive.nfm_reply.response_json);
  const values = response.data && typeof response.data === 'object' && !Array.isArray(response.data) ? response.data : response;
  const data = { ...registration.data };
  
  const requirementProductName = values.requirement_product_name;
  if (!requirementProductName || typeof requirementProductName !== 'string' || requirementProductName.trim().length > 100) {
    return { error: 'Enter a valid product name (up to 100 characters).' };
  }
  data.requirement_product_name = requirementProductName.trim();
  
  return { data };
}

module.exports = { normalizeFarmerMobile, parseFarmerRegistrationRequirementSubmission };
