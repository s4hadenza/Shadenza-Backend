import { getEnv } from '../config/env.js';
import { createMailTransporter, getMailFromAddress } from '../config/mailer.js';
import { HTTP_STATUS } from '../constants/httpStatus.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildLayout({ title, greeting, bodyHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937; max-width: 600px; margin: 0 auto; padding: 24px;">
  <div style="border: 1px solid #e5e7eb; border-radius: 8px; padding: 24px;">
    <h2 style="margin-top: 0; color: #111827;">SHADENZA</h2>
    <p>${escapeHtml(greeting)}</p>
    ${bodyHtml}
    <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
    <p style="font-size: 12px; color: #6b7280; margin-bottom: 0;">${escapeHtml(footerNote)}</p>
  </div>
</body>
</html>`;
}

/**
 * Builds the subject, text, and HTML template for an email verification OTP.
 */
export function buildVerificationOtpTemplate({ fullName, otp, expiresInMinutes = 10 }) {
  const safeName = fullName ? String(fullName).trim() : 'there';
  const subject = 'Verify your SHADENZA email address';
  const text = [
    `Hi ${safeName},`,
    '',
    `Your SHADENZA email verification code is: ${otp}`,
    `This code expires in ${expiresInMinutes} minutes.`,
    '',
    'If you did not request this verification code, please ignore this email.',
  ].join('\n');

  const html = buildLayout({
    title: subject,
    greeting: `Hi ${safeName},`,
    bodyHtml: `
      <p>Use the verification code below to verify your SHADENZA email address:</p>
      <p style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827; margin: 20px 0;">${escapeHtml(otp)}</p>
      <p>This code expires in <strong>${escapeHtml(expiresInMinutes)} minutes</strong>.</p>
    `,
    footerNote: 'If you did not request this verification code, you can safely ignore this email.',
  });

  return { subject, text, html };
}

/**
 * Builds the subject, text, and HTML template for a password reset OTP email.
 */
export function buildPasswordResetOtpTemplate({ fullName, otp, expiresInMinutes = 10 }) {
  const safeName = fullName ? String(fullName).trim() : 'there';
  const subject = 'Your SHADENZA password reset code';
  const text = [
    `Hi ${safeName},`,
    '',
    `Your SHADENZA password reset OTP is: ${otp}`,
    `This code expires in ${expiresInMinutes} minutes.`,
    '',
    'If you did not request a password reset, please ignore this email.',
  ].join('\n');

  const html = buildLayout({
    title: subject,
    greeting: `Hi ${safeName},`,
    bodyHtml: `
      <p>Use the verification code below to reset your SHADENZA account password:</p>
      <p style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #111827; margin: 20px 0;">${escapeHtml(otp)}</p>
      <p>This code expires in <strong>${escapeHtml(expiresInMinutes)} minutes</strong>.</p>
    `,
    footerNote: 'If you did not request a password reset, you can safely ignore this email.',
  });

  return { subject, text, html };
}

/**
 * Builds the subject, text, and HTML template for a password reset email.
 */
export function buildPasswordResetTemplate({
  fullName,
  resetUrl,
  resetToken,
  expiresInMinutes = 15,
}) {
  const safeName = fullName ? String(fullName).trim() : 'there';
  const subject = 'Reset your SHADENZA password';
  const actionLine = resetUrl
    ? `Reset your password using this link: ${resetUrl}`
    : `Use this password reset token: ${resetToken}`;

  const text = [
    `Hi ${safeName},`,
    '',
    'We received a request to reset your SHADENZA account password.',
    actionLine,
    `This reset request expires in ${expiresInMinutes} minutes.`,
    '',
    'If you did not request a password reset, please ignore this email.',
  ].join('\n');

  const actionHtml = resetUrl
    ? `<p style="margin: 24px 0;"><a href="${escapeHtml(resetUrl)}" style="background-color: #111827; color: #ffffff; padding: 12px 20px; text-decoration: none; border-radius: 6px; display: inline-block;">Reset Password</a></p>`
    : `<p style="font-size: 16px; font-weight: bold; word-break: break-all; color: #111827; margin: 20px 0;">${escapeHtml(resetToken)}</p>`;

  const html = buildLayout({
    title: subject,
    greeting: `Hi ${safeName},`,
    bodyHtml: `
      <p>We received a request to reset your SHADENZA account password.</p>
      ${actionHtml}
      <p>This reset request expires in <strong>${escapeHtml(expiresInMinutes)} minutes</strong>.</p>
    `,
    footerNote: 'If you did not request a password reset, you can safely ignore this email.',
  });

  return { subject, text, html };
}

/**
 * Builds the subject, text, and HTML template for a website contact / collaboration inquiry.
 */
export function buildContactInquiryTemplate({
  fullName,
  senderEmail,
  enquiryType = 'General Inquiry',
  message,
  organizationName = '',
  phone = '',
}) {
  const safeName = String(fullName || 'Visitor').trim();
  const safeEmail = String(senderEmail || '').trim();
  const safeType = String(enquiryType || 'General Inquiry').trim();
  const safeOrg = String(organizationName || '').trim();
  const safePhone = String(phone || '').trim();
  const safeMessage = String(message || '').trim();

  const subject = `[SHADENZA Inquiry] ${safeType} — ${safeName}`;

  const textLines = [
    'New Contact / Collaboration Inquiry received on SHADENZA:',
    '',
    `Name: ${safeName}`,
    `Email: ${safeEmail}`,
    `Enquiry Type: ${safeType}`,
  ];
  if (safeOrg) textLines.push(`Organization: ${safeOrg}`);
  if (safePhone) textLines.push(`Phone: ${safePhone}`);
  textLines.push('', 'Message:', safeMessage);
  const text = textLines.join('\n');

  const optionalRows = [
    safeOrg
      ? `<tr><td style="padding: 6px 8px; font-weight: bold; color: #374151;">Organization</td><td style="padding: 6px 8px;">${escapeHtml(safeOrg)}</td></tr>`
      : '',
    safePhone
      ? `<tr><td style="padding: 6px 8px; font-weight: bold; color: #374151;">Phone</td><td style="padding: 6px 8px;">${escapeHtml(safePhone)}</td></tr>`
      : '',
  ]
    .filter(Boolean)
    .join('');

  const html = buildLayout({
    title: subject,
    greeting: 'New Contact / Collaboration Inquiry',
    bodyHtml: `
      <table style="width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px;">
        <tr><td style="padding: 6px 8px; font-weight: bold; color: #374151;">Name</td><td style="padding: 6px 8px;">${escapeHtml(safeName)}</td></tr>
        <tr><td style="padding: 6px 8px; font-weight: bold; color: #374151;">Email</td><td style="padding: 6px 8px;">${escapeHtml(safeEmail)}</td></tr>
        <tr><td style="padding: 6px 8px; font-weight: bold; color: #374151;">Enquiry Type</td><td style="padding: 6px 8px;">${escapeHtml(safeType)}</td></tr>
        ${optionalRows}
      </table>
      <p style="font-weight: bold; margin-bottom: 6px; color: #111827;">Message:</p>
      <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 12px; white-space: pre-wrap;">${escapeHtml(safeMessage)}</div>
    `,
    footerNote: 'Reply directly to this email to respond to the sender.',
  });

  return { subject, text, html };
}

function parseSenderAddress(rawFrom, fallbackEmail = '') {
  const value = String(rawFrom || '').trim();
  const match = /^(.*?)<([^>]+)>$/.exec(value);
  if (match) {
    return {
      name: match[1].trim().replace(/^"|"$/g, '') || 'SHADENZA',
      email: match[2].trim(),
    };
  }
  if (value.includes('@')) {
    return { name: 'SHADENZA', email: value };
  }
  return { name: 'SHADENZA', email: fallbackEmail || 'no-reply@shadenza.example.com' };
}

/**
 * Factory for transactional email service (HTTPS webhook, Brevo API, or SMTP fallback).
 */
export function createEmailService({
  transporterFactory = createMailTransporter,
  getEnvConfig = getEnv,
  loggerInstance = logger,
  fetchImpl = globalThis.fetch,
} = {}) {
  async function sendViaWebhook({ url, secret, to, subject, text, html, replyTo, env }) {
    if (typeof fetchImpl !== 'function') {
      throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Email delivery service is unavailable');
    }

    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(secret ? { secret } : {}),
          to,
          ...(replyTo ? { replyTo } : {}),
          subject,
          text,
          html,
          from: getMailFromAddress(env),
        }),
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });

      const bodyText = await res.text().catch(() => '');
      let parsed = null;
      try {
        parsed = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok || (parsed && parsed.success === false)) {
        loggerInstance.error('Email webhook delivery failed', {
          subject,
          status: res.status,
        });
        throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Failed to deliver email');
      }

      loggerInstance.info('Transactional email sent via webhook', {
        subject,
        messageId: parsed?.messageId || null,
      });

      return {
        sent: true,
        messageId: parsed?.messageId || null,
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      loggerInstance.error('Email webhook request error', {
        subject,
        code: err?.code || err?.name || null,
      });
      throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Failed to deliver email');
    }
  }

  async function sendViaBrevo({ apiKey, to, subject, text, html, replyTo, env }) {
    if (typeof fetchImpl !== 'function') {
      throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Email delivery service is unavailable');
    }

    const sender = parseSenderAddress(getMailFromAddress(env), env?.SMTP_USER);
    try {
      const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify({
          sender,
          to: [{ email: to }],
          ...(replyTo ? { replyTo: { email: replyTo } } : {}),
          subject,
          textContent: text,
          htmlContent: html,
        }),
        signal: AbortSignal.timeout(15000),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        loggerInstance.error('Brevo email delivery failed', {
          subject,
          status: res.status,
        });
        throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Failed to deliver email');
      }

      loggerInstance.info('Transactional email sent via Brevo', {
        subject,
        messageId: data?.messageId || null,
      });

      return {
        sent: true,
        messageId: data?.messageId || null,
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      loggerInstance.error('Brevo email request error', {
        subject,
        code: err?.code || err?.name || null,
      });
      throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Failed to deliver email');
    }
  }

  async function sendEmail({ to, subject, text, html, replyTo }, envOverride) {
    if (!to || typeof to !== 'string' || !to.trim()) {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Recipient email address is required');
    }
    if (!subject || typeof subject !== 'string') {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Email subject is required');
    }

    const env = envOverride || getEnvConfig();
    const from = getMailFromAddress(env);
    const recipient = to.trim().toLowerCase();
    const safeReplyTo =
      typeof replyTo === 'string' && replyTo.trim() ? replyTo.trim().toLowerCase() : undefined;

    if (env?.EMAIL_WEBHOOK_URL) {
      return sendViaWebhook({
        url: env.EMAIL_WEBHOOK_URL,
        secret: env.EMAIL_WEBHOOK_SECRET,
        to: recipient,
        replyTo: safeReplyTo,
        subject,
        text,
        html,
        env,
      });
    }

    if (env?.BREVO_API_KEY) {
      return sendViaBrevo({
        apiKey: env.BREVO_API_KEY,
        to: recipient,
        replyTo: safeReplyTo,
        subject,
        text,
        html,
        env,
      });
    }

    const transporter = transporterFactory(env);
    if (!transporter) {
      loggerInstance.warn('SMTP transporter is not configured', { subject });
      throw new ApiError(
        HTTP_STATUS.SERVICE_UNAVAILABLE,
        'Email delivery service is not configured'
      );
    }

    try {
      const info = await transporter.sendMail({
        from,
        to: recipient,
        ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
        subject,
        text,
        html,
      });

      loggerInstance.info('Transactional email sent', {
        subject,
        messageId: info?.messageId || null,
      });

      return {
        sent: true,
        messageId: info?.messageId || null,
      };
    } catch (err) {
      loggerInstance.error('SMTP email delivery failed', {
        subject,
        code: err?.code || null,
      });
      throw new ApiError(HTTP_STATUS.SERVICE_UNAVAILABLE, 'Failed to deliver email');
    }
  }

  async function sendVerificationOtpEmail({ to, fullName, otp, expiresInMinutes }, envOverride) {
    if (!otp || typeof otp !== 'string') {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Verification OTP is required');
    }

    const env = envOverride || getEnvConfig();
    const ttlMinutes = expiresInMinutes ?? env?.OTP_EXPIRES_MINUTES ?? 10;
    const template = buildVerificationOtpTemplate({
      fullName,
      otp,
      expiresInMinutes: ttlMinutes,
    });

    return sendEmail({ to, ...template }, env);
  }

  async function sendPasswordResetEmail(
    { to, fullName, resetUrl, resetToken, expiresInMinutes },
    envOverride
  ) {
    if (!resetUrl && !resetToken) {
      throw new ApiError(
        HTTP_STATUS.BAD_REQUEST,
        'Password reset URL or token is required'
      );
    }

    const env = envOverride || getEnvConfig();
    const ttlMinutes = expiresInMinutes ?? env?.PASSWORD_RESET_EXPIRES_MINUTES ?? 15;
    const template = buildPasswordResetTemplate({
      fullName,
      resetUrl,
      resetToken,
      expiresInMinutes: ttlMinutes,
    });

    return sendEmail({ to, ...template }, env);
  }

  async function sendPasswordResetOtpEmail({ to, fullName, otp, expiresInMinutes }, envOverride) {
    if (!otp || typeof otp !== 'string') {
      throw new ApiError(HTTP_STATUS.BAD_REQUEST, 'Password reset OTP is required');
    }

    const env = envOverride || getEnvConfig();
    const ttlMinutes = expiresInMinutes ?? env?.OTP_EXPIRY_MINUTES ?? env?.OTP_EXPIRES_MINUTES ?? 10;
    const template = buildPasswordResetOtpTemplate({
      fullName,
      otp,
      expiresInMinutes: ttlMinutes,
    });

    return sendEmail({ to, ...template }, env);
  }

  async function sendContactInquiryEmail(
    { fullName, senderEmail, enquiryType, message, organizationName, phone, to },
    envOverride
  ) {
    const env = envOverride || getEnvConfig();
    const receiver =
      (typeof to === 'string' && to.trim()) ||
      env?.CONTACT_RECEIVER_EMAIL?.trim() ||
      's4hadenza@gmail.com';

    const template = buildContactInquiryTemplate({
      fullName,
      senderEmail,
      enquiryType,
      message,
      organizationName,
      phone,
    });

    return sendEmail(
      {
        to: receiver,
        replyTo: senderEmail,
        ...template,
      },
      env
    );
  }

  return {
    sendEmail,
    sendVerificationOtpEmail,
    sendPasswordResetOtpEmail,
    sendPasswordResetEmail,
    sendContactInquiryEmail,
  };
}

export const emailService = createEmailService();
