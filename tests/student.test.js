import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { StudentProfile } from '../src/models/StudentProfile.js';

test('StudentProfile model exports correctly', () => {
  assert.equal(StudentProfile.modelName, 'StudentProfile');
});

test('StudentProfile enforces required fields and sets expected defaults', () => {
  const emptyProfile = new StudentProfile({});
  const err = emptyProfile.validateSync();

  assert.ok(err);
  assert.ok(err.errors.user, 'user should be required');

  const validProfile = new StudentProfile({
    user: new mongoose.Types.ObjectId(),
  });

  assert.equal(validProfile.validateSync(), undefined);
  assert.equal(validProfile.headline, '');
  assert.equal(validProfile.bio, '');
  assert.equal(validProfile.university, '');
  assert.equal(validProfile.degree, '');
  assert.equal(validProfile.graduationYear, null);
  assert.deepEqual(validProfile.skills, []);
  assert.equal(validProfile.resumeUrl, null);
  assert.equal(validProfile.resumePublicId, null);
  assert.equal(validProfile.portfolioUrl, null);
  assert.equal(validProfile.linkedinUrl, null);
  assert.equal(validProfile.githubUrl, null);
  assert.equal(validProfile.location, '');
  assert.equal(validProfile.phone, null);
  assert.ok(StudentProfile.schema.options.timestamps, 'timestamps should be enabled');
});

test('StudentProfile user reference is a unique ObjectId referencing User', () => {
  const userPath = StudentProfile.schema.path('user');
  assert.equal(userPath.instance, 'ObjectId');
  assert.equal(userPath.options.ref, 'User');
  assert.equal(userPath.options.unique, true);
});

test('StudentProfile validates URLs, phone, graduationYear, and deduplicates skills', () => {
  const validProfile = new StudentProfile({
    user: new mongoose.Types.ObjectId(),
    headline: '  CS Undergraduate  ',
    university: 'MIT',
    degree: 'B.Sc. Computer Science',
    graduationYear: 2027,
    skills: [' JavaScript ', 'Node.js', 'JavaScript', ''],
    resumeUrl: 'https://res.cloudinary.com/demo/raw/upload/resume.pdf',
    portfolioUrl: 'https://portfolio.example.com',
    linkedinUrl: 'https://linkedin.com/in/janedoe',
    githubUrl: 'https://github.com/janedoe',
    phone: '+1 (555) 234-5678',
  });

  assert.equal(validProfile.validateSync(), undefined);
  assert.equal(validProfile.headline, 'CS Undergraduate');
  assert.deepEqual(validProfile.skills, ['JavaScript', 'Node.js']);

  const invalidProfile = new StudentProfile({
    user: new mongoose.Types.ObjectId(),
    graduationYear: 2026.5,
    resumeUrl: 'ftp://invalid.example.com/resume.pdf',
    portfolioUrl: 'not-a-url',
    linkedinUrl: 'linkedin.com/in/janedoe',
    githubUrl: 'github.com/janedoe',
    phone: 'bad',
  });

  const err = invalidProfile.validateSync();
  assert.ok(err?.errors?.graduationYear);
  assert.ok(err?.errors?.resumeUrl);
  assert.ok(err?.errors?.portfolioUrl);
  assert.ok(err?.errors?.linkedinUrl);
  assert.ok(err?.errors?.githubUrl);
  assert.ok(err?.errors?.phone);
});

test('StudentProfile protects resumePublicId with select:false and omits it from toJSON', () => {
  const path = StudentProfile.schema.path('resumePublicId');
  assert.equal(path.options.select, false);

  const profile = new StudentProfile({
    user: new mongoose.Types.ObjectId(),
    resumeUrl: 'https://cdn.example.com/resume.pdf',
    resumePublicId: 'shadenza/resumes/abc123',
  });

  const json = profile.toJSON();
  assert.equal(Object.hasOwn(json, 'resumePublicId'), false);
  assert.equal(json.resumeUrl, 'https://cdn.example.com/resume.pdf');
});

test('StudentProfile schema has no duplicate indexes', () => {
  const indexes = StudentProfile.schema.indexes();
  const serializedKeys = indexes.map(([fields]) => JSON.stringify(fields));
  const uniqueKeys = new Set(serializedKeys);

  assert.equal(serializedKeys.length, uniqueKeys.size, 'should not have duplicate index definitions');
});
