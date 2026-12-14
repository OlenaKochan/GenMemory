import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { badRequest } from '../utils.js';

fs.mkdirSync(config.uploadsDir, { recursive: true });

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const DOCUMENT_TYPES = [...IMAGE_TYPES, 'application/pdf'];

const storage = multer.diskStorage({
  destination: config.uploadsDir,
  // Random names: uploaded files cannot be guessed or overwrite each other.
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.bin';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

function makeUploader(allowedTypes) {
  return multer({
    storage,
    limits: { fileSize: 20 * 1024 * 1024, files: 20 },
    fileFilter: (req, file, cb) => {
      if (allowedTypes.includes(file.mimetype)) return cb(null, true);
      cb(badRequest(`"${file.originalname}" is not a supported file type.`));
    },
  });
}

export const uploadImages = makeUploader(IMAGE_TYPES);
export const uploadDocuments = makeUploader(DOCUMENT_TYPES);

/** Public URL path for a stored file name. */
export const fileUrl = (fileName) => `/uploads/${fileName}`;

/** Deletes a file previously returned by fileUrl(). Ignores missing files. */
export function removeUpload(urlPath) {
  if (!urlPath?.startsWith('/uploads/')) return;
  const file = path.join(config.uploadsDir, path.basename(urlPath));
  fs.promises.unlink(file).catch(() => {});
}
