import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AuthError,
  extractBearerToken,
  getUserByToken,
  loadUserProjects,
  loginUser,
  registerUser,
  requireAuthUser,
  revokeSessionToken,
  saveUserProjects,
} from './authStore';
import { createDefaultProject } from '../storage';

const testEmailA = `test_a_${Date.now()}@example.com`;
const testEmailB = `test_b_${Date.now()}@example.com`;

test('authStore registers users, hashes passwords, isolates workspaces, and revokes sessions', () => {
  const projA = { ...createDefaultProject(), id: 'proj_a_1', name: 'پروژه آلفا' };
  const regA = registerUser({
    name: 'کاربر اول',
    email: testEmailA,
    password: 'StrongPassword123!',
    initialProjects: [projA],
  });
  assert.equal(regA.user.email, testEmailA);
  assert.equal('passwordHash' in regA.user, false);
  assert.ok(regA.token.length >= 20);
  assert.equal(regA.projects.length, 1);
  assert.equal(regA.projects[0].name, 'پروژه آلفا');

  // Duplicate email rejected
  assert.throws(
    () =>
      registerUser({
        name: 'تکراری',
        email: testEmailA.toUpperCase(),
        password: 'AnotherPassword123!',
      }),
    (err: unknown) => err instanceof AuthError && err.status === 409
  );

  // Wrong password rejected
  assert.throws(
    () => loginUser({ email: testEmailA, password: 'WrongPassword!' }),
    (err: unknown) => err instanceof AuthError && err.status === 401
  );

  // Valid login succeeds
  const loginA = loginUser({ email: testEmailA, password: 'StrongPassword123!' });
  assert.equal(loginA.user.id, regA.user.id);
  assert.equal(loginA.projects[0].name, 'پروژه آلفا');

  // Register second user — workspace must be completely isolated
  const regB = registerUser({
    name: 'کاربر دوم',
    email: testEmailB,
    password: 'StrongPassword456!',
  });
  assert.deepEqual(loadUserProjects(regB.user.id), []);

  // Save project for user B and ensure user A does not see it
  const projB = { ...createDefaultProject(), id: 'proj_b_1', name: 'پروژه بتا' };
  saveUserProjects(regB.user.id, [projB]);
  assert.equal(loadUserProjects(regA.user.id)[0].name, 'پروژه آلفا');
  assert.equal(loadUserProjects(regB.user.id)[0].name, 'پروژه بتا');

  // Bearer token validation & revocation
  assert.equal(extractBearerToken(`Bearer ${regA.token}`), regA.token);
  assert.equal(requireAuthUser(`Bearer ${regA.token}`).id, regA.user.id);
  revokeSessionToken(regA.token);
  assert.equal(getUserByToken(regA.token), null);

  // Clean up test files safely
  const dataDir = path.resolve(process.cwd(), '.masirsaz-data');
  try {
    fs.rmSync(dataDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup error
  }
});
