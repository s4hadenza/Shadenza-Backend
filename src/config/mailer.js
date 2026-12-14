import nodemailer from 'nodemailer';
import { getEnv } from './env.js';

/**
 * Returns the configured sender address for outgoing emails.
 */
export function getMailFromAddress(env = getEnv()) {
  return env?.SMTP_FROM || env?.EMAIL_FROM || 'SHADENZA <no-reply@shadenza.example.com>';
}

/**
 * Creates a Nodemailer transporter from validated environment settings.
 * Returns null if required SMTP credentials are not configured.
 */
export function createMailTransporter(env = getEnv()) {
  if (!env?.SMTP_HOST || !env?.SMTP_USER || !env?.SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT) || 587,
    secure: Boolean(env.SMTP_SECURE),
    auth: {
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}
