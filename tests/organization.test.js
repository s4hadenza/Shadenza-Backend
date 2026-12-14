import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Organization, ORGANIZATION_STATUSES } from '../src/models/Organization.js';
import { ORGANIZATION_STATUS } from '../src/constants/organizationStatus.js';

test('Organization model and status constants export correctly', () => {
  assert.equal(Organization.modelName, 'Organization');
  assert.equal(ORGANIZATION_STATUSES.PENDING, ORGANIZATION_STATUS.PENDING);
  assert.equal(ORGANIZATION_STATUSES.APPROVED, ORGANIZATION_STATUS.APPROVED);
  assert.equal(ORGANIZATION_STATUSES.REJECTED, ORGANIZATION_STATUS.REJECTED);
  assert.equal(ORGANIZATION_STATUSES.BLOCKED, 'blocked');
});

test('Organization schema enforces required fields and sets expected defaults', () => {
  const emptyOrg = new Organization({});
  const err = emptyOrg.validateSync();

  assert.ok(err);
  assert.ok(err.errors.user, 'user should be required');
  assert.ok(err.errors.organizationName, 'organizationName should be required');
  assert.ok(err.errors.slug, 'slug should be required');

  const validOrg = new Organization({
    user: new mongoose.Types.ObjectId(),
    organizationName: '  Acme Tech  ',
    slug: '  ACME-Tech  ',
  });

  assert.equal(validOrg.validateSync(), undefined);
  assert.equal(validOrg.organizationName, 'Acme Tech');
  assert.equal(validOrg.slug, 'acme-tech');
  assert.equal(validOrg.description, '');
  assert.equal(validOrg.website, null);
  assert.equal(validOrg.industry, '');
  assert.equal(validOrg.companySize, '');
  assert.equal(validOrg.location, '');
  assert.equal(validOrg.logoUrl, null);
  assert.equal(validOrg.contactEmail, null);
  assert.equal(validOrg.contactPhone, null);
  assert.equal(validOrg.status, ORGANIZATION_STATUSES.PENDING);
  assert.equal(validOrg.rejectionReason, null);
  assert.equal(validOrg.approvedAt, null);
  assert.ok(Organization.schema.options.timestamps, 'timestamps should be enabled');
});

test('Organization user reference is a unique ObjectId referencing User', () => {
  const userPath = Organization.schema.path('user');
  assert.equal(userPath.instance, 'ObjectId');
  assert.equal(userPath.options.ref, 'User');
  assert.equal(userPath.options.unique, true);
});

test('Organization status enum supports pending, approved, rejected, blocked and rejects invalid values', () => {
  const statusPath = Organization.schema.path('status');
  assert.deepEqual(statusPath.enumValues, ['pending', 'approved', 'rejected', 'blocked']);

  for (const status of ['pending', 'approved', 'rejected', 'blocked']) {
    const org = new Organization({
      user: new mongoose.Types.ObjectId(),
      organizationName: 'Status Corp',
      slug: 'status-corp',
      status,
    });
    assert.equal(org.validateSync(), undefined, `${status} should be valid`);
  }

  const invalidOrg = new Organization({
    user: new mongoose.Types.ObjectId(),
    organizationName: 'Status Corp',
    slug: 'status-corp',
    status: 'archived',
  });
  const err = invalidOrg.validateSync();
  assert.ok(err?.errors?.status, 'invalid status should fail validation');
});

test('Organization slug is unique, trimmed, lowercased, and validated', () => {
  const slugPath = Organization.schema.path('slug');
  assert.equal(slugPath.options.unique, true);
  assert.equal(slugPath.options.lowercase, true);
  assert.equal(slugPath.options.trim, true);

  const invalidSlugOrg = new Organization({
    user: new mongoose.Types.ObjectId(),
    organizationName: 'Invalid Slug Org',
    slug: 'invalid slug!',
  });
  const err = invalidSlugOrg.validateSync();
  assert.ok(err?.errors?.slug, 'invalid slug format should fail validation');
});

test('Organization validates optional URL, email, and phone fields when provided', () => {
  const validOrg = new Organization({
    user: new mongoose.Types.ObjectId(),
    organizationName: 'Shadenza Labs',
    slug: 'shadenza-labs',
    description: 'Building career tools.',
    website: 'https://shadenza.example.com',
    industry: 'Software',
    companySize: '11-50',
    location: 'Remote',
    logoUrl: 'https://cdn.example.com/logo.png',
    contactEmail: '  HR@Shadenza.Example.COM  ',
    contactPhone: '+1 (555) 123-4567',
    status: ORGANIZATION_STATUSES.APPROVED,
    approvedAt: new Date(),
  });
  assert.equal(validOrg.validateSync(), undefined);
  assert.equal(validOrg.contactEmail, 'hr@shadenza.example.com');

  const invalidOrg = new Organization({
    user: new mongoose.Types.ObjectId(),
    organizationName: 'Bad Fields Org',
    slug: 'bad-fields-org',
    website: 'not-a-url',
    logoUrl: 'ftp://invalid.example.com/logo.png',
    contactEmail: 'not-an-email',
    contactPhone: 'abc',
  });
  const err = invalidOrg.validateSync();
  assert.ok(err?.errors?.website, 'invalid website should fail validation');
  assert.ok(err?.errors?.logoUrl, 'invalid logoUrl should fail validation');
  assert.ok(err?.errors?.contactEmail, 'invalid contactEmail should fail validation');
  assert.ok(err?.errors?.contactPhone, 'invalid contactPhone should fail validation');
});

test('Organization supports rejectionReason and approvedAt', () => {
  const approvedDate = new Date('2026-01-15T10:00:00.000Z');
  const org = new Organization({
    user: new mongoose.Types.ObjectId(),
    organizationName: 'Reviewed Org',
    slug: 'reviewed-org',
    status: ORGANIZATION_STATUSES.REJECTED,
    rejectionReason: 'Incomplete verification documents',
    approvedAt: approvedDate,
  });

  assert.equal(org.validateSync(), undefined);
  assert.equal(org.rejectionReason, 'Incomplete verification documents');
  assert.equal(org.approvedAt.toISOString(), approvedDate.toISOString());
});

test('Organization schema has no duplicate indexes', () => {
  const indexes = Organization.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);

  assert.equal(serializedKeys.length, uniqueKeys.size, 'should not have duplicate index definitions');
});
