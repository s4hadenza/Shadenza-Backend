import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const TRUST_PROXY_PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);
const emailFormatSchema = z.string().email();

function resolveAdminAllowedEmails(rawValue) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return { valid: true, value: '', count: 0 };
  }

  const entries = String(rawValue)
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (entries.length === 0) {
    return { valid: true, value: '', count: 0 };
  }

  for (const entry of entries) {
    if (!emailFormatSchema.safeParse(entry).success) {
      return { valid: false, value: '', count: 0 };
    }
  }

  const unique = [...new Set(entries)];
  return { valid: true, value: unique.join(','), count: unique.length };
}

function resolveTrustProxy(rawValue, isProd) {
  if (rawValue === undefined || rawValue === '') {
    return { valid: true, value: isProd ? 1 : false };
  }

  const normalized = String(rawValue).trim().toLowerCase();
  if (normalized === 'false') {
    return { valid: true, value: false };
  }
  if (TRUST_PROXY_PRESETS.has(normalized)) {
    return { valid: true, value: normalized };
  }
  if (/^\d+$/.test(normalized)) {
    const hops = Number(normalized);
    if (hops >= 0 && hops <= 10) {
      return { valid: true, value: hops === 0 ? false : hops };
    }
  }

  return { valid: false, value: false };
}

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  API_PREFIX: z.string().default('/api/v1'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  ACCESS_TOKEN_SECRET: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().optional(),
  ACCESS_TOKEN_EXPIRES_IN: z.string().optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().optional(),
  REFRESH_TOKEN_SECRET: z.string().optional(),
  JWT_REFRESH_SECRET: z.string().optional(),
  REFRESH_TOKEN_EXPIRES_IN: z.string().optional(),
  JWT_REFRESH_EXPIRES_IN: z.string().optional(),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  EMAIL_WEBHOOK_URL: z.string().trim().optional().default(''),
  EMAIL_WEBHOOK_SECRET: z.string().optional().default(''),
  BREVO_API_KEY: z.string().trim().optional().default(''),
  CONTACT_RECEIVER_EMAIL: z.string().trim().optional().default('s4hadenza@gmail.com'),
  OTP_EXPIRY_MINUTES: z.coerce.number().int().positive().optional(),
  OTP_EXPIRES_MINUTES: z.coerce.number().int().positive().optional(),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().positive().default(60),
  RESET_TOKEN_EXPIRY_MINUTES: z.coerce.number().int().positive().optional(),
  PASSWORD_RESET_EXPIRES_MINUTES: z.coerce.number().int().positive().optional(),
  EMAIL_VERIFICATION_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(100),
  AUTH_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(10),
  TRUST_PROXY: z.string().trim().optional(),
  ADMIN_ALLOWED_EMAILS: z.string().optional().default(''),
  CLOUDINARY_CLOUD_NAME: z.string().trim().optional().default(''),
  CLOUDINARY_API_KEY: z.string().trim().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().trim().optional().default(''),
  CLOUDINARY_FOLDER: z.string().trim().optional().default('SHADENZA'),
});

const envSchema = rawEnvSchema
  .transform((raw) => {
    const accessSecret = raw.ACCESS_TOKEN_SECRET || raw.JWT_ACCESS_SECRET || '';
    const refreshSecret = raw.REFRESH_TOKEN_SECRET || raw.JWT_REFRESH_SECRET || '';
    const accessExpiresIn = raw.ACCESS_TOKEN_EXPIRES_IN || raw.JWT_ACCESS_EXPIRES_IN || '15m';
    const refreshExpiresIn = raw.REFRESH_TOKEN_EXPIRES_IN || raw.JWT_REFRESH_EXPIRES_IN || '7d';
    const smtpFrom = raw.SMTP_FROM || raw.EMAIL_FROM || 'SHADENZA <no-reply@shadenza.example.com>';
    const contactReceiverEmail = raw.CONTACT_RECEIVER_EMAIL?.trim() || 's4hadenza@gmail.com';
    const otpExpiryMinutes = raw.OTP_EXPIRY_MINUTES ?? raw.OTP_EXPIRES_MINUTES ?? 10;
    const resetTokenExpiryMinutes =
      raw.RESET_TOKEN_EXPIRY_MINUTES ?? raw.PASSWORD_RESET_EXPIRES_MINUTES ?? 15;
    const isProd = raw.NODE_ENV === 'production';
    const trustProxyResult = resolveTrustProxy(raw.TRUST_PROXY, isProd);
    const adminAllowedResult = resolveAdminAllowedEmails(raw.ADMIN_ALLOWED_EMAILS);

    return {
      ...raw,
      ACCESS_TOKEN_SECRET: accessSecret,
      JWT_ACCESS_SECRET: accessSecret,
      ACCESS_TOKEN_EXPIRES_IN: accessExpiresIn,
      JWT_ACCESS_EXPIRES_IN: accessExpiresIn,
      REFRESH_TOKEN_SECRET: refreshSecret,
      JWT_REFRESH_SECRET: refreshSecret,
      REFRESH_TOKEN_EXPIRES_IN: refreshExpiresIn,
      JWT_REFRESH_EXPIRES_IN: refreshExpiresIn,
      SMTP_FROM: smtpFrom,
      EMAIL_FROM: smtpFrom,
      CONTACT_RECEIVER_EMAIL: contactReceiverEmail,
      OTP_EXPIRY_MINUTES: otpExpiryMinutes,
      OTP_EXPIRES_MINUTES: otpExpiryMinutes,
      RESET_TOKEN_EXPIRY_MINUTES: resetTokenExpiryMinutes,
      PASSWORD_RESET_EXPIRES_MINUTES: resetTokenExpiryMinutes,
      COOKIE_SECURE: raw.COOKIE_SECURE || isProd,
      COOKIE_SAME_SITE: raw.COOKIE_SAME_SITE || (isProd ? 'none' : 'lax'),
      TRUST_PROXY: trustProxyResult.value,
      ADMIN_ALLOWED_EMAILS: adminAllowedResult.value,
      __trustProxyValid: trustProxyResult.valid,
      __adminAllowedValid: adminAllowedResult.valid,
      __adminAllowedCount: adminAllowedResult.count,
      __isProd: isProd,
    };
  })
  .superRefine((data, ctx) => {
    if (!data.__adminAllowedValid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ADMIN_ALLOWED_EMAILS'],
        message: 'ADMIN_ALLOWED_EMAILS must contain valid comma-separated email addresses',
      });
    }
    if (data.__isProd && data.__adminAllowedCount === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ADMIN_ALLOWED_EMAILS'],
        message: 'ADMIN_ALLOWED_EMAILS is required in production',
      });
    }
    if (!data.__trustProxyValid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['TRUST_PROXY'],
        message:
          'TRUST_PROXY must be "false", a hop count (0-10), or loopback/linklocal/uniquelocal',
      });
    }
    if (data.ACCESS_TOKEN_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ACCESS_TOKEN_SECRET'],
        message: 'ACCESS_TOKEN_SECRET (or JWT_ACCESS_SECRET) must be at least 32 characters',
      });
    }
    if (data.REFRESH_TOKEN_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REFRESH_TOKEN_SECRET'],
        message: 'REFRESH_TOKEN_SECRET (or JWT_REFRESH_SECRET) must be at least 32 characters',
      });
    }
  });

let cachedEnv = null;

/**
 * Parses and validates an environment object without mutating the module cache.
 */
export function parseEnv(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  const {
    __trustProxyValid: _ignored,
    __adminAllowedValid: _ignoredAdminValid,
    __adminAllowedCount: _ignoredAdminCount,
    __isProd: _ignoredIsProd,
    ...cleanData
  } = parsed.data;
  return Object.freeze(cleanData);
}

/**
 * Validates and returns cached environment configuration.
 * Called at server startup so missing secrets fail fast.
 */
export function getEnv() {
  if (cachedEnv) {
    return cachedEnv;
  }
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}
