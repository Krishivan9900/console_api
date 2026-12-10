import { initializeApp, cert } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import * as fs from 'fs';
import { normalizeFirebasePrivateKey, requireFirebaseEnvironmentVariable } from './firebaseCredentials';

const projectId = requireFirebaseEnvironmentVariable('FIREBASE_PROJECT_ID');
const clientEmail = requireFirebaseEnvironmentVariable('FIREBASE_CLIENT_EMAIL');
const privateKey = normalizeFirebasePrivateKey(requireFirebaseEnvironmentVariable('FIREBASE_PRIVATE_KEY'));
const storageBucket = requireFirebaseEnvironmentVariable('FIREBASE_BUCKET');

export const app = initializeApp({
  credential: cert({
    projectId,
    clientEmail,
    privateKey,
  }),
  storageBucket,
});

// Firebase Storage Bucket
export const bucket = getStorage(app).bucket();

/**
 * Upload image to Firebase Storage
 */
export const uploadImage = async (file: Express.Multer.File): Promise<string> => {
  try {
    const fileName = `products/${Date.now()}-${file.originalname}`;

    const firebaseFile = bucket.file(fileName);

    const fileBuffer = await fs.promises.readFile(file.path);

    await firebaseFile.save(fileBuffer, {
      metadata: {
        contentType: file.mimetype,
      },
    });

    await firebaseFile.makePublic();

    const mediaUrl = `https://storage.googleapis.com/${bucket.name}/${fileName}`;

    console.log('✅ Image uploaded:', mediaUrl);

    return mediaUrl;
  } catch (error) {
    console.error('❌ Firebase upload error:', error);
    throw error;
  }
};
