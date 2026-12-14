import { v2 as cloudinary } from 'cloudinary';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

/**
 * Checks whether Cloudinary credentials are present in environment configuration.
 */
export function isCloudinaryConfigured(env = process.env) {
  return Boolean(
    env?.CLOUDINARY_CLOUD_NAME && env?.CLOUDINARY_API_KEY && env?.CLOUDINARY_API_SECRET
  );
}

/**
 * Configures and returns the Cloudinary v2 uploader, or null if credentials are missing.
 */
export function getConfiguredCloudinary(env = process.env, sdk = cloudinary) {
  if (!isCloudinaryConfigured(env)) {
    return null;
  }

  sdk.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });

  return sdk;
}

/**
 * Uploads an in-memory file buffer to Cloudinary and returns { url, publicId, resourceType }.
 */
export async function uploadBufferToCloudinary(
  buffer,
  { folder = 'shadenza', resourceType = 'auto', publicId } = {},
  env = process.env,
  sdk = cloudinary
) {
  const client = getConfiguredCloudinary(env, sdk);
  if (!client) {
    throw new ApiError(
      HTTP_STATUS.SERVICE_UNAVAILABLE,
      'File upload service is not configured'
    );
  }

  return new Promise((resolve, reject) => {
    const options = {
      folder,
      resource_type: resourceType,
      ...(publicId ? { public_id: publicId, overwrite: true } : {}),
    };

    const uploadStream = client.uploader.upload_stream(options, (err, result) => {
      if (err || !result?.secure_url) {
        logger.error('Cloudinary upload failed', {
          folder,
          message: err?.message || 'Upload failed',
        });
        return reject(
          new ApiError(HTTP_STATUS.BAD_GATEWAY, 'Failed to upload file to storage service')
        );
      }

      return resolve({
        url: result.secure_url,
        publicId: result.public_id,
        resourceType: result.resource_type || resourceType,
      });
    });

    uploadStream.end(buffer);
  });
}

/**
 * Best-effort deletion of an old Cloudinary asset by publicId.
 */
export async function deleteFromCloudinary(
  publicId,
  resourceType = 'raw',
  env = process.env,
  sdk = cloudinary
) {
  if (!publicId) return;
  const client = getConfiguredCloudinary(env, sdk);
  if (!client) return;

  try {
    await client.uploader.destroy(publicId, { resource_type: resourceType });
  } catch (err) {
    logger.warn('Failed to delete previous Cloudinary asset', {
      message: err?.message || 'Cleanup failed',
    });
  }
}
