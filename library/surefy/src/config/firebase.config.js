'use strict';
var __createBinding =
  (this && this.__createBinding) ||
  (Object.create
    ? function (o, m, k, k2) {
        if (k2 === undefined) k2 = k;
        var desc = Object.getOwnPropertyDescriptor(m, k);
        if (!desc || ('get' in desc ? !m.__esModule : desc.writable || desc.configurable)) {
          desc = {
            enumerable: true,
            get: function () {
              return m[k];
            },
          };
        }
        Object.defineProperty(o, k2, desc);
      }
    : function (o, m, k, k2) {
        if (k2 === undefined) k2 = k;
        o[k2] = m[k];
      });
var __setModuleDefault =
  (this && this.__setModuleDefault) ||
  (Object.create
    ? function (o, v) {
        Object.defineProperty(o, 'default', { enumerable: true, value: v });
      }
    : function (o, v) {
        o['default'] = v;
      });
var __importStar =
  (this && this.__importStar) ||
  (function () {
    var ownKeys = function (o) {
      ownKeys =
        Object.getOwnPropertyNames ||
        function (o) {
          var ar = [];
          for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
          return ar;
        };
      return ownKeys(o);
    };
    return function (mod) {
      if (mod && mod.__esModule) return mod;
      var result = {};
      if (mod != null)
        for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== 'default') __createBinding(result, mod, k[i]);
      __setModuleDefault(result, mod);
      return result;
    };
  })();
Object.defineProperty(exports, '__esModule', { value: true });
exports.uploadImage = exports.bucket = exports.app = void 0;
const app_1 = require('firebase-admin/app');
const storage_1 = require('firebase-admin/storage');
const fs = __importStar(require('fs'));
const firebaseCredentials_1 = require('./firebaseCredentials');
const projectId = (0, firebaseCredentials_1.requireFirebaseEnvironmentVariable)('FIREBASE_PROJECT_ID');
const clientEmail = (0, firebaseCredentials_1.requireFirebaseEnvironmentVariable)('FIREBASE_CLIENT_EMAIL');
const privateKey = (0, firebaseCredentials_1.normalizeFirebasePrivateKey)(
  (0, firebaseCredentials_1.requireFirebaseEnvironmentVariable)('FIREBASE_PRIVATE_KEY'),
);
const storageBucket = (0, firebaseCredentials_1.requireFirebaseEnvironmentVariable)('FIREBASE_BUCKET');
exports.app = (0, app_1.initializeApp)({
  credential: (0, app_1.cert)({
    projectId,
    clientEmail,
    privateKey,
  }),
  storageBucket,
});
// Firebase Storage Bucket
exports.bucket = (0, storage_1.getStorage)(exports.app).bucket();
/**
 * Upload image to Firebase Storage
 */
const uploadImage = async (file) => {
  try {
    const fileName = `products/${Date.now()}-${file.originalname}`;
    const firebaseFile = exports.bucket.file(fileName);
    const fileBuffer = await fs.promises.readFile(file.path);
    await firebaseFile.save(fileBuffer, {
      metadata: {
        contentType: file.mimetype,
      },
    });
    await firebaseFile.makePublic();
    const mediaUrl = `https://storage.googleapis.com/${exports.bucket.name}/${fileName}`;
    console.log('✅ Image uploaded:', mediaUrl);
    return mediaUrl;
  } catch (error) {
    console.error('❌ Firebase upload error:', error);
    throw error;
  }
};
exports.uploadImage = uploadImage;
