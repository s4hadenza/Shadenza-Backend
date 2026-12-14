import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { AuditLog } from '../src/models/AuditLog.js';

test('AuditLog model exports correctly', () => {
  assert.equal(AuditLog.modelName, 'AuditLog');
});

test('AuditLog enforces required fields, defaults, and User reference', () => {
  const empty = new AuditLog({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.admin);
  assert.ok(err.errors.action);
  assert.ok(err.errors.targetType);

  assert.equal(AuditLog.schema.path('admin').instance, 'ObjectId');
  assert.equal(AuditLog.schema.path('admin').options.ref, 'User');
  assert.ok(AuditLog.schema.options.timestamps, 'timestamps should be enabled');

  const valid = new AuditLog({
    admin: new mongoose.Types.ObjectId(),
    action: '  APPROVE_ORGANIZATION  ',
    targetType: 'Organization',
    targetId: new mongoose.Types.ObjectId(),
    details: { previousStatus: 'pending', nextStatus: 'approved' },
    ipAddress: '192.0.2.1',
  });

  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.action, 'APPROVE_ORGANIZATION');
  assert.deepEqual(valid.details, { previousStatus: 'pending', nextStatus: 'approved' });
});

test('AuditLog protects ipAddress with select:false and omits it from toJSON', () => {
  const ipPath = AuditLog.schema.path('ipAddress');
  assert.equal(ipPath.options.select, false);

  const log = new AuditLog({
    admin: new mongoose.Types.ObjectId(),
    action: 'BLOCK_USER',
    targetType: 'User',
    ipAddress: '203.0.113.10',
  });

  const json = log.toJSON();
  assert.equal(Object.hasOwn(json, 'ipAddress'), false);
  assert.equal(json.action, 'BLOCK_USER');
});

test('AuditLog schema has no duplicate indexes', () => {
  const indexes = AuditLog.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);
  assert.equal(serializedKeys.length, uniqueKeys.size);
});
