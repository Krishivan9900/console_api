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

  if (!name || name.length > 80) {
    return { error: 'Enter a farmer name of 1 to 80 characters.' };
  }
  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!pincode || !/^[0-9]{6}$/.test(pincode)) {
    return { error: 'Enter a valid 6-digit pincode.' };
  }

  return {
    data: {
      farmer_name: name,
      farmer_mobile: mobile,
      farmer_pincode: pincode,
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
  const requirementCategory = typeof values.requirement_category === 'string' ? values.requirement_category.trim() : '';
  const requirementProductName = typeof values.requirement_product_name === 'string' ? values.requirement_product_name.trim() : '';
  const requirementQuantity = typeof values.requirement_quantity === 'string' ? values.requirement_quantity.trim() : '';
  const requirementUnit = typeof values.requirement_unit === 'string' ? values.requirement_unit.trim() : '';
  const requirementDescription = typeof values.requirement_description === 'string' ? values.requirement_description.trim() : '';

  if (!name || name.length > 80) {
    return { error: 'Enter a farmer name of 1 to 80 characters.' };
  }
  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!pincode || !/^[0-9]{6}$/.test(pincode)) {
    return { error: 'Enter a valid 6-digit pincode.' };
  }

  const result = {
    data: {
      farmer_name: name,
      farmer_mobile: mobile,
      farmer_pincode: pincode,
    },
  };

  if (requirementCategory) {
    result.data.requirement_category = requirementCategory;
    result.data.requirement_product_name = requirementProductName;
    result.data.requirement_quantity = requirementQuantity;
    result.data.requirement_unit = requirementUnit;
    result.data.requirement_description = requirementDescription;
  }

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

  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!product || product.length > 200) {
    return { error: 'Enter a product name (max 200 characters).' };
  }
  if (!orderDate) {
    return { error: 'Please select an order date.' };
  }

  return {
    data: {
      farmer_mobile: mobile,
      product: product,
      order_date: orderDate,
    },
  };
}

module.exports = {
  normalizeFarmerMobile,
  parseFarmerRegistrationSubmission,
  parseFarmerRegistrationWithRequirementSubmission,
  parseFarmerOrderSubmission,
};
