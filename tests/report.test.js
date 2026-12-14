import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Report, REPORT_STATUSES, REPORT_TARGET_TYPES } from '../src/models/Report.js';

test('Report model and enums export correctly', () => {
  assert.equal(Report.modelName, 'Report');
  assert.deepEqual(REPORT_TARGET_TYPES, { INTERNSHIP: 'internship', ORGANIZATION: 'organization' });
  assert.deepEqual(REPORT_STATUSES, {
    OPEN: 'open',
    REVIEWED: 'reviewed',
    RESOLVED: 'resolved',
    DISMISSED: 'dismissed',
  });
});

test('Report enforces required fields and sets expected defaults', () => {
  const empty = new Report({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.reporter);
  assert.ok(err.errors.targetType);
  assert.ok(err.errors.targetId);
  assert.ok(err.errors.reason);

  const valid = new Report({
    reporter: new mongoose.Types.ObjectId(),
    targetType: REPORT_TARGET_TYPES.INTERNSHIP,
    targetId: new mongoose.Types.ObjectId(),
    reason: '  Misleading job description  ',
  });

  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.reason, 'Misleading job description');
  assert.equal(valid.description, '');
  assert.equal(valid.status, REPORT_STATUSES.OPEN);
  assert.equal(valid.resolvedBy, null);
  assert.equal(valid.resolvedAt, null);
  assert.equal(valid.resolutionNote, null);
  assert.ok(Report.schema.options.timestamps, 'timestamps should be enabled');
});

test('Report validates enums and User references', () => {
  assert.equal(Report.schema.path('reporter').instance, 'ObjectId');
  assert.equal(Report.schema.path('reporter').options.ref, 'User');
  assert.equal(Report.schema.path('resolvedBy').instance, 'ObjectId');
  assert.equal(Report.schema.path('resolvedBy').options.ref, 'User');

  const invalid = new Report({
    reporter: new mongoose.Types.ObjectId(),
    targetType: 'user',
    targetId: new mongoose.Types.ObjectId(),
    reason: 'Spam',
    status: 'closed',
  });

  const err = invalid.validateSync();
  assert.ok(err?.errors?.targetType);
  assert.ok(err?.errors?.status);
});

test('Report schema has no duplicate indexes', () => {
  const indexes = Report.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);
  assert.equal(serializedKeys.length, uniqueKeys.size);
});
