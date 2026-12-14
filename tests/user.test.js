import test from 'node:test';
import assert from 'node:assert/strict';
import { User, AUTH_PROVIDERS, ACCOUNT_STATUSES } from '../src/models/User.js';
import { ROLES } from '../src/constants/roles.js';

test('User model and constants export correctly', () => {
  assert.equal(User.modelName, 'User');
  assert.deepEqual(AUTH_PROVIDERS, { LOCAL: 'local', GOOGLE: 'google' });
  assert.deepEqual(ACCOUNT_STATUSES, { ACTIVE: 'active', BLOCKED: 'blocked' });
});

test('User schema enforces required fields and sets expected defaults', () => {
  const emptyUser = new User({});
  const err = emptyUser.validateSync();

  assert.ok(err);
  assert.ok(err.errors.fullName, 'fullName should be required');
  assert.ok(err.errors.email, 'email should be required');

  const validLocal = new User({
    fullName: '  Jane Doe  ',
    email: 'jane@example.com',
  });
  assert.equal(validLocal.validateSync(), undefined);
  assert.equal(validLocal.fullName, 'Jane Doe');
  assert.equal(validLocal.authProvider, AUTH_PROVIDERS.LOCAL);
  assert.equal(validLocal.role, ROLES.STUDENT);
  assert.equal(validLocal.isEmailVerified, false);
  assert.equal(validLocal.accountStatus, ACCOUNT_STATUSES.ACTIVE);
  assert.equal(validLocal.passwordHash, null);
  assert.equal(validLocal.emailVerificationOtpAttempts, 0);
  assert.equal(validLocal.lastLoginAt, null);
  assert.ok(User.schema.options.timestamps, 'timestamps should be enabled');
});

test('User role enum uses ROLES constants and rejects invalid roles', () => {
  const rolePath = User.schema.path('role');
  assert.deepEqual(rolePath.enumValues, Object.values(ROLES));

  const invalidRoleUser = new User({
    fullName: 'Test User',
    email: 'test@example.com',
    role: 'superadmin',
  });
  const err = invalidRoleUser.validateSync();
  assert.ok(err?.errors?.role, 'invalid role should fail validation');
});

test('User email is unique, trimmed, and lowercased', () => {
  const emailPath = User.schema.path('email');
  assert.equal(emailPath.options.unique, true);
  assert.equal(emailPath.options.lowercase, true);
  assert.equal(emailPath.options.trim, true);

  const user = new User({
    fullName: 'Case Test',
    email: '  Alice.Smith@Example.COM  ',
  });
  assert.equal(user.email, 'alice.smith@example.com');
});

test('Password and sensitive token fields use select:false and are omitted from toJSON', () => {
  const sensitiveFields = [
    'passwordHash',
    'emailVerificationOtpHash',
    'emailVerificationOtpExpiresAt',
    'emailVerificationOtpAttempts',
    'resetPasswordTokenHash',
    'resetPasswordExpiresAt',
    'refreshTokenHash',
  ];

  for (const field of sensitiveFields) {
    const schemaPath = User.schema.path(field);
    assert.ok(schemaPath, `${field} should exist on schema`);
    assert.equal(schemaPath.options.select, false, `${field} should have select: false`);
  }

  const user = new User({
    fullName: 'Secret User',
    email: 'secret@example.com',
    passwordHash: 'hashed-pw',
    emailVerificationOtpHash: 'otp-hash',
    emailVerificationOtpExpiresAt: new Date(),
    emailVerificationOtpAttempts: 2,
    resetPasswordTokenHash: 'reset-hash',
    resetPasswordExpiresAt: new Date(),
    refreshTokenHash: 'refresh-hash',
  });

  const json = user.toJSON();
  for (const field of sensitiveFields) {
    assert.equal(Object.hasOwn(json, field), false, `${field} should be stripped in toJSON`);
  }
  assert.equal(json.email, 'secret@example.com');
});

test('User schema supports Google accounts without passwordHash', () => {
  const googleIdPath = User.schema.path('googleId');
  assert.equal(googleIdPath.options.unique, true);
  assert.equal(googleIdPath.options.sparse, true);

  const googleUser = new User({
    fullName: 'Google User',
    email: 'guser@example.com',
    googleId: 'google-oauth-12345',
    authProvider: AUTH_PROVIDERS.GOOGLE,
    isEmailVerified: true,
  });

  assert.equal(googleUser.validateSync(), undefined);
  assert.equal(googleUser.passwordHash, null);
  assert.equal(googleUser.authProvider, AUTH_PROVIDERS.GOOGLE);
  assert.equal(googleUser.googleId, 'google-oauth-12345');
});

test('User schema has no duplicate indexes', () => {
  const indexes = User.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);

  assert.equal(serializedKeys.length, uniqueKeys.size, 'should not have duplicate index definitions');
  assert.ok(uniqueKeys.has(JSON.stringify({ email: 1 })));
  assert.ok(uniqueKeys.has(JSON.stringify({ googleId: 1 })));
  assert.ok(uniqueKeys.has(JSON.stringify({ role: 1, accountStatus: 1 })));
});
