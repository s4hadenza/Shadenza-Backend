import multer from 'multer';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ApiError } from '../utils/ApiError.js';

const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

function matchesMagicBytes(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return false;
  }

  if (mimeType === 'application/pdf') {
    return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  }

  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }

  if (mimeType === 'image/webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }

  return false;
}

function createSingleFileUpload({ fieldName, allowedMimeTypes, maxSizeBytes, label }) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxSizeBytes,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!allowedMimeTypes.includes(file.mimetype)) {
        return cb(
          new ApiError(
            HTTP_STATUS.BAD_REQUEST,
            `Invalid ${label} file type. Allowed: ${allowedMimeTypes.join(', ')}`
          )
        );
      }
      return cb(null, true);
    },
  }).single(fieldName);

  return function handleUpload(req, res, next) {
    upload(req, res, (err) => {
      if (err) {
        if (err instanceof ApiError) {
          return next(err);
        }
        if (err.code === 'LIMIT_FILE_SIZE') {
          const maxMb = Math.round(maxSizeBytes / (1024 * 1024));
          return next(
            new ApiError(HTTP_STATUS.BAD_REQUEST, `${label} size cannot exceed ${maxMb}MB`)
          );
        }
        return next(new ApiError(HTTP_STATUS.BAD_REQUEST, err.message || 'File upload error'));
      }

      if (!req.file) {
        return next(new ApiError(HTTP_STATUS.BAD_REQUEST, `${label} file is required`));
      }

      if (!matchesMagicBytes(req.file.buffer, req.file.mimetype)) {
        return next(
          new ApiError(HTTP_STATUS.BAD_REQUEST, `${label} file content does not match its type`)
        );
      }

      return next();
    });
  };
}

export const uploadResumePdf = createSingleFileUpload({
  fieldName: 'resume',
  allowedMimeTypes: ['application/pdf'],
  maxSizeBytes: MAX_DOCUMENT_BYTES,
  label: 'Resume',
});

export const uploadVerificationDoc = createSingleFileUpload({
  fieldName: 'document',
  allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png'],
  maxSizeBytes: MAX_DOCUMENT_BYTES,
  label: 'Verification document',
});

export const uploadOrgLogo = createSingleFileUpload({
  fieldName: 'logo',
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  maxSizeBytes: MAX_IMAGE_BYTES,
  label: 'Organization logo',
});
