"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.persistContactImportFile = persistContactImportFile;
exports.downloadContactImportFile = downloadContactImportFile;
const client_s3_1 = require("@aws-sdk/client-s3");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const uuid_1 = require("uuid");
const s3 = new client_s3_1.S3Client({});
function safeFileName(fileName) {
    return path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'contacts.xlsx';
}
async function persistContactImportFile(sourcePath, userId, originalFileName) {
    const bucket = process.env.UPLOADS_BUCKET;
    const storedName = `${(0, uuid_1.v4)()}-${safeFileName(originalFileName)}`;
    if (bucket) {
        const fileKey = `contact-imports/${userId}/${storedName}`;
        const fileInfo = await fs.promises.stat(sourcePath);
        await s3.send(new client_s3_1.PutObjectCommand({
            Bucket: bucket,
            Key: fileKey,
            Body: fs.createReadStream(sourcePath),
            ContentLength: fileInfo.size,
        }));
        return { filePath: fileKey, fileKey };
    }
    if (process.env.LAMBDA_MODE === 'true') {
        throw new Error('UPLOADS_BUCKET must be configured for contact imports in Lambda.');
    }
    const directory = path.join(process.cwd(), 'uploads', 'contacts', userId);
    const filePath = path.join(directory, storedName);
    await fs.promises.mkdir(directory, { recursive: true });
    await fs.promises.copyFile(sourcePath, filePath);
    return { filePath };
}
async function downloadContactImportFile(fileKey) {
    const bucket = process.env.UPLOADS_BUCKET;
    if (!bucket) {
        throw new Error('UPLOADS_BUCKET must be configured to download contact imports.');
    }
    const response = await s3.send(new client_s3_1.GetObjectCommand({ Bucket: bucket, Key: fileKey }));
    if (!response.Body) {
        throw new Error(`Contact import object is empty: ${fileKey}`);
    }
    const directory = path.join(os.tmpdir(), 'console-api', 'contact-imports');
    const filePath = path.join(directory, `${(0, uuid_1.v4)()}-${safeFileName(path.basename(fileKey))}`);
    await fs.promises.mkdir(directory, { recursive: true });
    await fs.promises.writeFile(filePath, await response.Body.transformToByteArray());
    return filePath;
}
