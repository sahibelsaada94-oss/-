import fs from 'fs';
import path from 'path';
import type { UserRole } from '../src/types/ledger';

export type AuditCategory = 'auth' | 'password' | 'approval' | 'accounting' | 'reminder';

export type AuditActionType =
  | 'login_success'
  | 'login_failed'
  | 'logout'
  | 'password_setup'
  | 'password_change'
  | 'approval_created'
  | 'approval_step_approved'
  | 'approval_rejected'
  | 'journal_reversed'
  | 'recurring_reminder_manual'
  | 'recurring_reminder_auto';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: AuditCategory;
  action: AuditActionType;
  actorRole: UserRole | 'system';
  orgId?: string;
  targetLabel: string;
  summary: string;
  status: 'ok' | 'warning' | 'denied';
  ipMasked?: string;
  idempotencyKey?: string;
}

export interface AuditLogFilter {
  category?: AuditCategory | 'all';
  query?: string;
  orgId?: string;
  limit?: number;
}

const MAX_AUDIT_ENTRIES = 500;
const DEFAULT_AUDIT_FILE = path.resolve(process.cwd(), '.data', 'madar-audit.json');

export function maskIpAddress(rawIp?: string): string | undefined {
  if (!rawIp) return undefined;
  const trimmed = rawIp.trim();
  if (!trimmed || trimmed === 'unknown') return undefined;
  if (trimmed === '::1' || trimmed === '127.0.0.1' || trimmed === '::ffff:127.0.0.1') {
    return 'local';
  }
  const normalized = trimmed.startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
  if (normalized.includes('.')) {
    const parts = normalized.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
    }
  }
  return normalized.slice(0, 12);
}

export function sanitizeAuditText(value: string | undefined, maxLen = 200): string {
  if (!value) return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function filterAuditEntries(
  entries: AuditLogEntry[],
  filter: AuditLogFilter = {}
): AuditLogEntry[] {
  const { category = 'all', query = '', orgId, limit = 100 } = filter;
  const needle = query.trim().toLowerCase();
  const safeLimit = Math.max(1, Math.min(250, limit));

  return entries
    .filter((entry) => {
      if (category !== 'all' && entry.category !== category) return false;
      if (orgId && entry.orgId && entry.orgId !== orgId) return false;
      if (needle) {
        const hay = `${entry.targetLabel} ${entry.summary} ${entry.actorRole} ${entry.action}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    })
    .slice(0, safeLimit);
}

export class AuditLogStore {
  private readonly filePath: string;
  private entries: AuditLogEntry[] = [];

  constructor(filePath: string = DEFAULT_AUDIT_FILE) {
    this.filePath = filePath;
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) {
        this.entries = [];
        return;
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        this.entries = parsed.slice(0, MAX_AUDIT_ENTRIES) as AuditLogEntry[];
      }
    } catch {
      this.entries = [];
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.entries, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    fs.renameSync(tmpPath, this.filePath);
  }

  record(input: Omit<AuditLogEntry, 'id' | 'timestamp' | 'ipMasked'> & {
    ip?: string;
    timestamp?: string;
  }): AuditLogEntry {
    const entry: AuditLogEntry = {
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: input.timestamp || new Date().toISOString(),
      category: input.category,
      action: input.action,
      actorRole: input.actorRole,
      ...(input.orgId ? { orgId: sanitizeAuditText(input.orgId, 64) } : {}),
      targetLabel: sanitizeAuditText(input.targetLabel, 120),
      summary: sanitizeAuditText(input.summary, 280),
      status: input.status,
      ...(maskIpAddress(input.ip) ? { ipMasked: maskIpAddress(input.ip) } : {}),
      ...(input.idempotencyKey
        ? { idempotencyKey: sanitizeAuditText(input.idempotencyKey, 160) }
        : {}),
    };

    this.entries.unshift(entry);
    if (this.entries.length > MAX_AUDIT_ENTRIES) {
      this.entries = this.entries.slice(0, MAX_AUDIT_ENTRIES);
    }
    try {
      this.persist();
    } catch {
      // keep in-memory entry even if disk write briefly fails
    }
    return entry;
  }

  list(filter: AuditLogFilter = {}): AuditLogEntry[] {
    return filterAuditEntries(this.entries, filter);
  }

  getIdempotencyKeys(): Set<string> {
    const keys = new Set<string>();
    for (const entry of this.entries) {
      if (entry.idempotencyKey) keys.add(entry.idempotencyKey);
    }
    return keys;
  }
}

export const auditLogStore = new AuditLogStore();
