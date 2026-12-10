import { createPrivateKey } from 'node:crypto';

export function requireFirebaseEnvironmentVariable(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} must be configured for Firebase Admin.`);
  }
  return value;
}

export function normalizeFirebasePrivateKey(value: string): string {
  let privateKey = value.trim();

  if (
    (privateKey.startsWith('"') && privateKey.endsWith('"')) ||
    (privateKey.startsWith("'") && privateKey.endsWith("'"))
  ) {
    privateKey = privateKey.slice(1, -1).trim();
  }

  privateKey = privateKey
    .replace(/(?:\\+r)?\\+n/g, '\n')
    .replace(/\r\n?/g, '\n')
    .trim();

  try {
    createPrivateKey(privateKey);
  } catch {
    throw new Error(
      'FIREBASE_PRIVATE_KEY must be a complete, valid PEM private key. Copy the full service-account private_key into the Lambda environment as literal newlines or escaped \\n.',
    );
  }

  return privateKey;
}
