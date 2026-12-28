import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'node:test';
import { AuthStore, AuthStoreError } from './authStore';

function createTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'madar-auth-test-'));
  const filePath = path.join(dir, 'auth.json');
  const store = new AuthStore({ filePath, signingSecret: 'test-secret-key-32-chars-minimum' });
  return { dir, filePath, store };
}

test('AuthStore handles first-run setup, scrypt login, logout revocation, and blocks re-claiming', () => {
  const prevOwnerEnv = process.env.MADAR_OWNER_PASSWORD;
  const prevAccEnv = process.env.MADAR_ACCOUNTANT_PASSWORD;
  delete process.env.MADAR_OWNER_PASSWORD;
  delete process.env.MADAR_ACCOUNTANT_PASSWORD;

  const { dir, filePath, store } = createTempStore();
  try {
    assert.equal(store.getRoleStatus('owner').configured, false);
    assert.equal(store.getRoleStatus('accountant').configured, false);

    // Weak password rejected
    assert.throws(() => store.setupInitialPassword('owner', '123'), AuthStoreError);

    // Initial setup succeeds and returns valid session token
    const setupRes = store.setupInitialPassword('owner', 'StrongPass#1', '127.0.0.1');
    assert.equal(setupRes.role, 'owner');
    assert.ok(store.verifyToken(setupRes.token));
    assert.equal(store.getRoleStatus('owner').configured, true);
    assert.equal(store.getRoleStatus('owner').source, 'claimed');

    // Stored file never contains plaintext password
    const savedRaw = fs.readFileSync(filePath, 'utf8');
    assert.equal(savedRaw.includes('StrongPass#1'), false);

    // Second setup attempt is locked
    assert.throws(
      () => store.setupInitialPassword('owner', 'HijackPass#9', '127.0.0.1'),
      (err: unknown) => err instanceof AuthStoreError && err.status === 409
    );

    // Wrong password rejected
    assert.throws(
      () => store.login('owner', 'WrongPass', '127.0.0.1'),
      (err: unknown) => err instanceof AuthStoreError && err.status === 401
    );

    // Correct password succeeds
    const loginRes = store.login('owner', 'StrongPass#1', '127.0.0.1');
    assert.equal(store.verifyToken(loginRes.token)?.role, 'owner');

    // Tampered token rejected
    assert.equal(store.verifyToken(`${loginRes.token}tamper`), null);

    // Logout revokes token
    store.logout(loginRes.token);
    assert.equal(store.verifyToken(loginRes.token), null);

    // Sales rep logs in without password
    const salesRes = store.login('sales_rep', undefined, '127.0.0.1');
    assert.equal(store.verifyToken(salesRes.token)?.role, 'sales_rep');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    if (prevOwnerEnv !== undefined) process.env.MADAR_OWNER_PASSWORD = prevOwnerEnv;
    if (prevAccEnv !== undefined) process.env.MADAR_ACCOUNTANT_PASSWORD = prevAccEnv;
  }
});

test('AuthStore enforces env passcode override, owner vs accountant password-change rules, and rate limits', () => {
  const prevOwnerEnv = process.env.MADAR_OWNER_PASSWORD;
  const prevAccEnv = process.env.MADAR_ACCOUNTANT_PASSWORD;
  delete process.env.MADAR_OWNER_PASSWORD;
  delete process.env.MADAR_ACCOUNTANT_PASSWORD;

  const { dir, store } = createTempStore();
  try {
    store.setupInitialPassword('owner', 'OwnerInit1', '10.0.0.1');
    store.setupInitialPassword('accountant', 'AccInit123', '10.0.0.1');

    // Accountant cannot change owner password
    assert.throws(
      () =>
        store.changePassword({
          actorRole: 'accountant',
          targetRole: 'owner',
          currentPassword: 'OwnerInit1',
          newPassword: 'NewOwner12',
        }),
      (err: unknown) => err instanceof AuthStoreError && err.status === 403
    );

    // Owner can reset accountant password without knowing old password
    store.changePassword({
      actorRole: 'owner',
      targetRole: 'accountant',
      newPassword: 'AccReset456',
    });
    assert.ok(store.login('accountant', 'AccReset456', '10.0.0.2').token);

    // Env passcode overrides saved hash
    process.env.MADAR_OWNER_PASSWORD = 'EnvOverridePassword!';
    assert.equal(store.getRoleStatus('owner').source, 'env');
    assert.throws(
      () => store.login('owner', 'OwnerInit1', '10.0.0.3'),
      (err: unknown) => err instanceof AuthStoreError && err.status === 401
    );
    assert.ok(store.login('owner', 'EnvOverridePassword!', '10.0.0.3').token);

    // Env-managed password cannot be overwritten via changePassword
    assert.throws(
      () =>
        store.changePassword({
          actorRole: 'owner',
          targetRole: 'owner',
          currentPassword: 'EnvOverridePassword!',
          newPassword: 'LocalChange99',
        }),
      (err: unknown) => err instanceof AuthStoreError && err.status === 409
    );

    // Rate limiting blocks repeated wrong attempts
    for (let i = 0; i < 8; i++) {
      assert.throws(() => store.login('accountant', 'bad-pass', '10.0.0.99'));
    }
    assert.throws(
      () => store.login('accountant', 'AccReset456', '10.0.0.99'),
      (err: unknown) => err instanceof AuthStoreError && err.status === 429
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    if (prevOwnerEnv !== undefined) process.env.MADAR_OWNER_PASSWORD = prevOwnerEnv;
    else delete process.env.MADAR_OWNER_PASSWORD;
    if (prevAccEnv !== undefined) process.env.MADAR_ACCOUNTANT_PASSWORD = prevAccEnv;
    else delete process.env.MADAR_ACCOUNTANT_PASSWORD;
  }
});
