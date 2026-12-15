function normalizeRegistrationPhoneNumber(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
}

function getPhoneNumberVariants(phone) {
  const original = String(phone ?? '').trim();
  const variants = new Set([original]);
  if (!/^[+\d\s().-]+$/.test(original)) return [...variants];
  const digits = original.replace(/\D/g, '');
  const national = normalizeRegistrationPhoneNumber(digits);
  variants.add(digits);
  if (national.length === 10) {
    variants.add(national);
    variants.add(`91${national}`);
    variants.add(`+91${national}`);
  }
  return [...variants];
}

module.exports = { normalizeRegistrationPhoneNumber, getPhoneNumberVariants };
