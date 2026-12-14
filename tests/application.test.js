import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Application } from '../src/models/Application.js';
import { APPLICATION_STATUS } from '../src/constants/applicationStatus.js';

test('Application model exports correctly', () => {
  assert.equal(Application.modelName, 'Application');
});

test('Application enforces required fields and sets expected defaults', () => {
  const empty = new Application({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.internship);
  assert.ok(err.errors.student);
  assert.ok(err.errors.organization);
  assert.ok(err.errors.resumeUrl);

  const valid = new Application({
    internship: new mongoose.Types.ObjectId(),
    student: new mongoose.Types.ObjectId(),
    organization: new mongoose.Types.ObjectId(),
    resumeUrl: 'https://cdn.example.com/resume.pdf',
  });

  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.coverNote, '');
  assert.equal(valid.status, APPLICATION_STATUS.APPLIED);
  assert.equal(valid.statusUpdatedAt, null);
  assert.equal(valid.statusUpdatedBy, null);
  assert.ok(Application.schema.options.timestamps, 'timestamps should be enabled');
});

test('Application references Internship, User, and Organization via ObjectId', () => {
  assert.equal(Application.schema.path('internship').instance, 'ObjectId');
  assert.equal(Application.schema.path('internship').options.ref, 'Internship');
  assert.equal(Application.schema.path('student').instance, 'ObjectId');
  assert.equal(Application.schema.path('student').options.ref, 'User');
  assert.equal(Application.schema.path('organization').instance, 'ObjectId');
  assert.equal(Application.schema.path('organization').options.ref, 'Organization');
  assert.equal(Application.schema.path('statusUpdatedBy').instance, 'ObjectId');
  assert.equal(Application.schema.path('statusUpdatedBy').options.ref, 'User');
});

test('Application validates status enum and resumeUrl format', () => {
  const statusPath = Application.schema.path('status');
  assert.deepEqual(statusPath.enumValues, Object.values(APPLICATION_STATUS));

  const invalid = new Application({
    internship: new mongoose.Types.ObjectId(),
    student: new mongoose.Types.ObjectId(),
    organization: new mongoose.Types.ObjectId(),
    resumeUrl: 'not-a-valid-url',
    status: 'hired',
  });

  const err = invalid.validateSync();
  assert.ok(err?.errors?.resumeUrl);
  assert.ok(err?.errors?.status);
});

test('Application has unique compound index on internship + student and no duplicate indexes', () => {
  const indexes = Application.schema.indexes();
  const uniqueCompound = indexes.find(
    ([fields, options]) =>
      fields.internship === 1 && fields.student === 1 && options?.unique === true
  );
  assert.ok(uniqueCompound, 'should define unique compound index on { internship: 1, student: 1 }');

  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);
  assert.equal(serializedKeys.length, uniqueKeys.size, 'should not have duplicate index definitions');
});
