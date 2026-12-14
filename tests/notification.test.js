import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Notification, NOTIFICATION_TYPES } from '../src/models/Notification.js';

test('Notification model and NOTIFICATION_TYPES export correctly', () => {
  assert.equal(Notification.modelName, 'Notification');
  assert.ok(NOTIFICATION_TYPES.SYSTEM);
  assert.ok(NOTIFICATION_TYPES.APPLICATION_STATUS);
});

test('Notification enforces required fields and sets expected defaults', () => {
  const empty = new Notification({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.user);
  assert.ok(err.errors.title);
  assert.ok(err.errors.message);

  const valid = new Notification({
    user: new mongoose.Types.ObjectId(),
    title: '  Application Shortlisted  ',
    message: '  Your application was shortlisted.  ',
  });

  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.title, 'Application Shortlisted');
  assert.equal(valid.message, 'Your application was shortlisted.');
  assert.equal(valid.type, NOTIFICATION_TYPES.SYSTEM);
  assert.equal(valid.isRead, false);
  assert.equal(valid.readAt, null);
  assert.deepEqual(valid.metadata, {});
  assert.ok(Notification.schema.options.timestamps, 'timestamps should be enabled');
});

test('Notification validates type enum and User reference', () => {
  assert.equal(Notification.schema.path('user').instance, 'ObjectId');
  assert.equal(Notification.schema.path('user').options.ref, 'User');
  assert.deepEqual(Notification.schema.path('type').enumValues, Object.values(NOTIFICATION_TYPES));

  const invalid = new Notification({
    user: new mongoose.Types.ObjectId(),
    type: 'unknown_type',
    title: 'Hello',
    message: 'World',
  });
  const err = invalid.validateSync();
  assert.ok(err?.errors?.type);
});

test('Notification schema has no duplicate indexes', () => {
  const indexes = Notification.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);
  assert.equal(serializedKeys.length, uniqueKeys.size);
});
