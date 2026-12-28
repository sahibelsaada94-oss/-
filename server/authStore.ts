import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { UserRole } from '../src/types/ledger';

export type ProtectedRole = 'owner' | 'accountant';
export type PasswordSource = 'env' | 'claimed' | 'unset';

interface StoredRoleCredential {
  salt: string;
  hash: string;
  updatedAt: string;
}

interface AuthStoreData {
  roles: Partial<Record<ProtectedRole, StoredRoleCredential>>;
}

interface SessionEntry {
  tokenId: string;
  role: UserRole;
  expiresAt: number;
}

interface RateLimitBucket {
  attempts: number;
  resetAt: number;
}

export interface RoleAuthPublicStatus {
  configured: boolean;
  source: PasswordSource;
}

export interface AuthPublicStatus {
  roles: Record<ProtectedRole, RoleAuthPublicStatus>;
  session: { role: UserRole } | null;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 8;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;

export function isProtectedRole(role: string): role is ProtectedRole {
  return role === 'owner' || role === 'accountant';
}

export function hashPasswordWithSalt(password: string, salt?: string): {
  salt: string;
  hash: string;
} {
  const effectiveSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, effectiveSalt, 64).toString('hex');
  return { salt: effectiveSalt, hash: derived };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function verifyScryptPassword(
  password: string,
  stored: StoredRoleCredential
): boolean {
  if (!stored.salt || !stored.hash) return false;
  const derived = crypto.scryptSync(password, stored.salt, 64).toString('hex');
  const bufA = Buffer.from(derived, 'hex');
  const bufB = Buffer.from(stored.hash, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class AuthStoreError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export class AuthStore {
  private readonly filePath: string;
  private readonly signingSecret: string;
  private readonly sessions = new Map<string, SessionEntry>();
  private readonly failedAttempts = new Map<string, RateLimitBucket>();
  private data: AuthStoreData = { roles: {} };

  constructor(options?: { filePath?: string; signingSecret?: string }) {
    this.filePath =
      options?.filePath || path.resolve(process.cwd(), '.data', 'auth.json');
    this.signingSecret =
      options?.signingSecret ||
      process.env.SESSION_SECRET ||
      crypto.randomBytes(32).toString('hex');
    this.loadFromDisk();
  }

  private getEnvPassword(role: ProtectedRole): string | null {
    const raw =
      role === 'owner'
        ? process.env.MADAR_OWNER_PASSWORD
        : process.env.MADAR_ACCOUNTANT_PASSWORD;
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AuthStoreData>;
      if (parsed && typeof parsed === 'object' && parsed.roles) {
        const nextRoles: Partial<Record<ProtectedRole, StoredRoleCredential>> = {};
        for (const role of ['owner', 'accountant'] as const) {
          const entry = parsed.roles[role];
          if (
            entry &&
            typeof entry.salt === 'string' &&
            typeof entry.hash === 'string' &&
            typeof entry.updatedAt === 'string'
          ) {
            nextRoles[role] = {
              salt: entry.salt,
              hash: entry.hash,
              updatedAt: entry.updatedAt,
            };
          }
        }
        this.data = { roles: nextRoles };
      }
    } catch {
      this.data = { roles: {} };
    }
  }

  private saveToDisk(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tempPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    fs.renameSync(tempPath, this.filePath);
  }

  private validatePasswordPolicy(password: unknown): string {
    if (typeof password !== 'string') {
      throw new AuthStoreError('يرجى إدخال كلمة السر.', 400);
    }
    const cleaned = password.trim();
    if (cleaned.length < MIN_PASSWORD_LENGTH) {
      throw new AuthStoreError(
        `يجب أن تتكون كلمة السر من ${MIN_PASSWORD_LENGTH} أحرف على الأقل.`,
        400
      );
    }
    if (cleaned.length > MAX_PASSWORD_LENGTH) {
      throw new AuthStoreError('كلمة السر طويلة جداً.', 400);
    }
    return cleaned;
  }

  private checkRateLimit(key: string): void {
    const now = Date.now();
    const bucket = this.failedAttempts.get(key);
    if (!bucket) return;
    if (now >= bucket.resetAt) {
      this.failedAttempts.delete(key);
      return;
    }
    if (bucket.attempts >= RATE_LIMIT_MAX_ATTEMPTS) {
      throw new AuthStoreError(
        'تم تجاوز عدد المحاولات المسموح به. يرجى المحاولة بعد دقائق.',
        429
      );
    }
  }

  private recordFailure(key: string): void {
    const now = Date.now();
    const bucket = this.failedAttempts.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.failedAttempts.set(key, {
        attempts: 1,
        resetAt: now + RATE_LIMIT_WINDOW_MS,
      });
      return;
    }
    bucket.attempts += 1;
  }

  private clearFailures(key: string): void {
    this.failedAttempts.delete(key);
  }

  private issueToken(role: UserRole): { token: string; expiresAt: number } {
    const tokenId = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + SESSION_TTL_MS;
    const payload = Buffer.from(
      JSON.stringify({ tid: tokenId, role, exp: expiresAt }),
      'utf8'
    ).toString('base64url');
    const signature = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload, 'utf8')
      .digest('base64url');
    this.sessions.set(tokenId, { tokenId, role, expiresAt });
    return { token: `${payload}.${signature}`, expiresAt };
  }

  getRoleStatus(role: ProtectedRole): RoleAuthPublicStatus {
    if (this.getEnvPassword(role)) {
      return { configured: true, source: 'env' };
    }
    if (this.data.roles[role]) {
      return { configured: true, source: 'claimed' };
    }
    return { configured: false, source: 'unset' };
  }

  getPublicStatus(currentToken?: string | null): AuthPublicStatus {
    const verified = currentToken ? this.verifyToken(currentToken) : null;
    return {
      roles: {
        owner: this.getRoleStatus('owner'),
        accountant: this.getRoleStatus('accountant'),
      },
      session: verified ? { role: verified.role } : null,
    };
  }

  verifyPasswordForRole(role: ProtectedRole, password: string): boolean {
    const envPass = this.getEnvPassword(role);
    if (envPass) {
      return timingSafeStringEqual(password, envPass);
    }
    const stored = this.data.roles[role];
    if (!stored) return false;
    return verifyScryptPassword(password, stored);
  }

  setupInitialPassword(
    role: ProtectedRole,
    password: unknown,
    clientIp = 'unknown'
  ): { token: string; role: ProtectedRole; expiresAt: number } {
    const rateKey = `setup:${clientIp}:${role}`;
    this.checkRateLimit(rateKey);

    const status = this.getRoleStatus(role);
    if (status.configured) {
      this.recordFailure(rateKey);
      throw new AuthStoreError(
        'تم تعيين كلمة السر لهذا الدور مسبقاً. يرجى تسجيل الدخول بها.',
        409
      );
    }

    const validPassword = this.validatePasswordPolicy(password);
    const hashed = hashPasswordWithSalt(validPassword);
    this.data.roles[role] = {
      salt: hashed.salt,
      hash: hashed.hash,
      updatedAt: new Date().toISOString(),
    };
    this.saveToDisk();
    this.clearFailures(rateKey);

    const issued = this.issueToken(role);
    return { token: issued.token, role, expiresAt: issued.expiresAt };
  }

  login(
    role: UserRole,
    password: unknown,
    clientIp = 'unknown'
  ): { token: string; role: UserRole; expiresAt: number } {
    if (role === 'sales_rep') {
      const issued = this.issueToken('sales_rep');
      return { token: issued.token, role: 'sales_rep', expiresAt: issued.expiresAt };
    }

    const rateKey = `login:${clientIp}:${role}`;
    this.checkRateLimit(rateKey);

    const status = this.getRoleStatus(role);
    if (!status.configured) {
      throw new AuthStoreError(
        'لم يتم إعداد كلمة السر لهذا الدور بعد. يرجى إكمال الإعداد الأولي.',
        412
      );
    }

    const candidate = typeof password === 'string' ? password.trim() : '';
    if (!candidate) {
      this.recordFailure(rateKey);
      throw new AuthStoreError('يرجى إدخال كلمة السر.', 400);
    }

    if (!this.verifyPasswordForRole(role, candidate)) {
      this.recordFailure(rateKey);
      throw new AuthStoreError('كلمة السر غير صحيحة.', 401);
    }

    this.clearFailures(rateKey);
    const issued = this.issueToken(role);
    return { token: issued.token, role, expiresAt: issued.expiresAt };
  }

  verifyToken(token: string | null | undefined): SessionEntry | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;
    if (!payload || !signature) return null;

    const expectedSig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(payload, 'utf8')
      .digest('base64url');
    if (!timingSafeStringEqual(signature, expectedSig)) {
      return null;
    }

    try {
      const decoded = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8')
      ) as { tid?: string; role?: UserRole; exp?: number };
      if (
        !decoded.tid ||
        !decoded.role ||
        (decoded.role !== 'owner' &&
          decoded.role !== 'accountant' &&
          decoded.role !== 'sales_rep') ||
        typeof decoded.exp !== 'number'
      ) {
        return null;
      }
      if (Date.now() >= decoded.exp) {
        this.sessions.delete(decoded.tid);
        return null;
      }
      const entry = this.sessions.get(decoded.tid);
      if (!entry || entry.role !== decoded.role || Date.now() >= entry.expiresAt) {
        return null;
      }
      return entry;
    } catch {
      return null;
    }
  }

  logout(token: string | null | undefined): void {
    const entry = this.verifyToken(token);
    if (entry) {
      this.sessions.delete(entry.tokenId);
    }
  }

  changePassword(params: {
    actorRole: UserRole;
    targetRole: ProtectedRole;
    currentPassword?: string;
    newPassword: unknown;
  }): RoleAuthPublicStatus {
    const { actorRole, targetRole, currentPassword, newPassword } = params;
    if (actorRole === 'sales_rep') {
      throw new AuthStoreError('صلاحية موظف المبيعات لا تسمح بتغيير كلمات السر.', 403);
    }
    if (actorRole === 'accountant' && targetRole !== 'accountant') {
      throw new AuthStoreError('يمكن للمحاسب تعديل كلمة السر الخاصة به فقط.', 403);
    }

    if (this.getEnvPassword(targetRole)) {
      throw new AuthStoreError(
        'كلمة السر لهذا الدور مُدارة حالياً من إعدادات البيئة (Secrets) في الخادم.',
        409
      );
    }

    const mustVerifyCurrent =
      this.data.roles[targetRole] &&
      !(actorRole === 'owner' && targetRole === 'accountant');

    if (mustVerifyCurrent) {
      const candidate = typeof currentPassword === 'string' ? currentPassword.trim() : '';
      if (!candidate || !this.verifyPasswordForRole(targetRole, candidate)) {
        throw new AuthStoreError('كلمة السر الحالية غير صحيحة.', 401);
      }
    }

    const validNew = this.validatePasswordPolicy(newPassword);
    const hashed = hashPasswordWithSalt(validNew);
    this.data.roles[targetRole] = {
      salt: hashed.salt,
      hash: hashed.hash,
      updatedAt: new Date().toISOString(),
    };
    this.saveToDisk();

    return this.getRoleStatus(targetRole);
  }
}

export const authStore = new AuthStore();
