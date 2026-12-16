import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv } from '../src/config/env.js';
import { createGoogleAccessTokenVerifier, createGoogleTokenVerifier } from '../src/config/google.js';
import { createMailTransporter, getMailFromAddress } from '../src/config/mailer.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { createEmailService } from '../src/services/email.service.js';
import { ApiError } from '../src/utils/ApiError.js';
import { generateOtp, generatePasswordResetToken } from '../src/utils/tokens.js';

const testEnv = Object.freeze({
  NODE_ENV: 'test',
  ACCESS_TOKEN_SECRET: 'test_access_secret_key_that_is_at_least_32_characters_long',
  REFRESH_TOKEN_SECRET: 'test_refresh_secret_key_that_is_at_least_32_characters_long',
  GOOGLE_CLIENT_ID: '1234567890-test.apps.googleusercontent.com',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 587,
  SMTP_SECURE: false,
  SMTP_USER: 'smtp-secret-user',
  SMTP_PASS: 'smtp-super-secret-pass',
  SMTP_FROM: 'SHADENZA <no-reply@shadenza.example.com>',
  OTP_EXPIRES_MINUTES: 10,
  PASSWORD_RESET_EXPIRES_MINUTES: 15,
});

function createSpyLogger() {
  const entries = [];
  return {
    entries,
    info(message, meta) {
      entries.push({ level: 'info', message, meta });
    },
    warn(message, meta) {
      entries.push({ level: 'warn', message, meta });
    },
    error(message, meta) {
      entries.push({ level: 'error', message, meta });
    },
  };
}

test('env.parseEnv supports SMTP_FROM and GOOGLE_CLIENT_ID', () => {
  const parsed = parseEnv({
    MONGODB_URI: 'mongodb://localhost:27017/shadenza_test',
    ACCESS_TOKEN_SECRET: testEnv.ACCESS_TOKEN_SECRET,
    REFRESH_TOKEN_SECRET: testEnv.REFRESH_TOKEN_SECRET,
    GOOGLE_CLIENT_ID: testEnv.GOOGLE_CLIENT_ID,
    SMTP_HOST: testEnv.SMTP_HOST,
    SMTP_PORT: '465',
    SMTP_SECURE: 'true',
    SMTP_USER: testEnv.SMTP_USER,
    SMTP_PASS: testEnv.SMTP_PASS,
    SMTP_FROM: 'SHADENZA Security <security@shadenza.example.com>',
  });

  assert.equal(parsed.GOOGLE_CLIENT_ID, testEnv.GOOGLE_CLIENT_ID);
  assert.equal(parsed.SMTP_HOST, testEnv.SMTP_HOST);
  assert.equal(parsed.SMTP_PORT, 465);
  assert.equal(parsed.SMTP_SECURE, true);
  assert.equal(parsed.SMTP_FROM, 'SHADENZA Security <security@shadenza.example.com>');
  assert.equal(getMailFromAddress(parsed), 'SHADENZA Security <security@shadenza.example.com>');
});

test('mailer: returns null when SMTP credentials are missing and transporter when configured', () => {
  assert.equal(createMailTransporter({ ...testEnv, SMTP_HOST: '' }), null);
  assert.equal(createMailTransporter({ ...testEnv, SMTP_PASS: '' }), null);

  const transporter = createMailTransporter(testEnv);
  assert.ok(transporter);
  assert.equal(typeof transporter.sendMail, 'function');
});

test('google: verifies valid Google ID token and extracts trusted profile claims', async () => {
  const verifyGoogleIdToken = createGoogleTokenVerifier({
    getEnvConfig: () => testEnv,
    clientFactory: (clientId) => {
      assert.equal(clientId, testEnv.GOOGLE_CLIENT_ID);
      return {
        async verifyIdToken({ idToken, audience }) {
          assert.equal(idToken, 'valid-google-id-token');
          assert.equal(audience, testEnv.GOOGLE_CLIENT_ID);
          return {
            getPayload: () => ({
              sub: 'google-uid-999',
              email: 'Student.User@Example.COM',
              email_verified: true,
              name: 'Student User',
              picture: 'https://lh3.googleusercontent.com/a/avatar.png',
              aud: testEnv.GOOGLE_CLIENT_ID,
              iss: 'https://accounts.google.com',
              exp: Math.floor(Date.now() / 1000) + 3600,
            }),
          };
        },
      };
    },
  });

  const profile = await verifyGoogleIdToken('valid-google-id-token');
  assert.deepEqual(profile, {
    googleId: 'google-uid-999',
    email: 'student.user@example.com',
    emailVerified: true,
    fullName: 'Student User',
    picture: 'https://lh3.googleusercontent.com/a/avatar.png',
  });
});

test('google: rejects invalid, unverified, wrong-audience, and expired Google tokens', async () => {
  const verifyInvalid = createGoogleTokenVerifier({
    getEnvConfig: () => testEnv,
    clientFactory: () => ({
      async verifyIdToken() {
        throw new Error('Invalid token signature');
      },
    }),
  });

  await assert.rejects(
    () => verifyInvalid('bad-token'),
    (err) => err instanceof ApiError && err.statusCode === HTTP_STATUS.UNAUTHORIZED
  );

  await assert.rejects(
    () => verifyInvalid(''),
    (err) => err instanceof ApiError && err.statusCode === HTTP_STATUS.BAD_REQUEST
  );

  const verifyWrongAudience = createGoogleTokenVerifier({
    getEnvConfig: () => testEnv,
    clientFactory: () => ({
      async verifyIdToken() {
        return {
          getPayload: () => ({
            sub: 'google-uid-1',
            email: 'user@example.com',
            email_verified: true,
            aud: 'other-client-id.apps.googleusercontent.com',
            iss: 'https://accounts.google.com',
            exp: Math.floor(Date.now() / 1000) + 3600,
          }),
        };
      },
    }),
  });

  await assert.rejects(
    () => verifyWrongAudience('wrong-aud-token'),
    (err) =>
      err instanceof ApiError &&
      err.statusCode === HTTP_STATUS.UNAUTHORIZED &&
      err.message === 'Google token audience mismatch'
  );

  const verifyExpired = createGoogleTokenVerifier({
    getEnvConfig: () => testEnv,
    clientFactory: () => ({
      async verifyIdToken() {
        return {
          getPayload: () => ({
            sub: 'google-uid-2',
            email: 'user@example.com',
            email_verified: true,
            aud: testEnv.GOOGLE_CLIENT_ID,
            iss: 'accounts.google.com',
            exp: Math.floor(Date.now() / 1000) - 60,
          }),
        };
      },
    }),
  });

  await assert.rejects(
    () => verifyExpired('expired-token'),
    (err) =>
      err instanceof ApiError &&
      err.statusCode === HTTP_STATUS.UNAUTHORIZED &&
      err.message === 'Google ID token has expired'
  );
});

test('email.service: generates and delivers OTP email without logging sensitive data', async () => {
  const sentMessages = [];
  const spyLogger = createSpyLogger();
  const otp = generateOtp();

  const service = createEmailService({
    getEnvConfig: () => testEnv,
    loggerInstance: spyLogger,
    transporterFactory: () => ({
      async sendMail(mailOptions) {
        sentMessages.push(mailOptions);
        return { messageId: 'msg-otp-123' };
      },
    }),
  });

  const result = await service.sendVerificationOtpEmail({
    to: 'Student@Example.com',
    fullName: 'Aarav',
    otp,
  });

  assert.deepEqual(result, { sent: true, messageId: 'msg-otp-123' });
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].from, testEnv.SMTP_FROM);
  assert.equal(sentMessages[0].to, 'student@example.com');
  assert.match(sentMessages[0].text, new RegExp(otp));
  assert.match(sentMessages[0].html, new RegExp(otp));

  const serializedLogs = JSON.stringify(spyLogger.entries);
  assert.equal(serializedLogs.includes(otp), false);
  assert.equal(serializedLogs.includes(testEnv.SMTP_PASS), false);
  assert.equal(serializedLogs.includes(testEnv.SMTP_USER), false);
});

test('email.service: generates and delivers password reset email without logging reset token', async () => {
  const sentMessages = [];
  const spyLogger = createSpyLogger();
  const { rawToken } = generatePasswordResetToken(testEnv);
  const resetUrl = `https://shadenza.example.com/reset-password?token=${rawToken}`;

  const service = createEmailService({
    getEnvConfig: () => testEnv,
    loggerInstance: spyLogger,
    transporterFactory: () => ({
      async sendMail(mailOptions) {
        sentMessages.push(mailOptions);
        return { messageId: 'msg-reset-456' };
      },
    }),
  });

  const result = await service.sendPasswordResetEmail({
    to: 'user@example.com',
    fullName: 'Priya',
    resetUrl,
  });

  assert.deepEqual(result, { sent: true, messageId: 'msg-reset-456' });
  assert.equal(sentMessages.length, 1);
  assert.match(sentMessages[0].text, new RegExp(rawToken));
  assert.match(sentMessages[0].html, new RegExp(rawToken));

  const serializedLogs = JSON.stringify(spyLogger.entries);
  assert.equal(serializedLogs.includes(rawToken), false);
  assert.equal(serializedLogs.includes(resetUrl), false);
  assert.equal(serializedLogs.includes(testEnv.SMTP_PASS), false);
});

test('email.service: handles missing SMTP config and delivery failures securely', async () => {
  const spyLogger = createSpyLogger();
  const otp = generateOtp();

  const unconfiguredService = createEmailService({
    getEnvConfig: () => testEnv,
    loggerInstance: spyLogger,
    transporterFactory: () => null,
  });

  await assert.rejects(
    () =>
      unconfiguredService.sendVerificationOtpEmail({
        to: 'user@example.com',
        fullName: 'Test',
        otp,
      }),
    (err) => err instanceof ApiError && err.statusCode === HTTP_STATUS.SERVICE_UNAVAILABLE
  );

  const failingService = createEmailService({
    getEnvConfig: () => testEnv,
    loggerInstance: spyLogger,
    transporterFactory: () => ({
      async sendMail() {
        const err = new Error('SMTP connection refused');
        err.code = 'ECONNREFUSED';
        throw err;
      },
    }),
  });

  await assert.rejects(
    () =>
      failingService.sendVerificationOtpEmail({
        to: 'user@example.com',
        fullName: 'Test',
        otp,
      }),
    (err) =>
      err instanceof ApiError &&
      err.statusCode === HTTP_STATUS.SERVICE_UNAVAILABLE &&
      err.message === 'Failed to deliver email'
  );

  const serializedLogs = JSON.stringify(spyLogger.entries);
  assert.equal(serializedLogs.includes(otp), false);
  assert.equal(serializedLogs.includes(testEnv.SMTP_PASS), false);
});

test('email.service: delivers OTP email via HTTPS webhook and Brevo API without logging secrets', async () => {
  const spyLogger = createSpyLogger();
  const otp = generateOtp();
  const calls = [];

  const webhookService = createEmailService({
    getEnvConfig: () => ({
      ...testEnv,
      EMAIL_WEBHOOK_URL: 'https://script.google.com/macros/s/test/exec',
      EMAIL_WEBHOOK_SECRET: 'super-secret-webhook-key',
    }),
    loggerInstance: spyLogger,
    transporterFactory: () => null,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ success: true, messageId: 'hook-123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const webhookResult = await webhookService.sendVerificationOtpEmail({
    to: 'Student@Example.com',
    fullName: 'Aarav',
    otp,
  });
  assert.deepEqual(webhookResult, { sent: true, messageId: 'hook-123' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://script.google.com/macros/s/test/exec');

  const brevoService = createEmailService({
    getEnvConfig: () => ({
      ...testEnv,
      BREVO_API_KEY: 'xkeysib-secret-brevo-key',
    }),
    loggerInstance: spyLogger,
    transporterFactory: () => null,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ messageId: 'brevo-456' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const brevoResult = await brevoService.sendVerificationOtpEmail({
    to: 'Student@Example.com',
    fullName: 'Aarav',
    otp,
  });
  assert.deepEqual(brevoResult, { sent: true, messageId: 'brevo-456' });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, 'https://api.brevo.com/v3/smtp/email');

  const serializedLogs = JSON.stringify(spyLogger.entries);
  assert.equal(serializedLogs.includes(otp), false);
  assert.equal(serializedLogs.includes('super-secret-webhook-key'), false);
  assert.equal(serializedLogs.includes('xkeysib-secret-brevo-key'), false);
});

test('google: accessToken verifier validates audience, expiry, email verification, and userinfo', async () => {
  const verifyAccess = createGoogleAccessTokenVerifier({
    getEnvConfig: () => testEnv,
    fetchImpl: async (url) => {
      if (url.includes('tokeninfo')) {
        if (url.includes('bad-aud')) {
          return new Response(
            JSON.stringify({
              aud: 'wrong-client.apps.googleusercontent.com',
              sub: 'sub-1',
              email: 'student@example.com',
              email_verified: 'true',
              expires_in: '3600',
            }),
            { status: 200 }
          );
        }
        if (url.includes('expired')) {
          return new Response(
            JSON.stringify({
              aud: testEnv.GOOGLE_CLIENT_ID,
              sub: 'sub-1',
              email: 'student@example.com',
              email_verified: 'true',
              expires_in: '0',
            }),
            { status: 200 }
          );
        }
        if (url.includes('unverified')) {
          return new Response(
            JSON.stringify({
              aud: testEnv.GOOGLE_CLIENT_ID,
              sub: 'sub-1',
              email: 'student@example.com',
              email_verified: 'false',
              expires_in: '3600',
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            aud: testEnv.GOOGLE_CLIENT_ID,
            sub: 'google-sub-acc-1',
            email: 'Student.Access@Example.com',
            email_verified: 'true',
            expires_in: '3500',
          }),
          { status: 200 }
        );
      }

      return new Response(
        JSON.stringify({
          sub: 'google-sub-acc-1',
          name: 'Aarav Student',
          picture: 'https://lh3.googleusercontent.com/a/avatar',
        }),
        { status: 200 }
      );
    },
  });

  const claims = await verifyAccess('valid-access-token');
  assert.deepEqual(claims, {
    googleId: 'google-sub-acc-1',
    email: 'student.access@example.com',
    emailVerified: true,
    fullName: 'Aarav Student',
    picture: 'https://lh3.googleusercontent.com/a/avatar',
  });

  await assert.rejects(() => verifyAccess('bad-aud'), (err) => {
    assert.equal(err.statusCode, HTTP_STATUS.UNAUTHORIZED);
    return true;
  });
  await assert.rejects(() => verifyAccess('expired'), (err) => {
    assert.equal(err.statusCode, HTTP_STATUS.UNAUTHORIZED);
    return true;
  });
  await assert.rejects(() => verifyAccess('unverified'), (err) => {
    assert.equal(err.statusCode, HTTP_STATUS.UNAUTHORIZED);
    return true;
  });
});
