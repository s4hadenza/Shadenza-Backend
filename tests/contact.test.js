import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';
import { HTTP_STATUS } from '../src/constants/httpStatus.js';
import { createContactController } from '../src/controllers/contact.controller.js';
import { errorHandler } from '../src/middlewares/error.middleware.js';
import { createContactRouter } from '../src/routes/v1/contact.routes.js';
import { createContactService } from '../src/services/contact.service.js';
import { createEmailService } from '../src/services/email.service.js';

const baseTestEnv = Object.freeze({
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://localhost:27017/shadenza_test',
  ACCESS_TOKEN_SECRET: 'test_access_secret_key_that_is_at_least_32_characters_long',
  REFRESH_TOKEN_SECRET: 'test_refresh_secret_key_that_is_at_least_32_characters_long',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 587,
  SMTP_SECURE: false,
  SMTP_USER: 'smtp-user',
  SMTP_PASS: 'smtp-pass',
  SMTP_FROM: 'SHADENZA <no-reply@shadenza.example.com>',
});

function buildContactTestApp({ transporterFactory, fetchImpl, envOverrides = {} } = {}) {
  const env = { ...baseTestEnv, ...envOverrides };
  const emailSvc = createEmailService({
    transporterFactory,
    fetchImpl,
    getEnvConfig: () => env,
  });
  const contactSvc = createContactService({
    emailServiceInstance: emailSvc,
    getEnvConfig: () => env,
  });
  const controller = createContactController(contactSvc);
  const router = createContactRouter(controller, {
    rateLimiter: (_req, _res, next) => next(),
  });

  const app = express();
  app.use(express.json());
  app.use('/api/v1/contact', router);
  app.use(errorHandler);
  return app;
}

test('env.parseEnv defaults CONTACT_RECEIVER_EMAIL to s4hadenza@gmail.com and supports override', () => {
  const defaultParsed = parseEnv({
    MONGODB_URI: baseTestEnv.MONGODB_URI,
    ACCESS_TOKEN_SECRET: baseTestEnv.ACCESS_TOKEN_SECRET,
    REFRESH_TOKEN_SECRET: baseTestEnv.REFRESH_TOKEN_SECRET,
  });
  assert.equal(defaultParsed.CONTACT_RECEIVER_EMAIL, 's4hadenza@gmail.com');

  const customParsed = parseEnv({
    MONGODB_URI: baseTestEnv.MONGODB_URI,
    ACCESS_TOKEN_SECRET: baseTestEnv.ACCESS_TOKEN_SECRET,
    REFRESH_TOKEN_SECRET: baseTestEnv.REFRESH_TOKEN_SECRET,
    CONTACT_RECEIVER_EMAIL: 'partners@shadenza.com',
  });
  assert.equal(customParsed.CONTACT_RECEIVER_EMAIL, 'partners@shadenza.com');
});

test('POST /api/v1/contact sends inquiry email to s4hadenza@gmail.com with escaped HTML and replyTo', async () => {
  const sentMails = [];
  const app = buildContactTestApp({
    transporterFactory: () => ({
      async sendMail(mail) {
        sentMails.push(mail);
        return { messageId: 'contact-msg-1' };
      },
    }),
  });

  const res = await request(app).post('/api/v1/contact').send({
    fullName: 'Aarav <Admin>',
    workEmail: 'aarav@partner.org',
    enquiryType: 'University / college collaboration',
    message: 'We want to partner for summer internships <script>alert(1)</script>.',
  });

  assert.equal(res.statusCode, HTTP_STATUS.OK);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.submitted, true);
  assert.equal(res.body.data.enquiryType, 'University / college collaboration');

  assert.equal(sentMails.length, 1);
  assert.equal(sentMails[0].to, 's4hadenza@gmail.com');
  assert.equal(sentMails[0].replyTo, 'aarav@partner.org');
  assert.match(sentMails[0].subject, /University \/ college collaboration/);
  assert.match(sentMails[0].text, /We want to partner for summer internships/);
  assert.doesNotMatch(sentMails[0].html, /<script>/);
  assert.match(sentMails[0].html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('POST /api/v1/contact supports alternative field names and Brevo replyTo forwarding', async () => {
  const fetchCalls = [];
  const app = buildContactTestApp({
    envOverrides: {
      BREVO_API_KEY: 'test-brevo-key',
      CONTACT_RECEIVER_EMAIL: 'collab@shadenza.com',
    },
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, body: JSON.parse(init.body) });
      return {
        ok: true,
        status: 201,
        async json() {
          return { messageId: 'brevo-contact-1' };
        },
      };
    },
  });

  const res = await request(app).post('/api/v1/contact').send({
    name: 'Neha Verma',
    email: 'neha@company.com',
    subject: 'Hiring partnership',
    organizationName: 'Acme Tech',
    message: 'Looking to hire 5 summer interns from SHADENZA.',
  });

  assert.equal(res.statusCode, HTTP_STATUS.OK);
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(fetchCalls[0].body.to[0].email, 'collab@shadenza.com');
  assert.deepEqual(fetchCalls[0].body.replyTo, { email: 'neha@company.com' });
  assert.match(fetchCalls[0].body.htmlContent, /Acme Tech/);
});

test('POST /api/v1/contact validates input fields and handles missing email config with 503', async () => {
  const app = buildContactTestApp({
    transporterFactory: () => null,
  });

  const missingEmailRes = await request(app).post('/api/v1/contact').send({
    fullName: 'Riya',
    message: 'Hello there, checking validation.',
  });
  assert.equal(missingEmailRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  const extraFieldRes = await request(app).post('/api/v1/contact').send({
    fullName: 'Riya',
    workEmail: 'riya@example.com',
    message: 'Hello there, checking strict schema.',
    role: 'admin',
  });
  assert.equal(extraFieldRes.statusCode, HTTP_STATUS.BAD_REQUEST);

  const unavailableRes = await request(app).post('/api/v1/contact').send({
    fullName: 'Riya',
    workEmail: 'riya@example.com',
    enquiryType: 'Community partnership',
    message: 'Hello there, checking 503 error handling.',
  });
  assert.equal(unavailableRes.statusCode, HTTP_STATUS.SERVICE_UNAVAILABLE);
});

test('createApp() mounts POST /api/v1/contact route cleanly', async () => {
  const app = createApp(parseEnv({ ...baseTestEnv, SMTP_SECURE: 'false' }));
  const res = await request(app).post('/api/v1/contact').send({});
  assert.equal(res.statusCode, HTTP_STATUS.BAD_REQUEST);
});
