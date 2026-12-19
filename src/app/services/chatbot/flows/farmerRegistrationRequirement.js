'use strict';

const normalizeFarmerMobile = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  const nationalNumber = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(nationalNumber) ? nationalNumber : null;
};

function parseFarmerRegistrationRequirementSubmission(message, expectedFlowToken) {
  const reply = message?.interactive?.nfm_reply;
  if (reply?.name !== 'flow' || typeof reply.response_json !== 'string') {
    return { error: 'The form response could not be read. Please open the registration form again.' };
  }

  let response;
  try {
    response = JSON.parse(reply.response_json);
  } catch {
    return { error: 'The form response was invalid. Please open the registration form again.' };
  }
  if (
    !response ||
    typeof response !== 'object' ||
    Array.isArray(response) ||
    typeof expectedFlowToken !== 'string' ||
    !expectedFlowToken ||
    response.flow_token !== expectedFlowToken
  ) {
    return { error: 'This registration form has expired. Please open a new form.' };
  }

  const values =
    response.data && typeof response.data === 'object' && !Array.isArray(response.data) ? response.data : response;
  const name = typeof values.farmer_name === 'string' ? values.farmer_name.trim() : '';
  const village = typeof values.village === 'string' ? values.village.trim() : '';
  const mobile = normalizeFarmerMobile(values.mobile);
  const primaryLanguage = values.primary_language;

  if (!name || name.length > 80) {
    return { error: 'Enter a farmer name of 1 to 80 characters.' };
  }
  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!village || village.length > 80) {
    return { error: 'Enter a village name of 1 to 80 characters.' };
  }
  if (!['te', 'hi', 'en', 'kn'].includes(primaryLanguage)) {
    return { error: 'Choose Telugu, Hindi, English, or Kannada as the preferred language.' };
  }

  const data = {
    farmer_name: name,
    farmer_mobile: mobile,
    farmer_village: village,
    farmer_language: primaryLanguage,
  };

  const hasRequirement = values.requirement_category && typeof values.requirement_category === 'string' && values.requirement_category.trim();
  if (hasRequirement) {
    data.requirement_category = values.requirement_category.trim();
    data.requirement_product_name = typeof values.requirement_product_name === 'string' ? values.requirement_product_name.trim() : '';
    data.requirement_quantity = typeof values.requirement_quantity === 'string' ? values.requirement_quantity.trim() : '';
    data.requirement_unit = typeof values.requirement_unit === 'string' ? values.requirement_unit.trim() : '';
    data.requirement_description = typeof values.requirement_description === 'string' ? values.requirement_description.trim() : '';
  }

  return { data };
}

module.exports = { normalizeFarmerMobile, parseFarmerRegistrationRequirementSubmission };
