import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Internship, WORK_MODES } from '../src/models/Internship.js';
import { INTERNSHIP_STATUS } from '../src/constants/internshipStatus.js';

test('Internship model and WORK_MODES export correctly', () => {
  assert.equal(Internship.modelName, 'Internship');
  assert.deepEqual(WORK_MODES, { REMOTE: 'remote', ONSITE: 'onsite', HYBRID: 'hybrid' });
});

test('Internship enforces required fields and sets expected defaults', () => {
  const empty = new Internship({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.organization);
  assert.ok(err.errors.createdBy);
  assert.ok(err.errors.title);
  assert.ok(err.errors.slug);
  assert.ok(err.errors.description);
  assert.ok(err.errors.category);
  assert.ok(err.errors.workMode);
  assert.ok(err.errors.durationMonths);
  assert.ok(err.errors.applicationDeadline);

  const valid = new Internship({
    organization: new mongoose.Types.ObjectId(),
    createdBy: new mongoose.Types.ObjectId(),
    title: '  Backend Engineering Intern  ',
    slug: '  Backend-Eng-Intern  ',
    description: 'Work on Node.js APIs.',
    category: 'Software Engineering',
    workMode: WORK_MODES.REMOTE,
    durationMonths: 3,
    applicationDeadline: new Date('2027-06-01T00:00:00.000Z'),
  });

  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.title, 'Backend Engineering Intern');
  assert.equal(valid.slug, 'backend-eng-intern');
  assert.equal(valid.status, INTERNSHIP_STATUS.DRAFT);
  assert.equal(valid.openings, 1);
  assert.equal(valid.stipend.isPaid, false);
  assert.equal(valid.stipend.amount, 0);
  assert.equal(valid.stipend.currency, 'USD');
  assert.equal(valid.reviewedBy, null);
  assert.equal(valid.reviewedAt, null);
  assert.equal(valid.rejectionReason, null);
  assert.ok(Internship.schema.options.timestamps, 'timestamps should be enabled');
});

test('Internship references Organization and User via ObjectId', () => {
  assert.equal(Internship.schema.path('organization').instance, 'ObjectId');
  assert.equal(Internship.schema.path('organization').options.ref, 'Organization');
  assert.equal(Internship.schema.path('createdBy').instance, 'ObjectId');
  assert.equal(Internship.schema.path('createdBy').options.ref, 'User');
  assert.equal(Internship.schema.path('reviewedBy').instance, 'ObjectId');
  assert.equal(Internship.schema.path('reviewedBy').options.ref, 'User');
});

test('Internship status enum supports all INTERNSHIP_STATUS states and rejects invalid values', () => {
  const statusPath = Internship.schema.path('status');
  assert.deepEqual(statusPath.enumValues, Object.values(INTERNSHIP_STATUS));

  for (const status of Object.values(INTERNSHIP_STATUS)) {
    const doc = new Internship({
      organization: new mongoose.Types.ObjectId(),
      createdBy: new mongoose.Types.ObjectId(),
      title: 'Intern Role',
      slug: 'intern-role',
      description: 'Role description.',
      category: 'Engineering',
      workMode: WORK_MODES.HYBRID,
      durationMonths: 6,
      applicationDeadline: new Date('2027-06-01T00:00:00.000Z'),
      status,
    });
    assert.equal(doc.validateSync(), undefined, `${status} should be valid`);
  }

  const invalid = new Internship({
    organization: new mongoose.Types.ObjectId(),
    createdBy: new mongoose.Types.ObjectId(),
    title: 'Intern Role',
    slug: 'intern-role',
    description: 'Role description.',
    category: 'Engineering',
    workMode: 'invalid_mode',
    durationMonths: 0,
    openings: 0,
    stipend: { isPaid: true, amount: -100 },
    applicationDeadline: new Date('2027-06-01T00:00:00.000Z'),
    status: 'archived',
  });

  const err = invalid.validateSync();
  assert.ok(err?.errors?.workMode);
  assert.ok(err?.errors?.durationMonths);
  assert.ok(err?.errors?.openings);
  assert.ok(err?.errors?.['stipend.amount']);
  assert.ok(err?.errors?.status);
});

test('Internship schema has unique slug and no duplicate indexes', () => {
  const slugPath = Internship.schema.path('slug');
  assert.equal(slugPath.options.unique, true);

  const indexes = Internship.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);

  assert.equal(serializedKeys.length, uniqueKeys.size, 'should not have duplicate index definitions');
});
