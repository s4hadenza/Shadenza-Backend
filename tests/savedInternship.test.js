import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { SavedInternship } from '../src/models/SavedInternship.js';

test('SavedInternship model exports correctly', () => {
  assert.equal(SavedInternship.modelName, 'SavedInternship');
});

test('SavedInternship enforces required ObjectId references and timestamps', () => {
  const empty = new SavedInternship({});
  const err = empty.validateSync();

  assert.ok(err);
  assert.ok(err.errors.student);
  assert.ok(err.errors.internship);

  assert.equal(SavedInternship.schema.path('student').instance, 'ObjectId');
  assert.equal(SavedInternship.schema.path('student').options.ref, 'User');
  assert.equal(SavedInternship.schema.path('internship').instance, 'ObjectId');
  assert.equal(SavedInternship.schema.path('internship').options.ref, 'Internship');
  assert.ok(SavedInternship.schema.options.timestamps, 'timestamps should be enabled');

  const valid = new SavedInternship({
    student: new mongoose.Types.ObjectId(),
    internship: new mongoose.Types.ObjectId(),
  });
  assert.equal(valid.validateSync(), undefined);
});

test('SavedInternship has unique compound index on student + internship and no duplicate indexes', () => {
  const indexes = SavedInternship.schema.indexes();
  const uniqueCompound = indexes.find(
    ([fields, options]) =>
      fields.student === 1 && fields.internship === 1 && options?.unique === true
  );
  assert.ok(uniqueCompound, 'should define unique compound index on { student: 1, internship: 1 }');

  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);
  assert.equal(serializedKeys.length, uniqueKeys.size, 'should not have duplicate index definitions');
});
