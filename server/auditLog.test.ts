import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'node:test';
import {
  AuditLogStore,
  filterAuditEntries,
  maskIpAddress,
} from './auditLog';

test('maskIpAddress preserves privacy while remaining recognizable', () => {
  assert.equal(maskIpAddress('127.0.0.1'), 'local');
  assert.equal(maskIpAddress('::ffff:192.168.10.42'), '192.168.10.x');
  assert.equal(maskIpAddress('unknown'), undefined);
  assert.equal(maskIpAddress(undefined), undefined);
});

test('AuditLogStore persists entries to disk and filters by category/query', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'madar-audit-'));
  const filePath = path.join(tmpDir, 'audit.json');
  try {
    const store = new AuditLogStore(filePath);
    store.record({
      category: 'auth',
      action: 'login_success',
      actorRole: 'owner',
      targetLabel: 'المدير المالي / المالك',
      summary: 'تسجيل دخول ناجح',
      status: 'ok',
      ip: '10.2.3.44',
    });
    store.record({
      category: 'approval',
      action: 'approval_step_approved',
      actorRole: 'accountant',
      orgId: 'org_a',
      targetLabel: 'PO-2026-408',
      summary: 'موافقة المحاسب وإحالة للمدير المالي',
      status: 'ok',
    });

    const reloaded = new AuditLogStore(filePath);
    assert.equal(reloaded.list().length, 2);
    assert.equal(reloaded.list({ category: 'auth' }).length, 1);
    assert.equal(reloaded.list({ category: 'auth' })[0].ipMasked, '10.2.3.x');
    assert.equal(
      filterAuditEntries(reloaded.list(), { query: 'PO-2026' }).length,
      1
    );
    assert.equal(reloaded.list({ orgId: 'org_b' }).length, 1); // auth has no orgId
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
