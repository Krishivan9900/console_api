import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';

const s3 = new S3Client({});

export interface StoredContactImportFile {
  filePath: string;
  fileKey?: string;
}

function safeFileName(fileName: string): string {
  return path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'contacts.xlsx';
}

export async function persistContactImportFile(
  sourcePath: string,
  userId: string,
  originalFileName: string
): Promise<StoredContactImportFile> {
  const bucket = process.env.UPLOADS_BUCKET;
  const storedName = `${uuidv4()}-${safeFileName(originalFileName)}`;

  if (bucket) {
    const fileKey = `contact-imports/${userId}/${storedName}`;
    const fileInfo = await fs.promises.stat(sourcePath);
    await s3.send(new PutObjectCommand({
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

export async function downloadContactImportFile(fileKey: string): Promise<string> {
  const bucket = process.env.UPLOADS_BUCKET;
  if (!bucket) {
    throw new Error('UPLOADS_BUCKET must be configured to download contact imports.');
  }

  const response = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: fileKey }));
  if (!response.Body) {
    throw new Error(`Contact import object is empty: ${fileKey}`);
  }

  const directory = path.join(os.tmpdir(), 'console-api', 'contact-imports');
  const filePath = path.join(directory, `${uuidv4()}-${safeFileName(path.basename(fileKey))}`);
  await fs.promises.mkdir(directory, { recursive: true });
  await fs.promises.writeFile(filePath, await response.Body.transformToByteArray());

  return filePath;
}
