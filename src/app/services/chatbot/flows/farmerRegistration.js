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
  const genderValue = typeof values.gender === 'string' ? values.gender.trim().toLowerCase() : '';
  const gender = ['male', 'female', 'other'].includes(genderValue)
    ? `${genderValue[0].toUpperCase()}${genderValue.slice(1)}`
    : null;
  const totalLandValue =
    typeof values.total_land === 'number' && Number.isFinite(values.total_land)
      ? String(values.total_land)
      : typeof values.total_land === 'string'
        ? values.total_land.trim()
        : '';
  const totalLand = Number(totalLandValue);
  const district = typeof values.district === 'string' ? values.district.trim() : '';
  const village = typeof values.village === 'string' ? values.village.trim() : '';
  const mandal = typeof values.mandal === 'string' ? values.mandal.trim() : '';
  const lookupPincode = typeof values.lookup_pincode === 'string' ? values.lookup_pincode.trim() : '';

  if (!name || name.length > 80) {
    return { error: 'Enter a farmer name of 1 to 80 characters.' };
  }
  if (!mobile) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!/^[1-9]\d{5}$/.test(pincode)) {
    return { error: 'Enter a valid 6-digit pincode.' };
  }
  if (!gender) {
    return { error: 'Select a gender.' };
  }
  if (!/^\d+(?:\.\d+)?$/.test(totalLandValue) || !Number.isFinite(totalLand) || totalLand > 1e9) {
    return { error: 'Enter total land in acres as a non-negative number.' };
  }
  if (lookupPincode && lookupPincode !== pincode) {
    return { error: 'Pincode changed. Find the location again before submitting.' };
  }
  return {
    data: {
      farmer_name: name,
      farmer_mobile: mobile,
      farmer_pincode: pincode,
      farmer_gender: gender,
      farmer_total_land: totalLand,
      district: district,
      village: village,
      mandal: mandal,
    },
  };
}

function parseFarmerOrderSubmission(message, expectedFlowToken, options = {}) {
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

  if (!mobile && (!options.allowMissingMobile || String(values.mobile ?? '').trim())) {
    return { error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  if (!product || product.length > 200) {
    return { error: 'Enter a product name (max 200 characters).' };
  }

  return {
    data: {
      farmer_mobile: mobile,
      product,
    },
  };
}

module.exports = {
  normalizeFarmerMobile,
  parseFarmerRegistrationSubmission,
  parseFarmerOrderSubmission,
};
