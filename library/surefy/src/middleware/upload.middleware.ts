import multer from 'multer';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { NextFunction, Request, RequestHandler, Response } from 'express';
import HTTP400Error from '@surefy/exceptions/HTTP400Error';

// Configure storage for file uploads
const storage = multer.diskStorage({
  destination: (req: Request, file: any, cb: any) => {
    const uploadDir = process.env.LAMBDA_MODE === 'true'
      ? path.join(os.tmpdir(), 'console-api', 'uploads', 'temp')
      : path.join(process.cwd(), 'uploads', 'temp');

    // Create directory if it doesn't exist
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }

    cb(null, uploadDir);
  },
  filename: (req: Request, file: any, cb: any) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

// File filter for XLSX files
const xlsx_csvFileFilter = (req: Request, file: any, cb: any) => {
  const allowedMimes = [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
    'application/vnd.ms-excel', // .xls

    // CSV
    'text/csv',
    'application/csv',
    'text/plain',
  ];

  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new HTTP400Error({ message: 'Only Excel files (.xlsx, .xls) are allowed' }));
  }
};

// File filter for media files (images, videos, documents)
const mediaFileFilter = (req: Request, file: any, cb: any) => {
  console.log("File",file.mimetype)
  const allowedMimes = [
    // Images
    'image/jpeg',
    'image/png',
    'image/webp',
    // Videos
    'video/mp4',
    'video/3gpp',
    'video/mpeg',
    // Documents
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    // Audio
    'audio/mpeg',
    'audio/ogg',
    'audio/aac',
    'audio/mpeg',
    'audio/mp3'
  ];

  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new HTTP400Error({ message: 'Invalid file type. Allowed: images (jpg, png, webp), videos (mp4, 3gp), documents (pdf, doc, docx), audio (mp3, ogg, aac)' }));
  }
};

// Multer configurations
const uploadXLSX = multer({
  storage,
  fileFilter: xlsx_csvFileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit for XLSX
  },
});

const uploadMedia = multer({
  storage,
  fileFilter: mediaFileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit for media files
  },
});

function withTemporaryFileCleanup(upload: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    upload(req, res, (error: Error | string | undefined) => {
      res.once('finish', () => {
        const files = [
          ...(req.file ? [req.file] : []),
          ...(Array.isArray(req.files) ? req.files : []),
        ];

        for (const file of files) {
          fs.promises.unlink(file.path).catch((cleanupError: NodeJS.ErrnoException) => {
            if (cleanupError.code !== 'ENOENT') {
              console.error(`Unable to remove temporary upload ${file.path}:`, cleanupError);
            }
          });
        }
      });

      next(error);
    });
  };
}

// Export middleware
export const uploadXLSXMiddleware = withTemporaryFileCleanup(uploadXLSX.single('file'));
export const uploadMediaMiddleware = withTemporaryFileCleanup(uploadMedia.single('file'));
export const uploadMutipleMedia = withTemporaryFileCleanup(uploadMedia.array('images'));
