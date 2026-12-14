import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { PlatformSetting } from '../src/models/PlatformSetting.js';

test('PlatformSetting model exports correctly', () => {
  assert.equal(PlatformSetting.modelName, 'PlatformSetting');
});

test('PlatformSetting enforces required fields, unique key, defaults, and User reference', () => {
  const empty = new PlatformSetting({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.key);
  assert.ok(err.errors.value);

  const keyPath = PlatformSetting.schema.path('key');
  assert.equal(keyPath.options.unique, true);
  assert.equal(keyPath.options.trim, true);

  assert.equal(PlatformSetting.schema.path('updatedBy').instance, 'ObjectId');
  assert.equal(PlatformSetting.schema.path('updatedBy').options.ref, 'User');
  assert.ok(PlatformSetting.schema.options.timestamps, 'timestamps should be enabled');

  const valid = new PlatformSetting({
    key: '  contact_visibility_policy  ',
    value: { showPhoneToApprovedOrgs: true },
    description: 'Controls whether student phone numbers are visible.',
    isPublic: true,
    updatedBy: new mongoose.Types.ObjectId(),
  });

  assert.equal(valid.validateSync(), undefined);
  assert.equal(valid.key, 'contact_visibility_policy');
  assert.equal(valid.isPublic, true);
  assert.deepEqual(valid.value, { showPhoneToApprovedOrgs: true });
});

test('PlatformSetting schema has no duplicate indexes', () => {
  const indexes = PlatformSetting.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);
  assert.equal(serializedKeys.length, uniqueKeys.size);
});
