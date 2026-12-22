'use strict';

const normalizeFarmerMobile = (value) => {
  const digits = String(value || '').replace(/\D/g, '');
  const nationalNumber = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(nationalNumber) ? nationalNumber : null;
};

function parseFarmerRegistrationSubmission(message, expectedFlowToken) {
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
  const mobile = normalizeFarmerMobile(values.mobile);
  const pincode = typeof values.pincode === 'string' ? values.pincode.trim() : '';
  const district = typeof values.district === 'string' ? values.district.trim() : '';
  const village = typeof values.village === 'string' ? values.village.trim() : '';
  const mandal = typeof values.mandal === 'string' ? values.mandal.trim() : '';
  const location = values.location;

  if (!name || name.length > 80) {
    return { error: 'Enter a farmer name of 1 to 80 characters.' };
  }
  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!pincode || !/^[0-9]{6}$/.test(pincode)) {
    return { error: 'Enter a valid 6-digit pincode.' };
  }
  if (!location || (typeof location !== 'object') || 
      (typeof location.latitude !== 'number' || typeof location.longitude !== 'number')) {
    return { error: 'Please provide a valid location.' };
  }

  return {
    data: {
      farmer_name: name,
      farmer_mobile: mobile,
      farmer_pincode: pincode,
      district: district,
      village: village,
      mandal: mandal,
      location: location,
    },
  };
}

function parseFarmerRegistrationWithRequirementSubmission(message, expectedFlowToken) {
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
  const mobile = normalizeFarmerMobile(values.mobile);
  const pincode = typeof values.pincode === 'string' ? values.pincode.trim() : '';
  const district = typeof values.district === 'string' ? values.district.trim() : '';
  const village = typeof values.village === 'string' ? values.village.trim() : '';
  const mandal = typeof values.mandal === 'string' ? values.mandal.trim() : '';
  const location = values.location;
  const requirementProductName = typeof values.requirement_product_name === 'string' ? values.requirement_product_name.trim() : '';

  if (!name || name.length > 80) {
    return { error: 'Enter a farmer name of 1 to 80 characters.' };
  }
  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!pincode || !/^[0-9]{6}$/.test(pincode)) {
    return { error: 'Enter a valid 6-digit pincode.' };
  }
  if (!location || (typeof location !== 'object') || 
      (typeof location.latitude !== 'number' || typeof location.longitude !== 'number')) {
    return { error: 'Please provide a valid location.' };
  }
  if (!requirementProductName || requirementProductName.length > 100) {
    return { error: 'Enter a product name (max 100 characters).' };
  }

  const result = {
    data: {
      farmer_name: name,
      farmer_mobile: mobile,
      farmer_pincode: pincode,
      district: district,
      village: village,
      mandal: mandal,
      location: location,
      requirement_product_name: requirementProductName,
    },
  };

  return result;
}

function parseFarmerOrderSubmission(message, expectedFlowToken) {
  const reply = message?.interactive?.nfm_reply;
  if (reply?.name !== 'flow' || typeof reply.response_json !== 'string') {
    return { error: 'The form response could not be read. Please open the order form again.' };
  }

  let response;
  try {
    response = JSON.parse(reply.response_json);
  } catch {
    return { error: 'The form response was invalid. Please open the order form again.' };
  }
  if (
    !response ||
    typeof response !== 'object' ||
    Array.isArray(response) ||
    typeof expectedFlowToken !== 'string' ||
    !expectedFlowToken ||
    response.flow_token !== expectedFlowToken
  ) {
    return { error: 'This order form has expired. Please open a new form.' };
  }

  const values =
    response.data && typeof response.data === 'object' && !Array.isArray(response.data) ? response.data : response;
  const mobile = normalizeFarmerMobile(values.mobile);
  const product = typeof values.product === 'string' ? values.product.trim() : '';
  const orderDate = typeof values.order_date === 'string' ? values.order_date.trim() : '';
  const location = values.location;

  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!product || product.length > 200) {
    return { error: 'Enter a product name (max 200 characters).' };
  }
  if (!orderDate) {
    return { error: 'Please select an order date.' };
  }
  if (!location || (typeof location !== 'object') || 
      (typeof location.latitude !== 'number' || typeof location.longitude !== 'number')) {
    return { error: 'Please provide a valid location.' };
  }

  return {
    data: {
      farmer_mobile: mobile,
      product: product,
      order_date: orderDate,
      location: location,
    },
  };
}

module.exports = {
  normalizeFarmerMobile,
  parseFarmerRegistrationSubmission,
  parseFarmerRegistrationWithRequirementSubmission,
  parseFarmerOrderSubmission,
};
