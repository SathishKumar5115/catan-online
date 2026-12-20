import {
  AdminResetPasswordRequestSchema,
  DisplayNameSchema,
  LoginRequestSchema,
  SignupRequestSchema,
} from '@catan/shared';
import { SESSION_TTL_SECONDS } from './cookies.js';
import {
  generateDefaultDisplayName,
  generateOpaqueToken,
  generateUserId,
  hashPassword,
  randomStandeeId,
  runDummyPasswordCheck,
  sha256Hex,
  verifyPassword,
} from './password.js';

/**
 * Minimal subset of Cloudflare D1Database used by AccountsService, CatanProfileService,
 * and RoomRegistryService. Matches `@cloudflare/workers-types` D1Database directly and
 * can also be backed by `node:sqlite` in automated unit tests.
 */
export interface D1LikeStatement {
  bind(...values: unknown[]): D1LikeStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface D1LikeDatabase {
  prepare(query: string): D1LikeStatement;
}

export interface AccountsServiceOptions {
  /** Shared Night of the Ninja accounts database (`ACCOUNTS` binding). */
  readonly db: D1LikeDatabase;
  readonly adminUsername?: string;
  readonly now?: () => number;
  readonly maxUserFailures?: number;
  readonly maxIpFailures?: number;
  readonly rateLimitWindowMs?: number;
}

/** Account identity read from the shared `ACCOUNTS` database (no Catan-specific columns). */
export interface AccountIdentity {
  readonly id: string;
  readonly displayName: string;
  readonly isAdmin: boolean;
}

export interface SharedUserBasicInfo {
  readonly id: string;
  readonly displayName: string;
  readonly createdAt: number;
}

export type ServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: string;
      readonly error: string;
      readonly retryAfterSeconds?: number;
    };

interface SharedUserRow {
  id: string;
  username: string;
  password_hash: string;
  display_name: string;
  avatar_standee: number;
  created_at: number;
}

interface PublicSharedUserRow {
  id: string;
  display_name: string;
  created_at: number;
}

interface RateLimitRow {
  rate_key: string;
  attempts: number;
  window_start: number;
  locked_until: number;
}

/**
 * Shared accounts service backed ONLY by Night of the Ninja's `ACCOUNTS` D1 binding.
 *
 * Rules enforced here:
 * - Strictly reads/writes ONLY `users`, `sessions`, and `login_rate_limits`.
 * - Never executes DDL (`CREATE`, `ALTER`, `DROP`) or `DELETE FROM users`.
 * - Never touches Night of the Ninja's game/stats/room tables (`player_stats`, `player_card_stats`,
 *   `active_rooms`, `active_room_members`).
 * - Matches Night of the Ninja's exact password hash format, rate-limit keys, and `avatar_standee` (1..11).
 */
export class AccountsService {
  private readonly db: D1LikeDatabase;
  private readonly adminUsernameNormalized: string | null;
  private readonly now: () => number;
  private readonly maxUserFailures: number;
  private readonly maxIpFailures: number;
  private readonly rateLimitWindowMs: number;

  constructor(options: AccountsServiceOptions) {
    this.db = options.db;
    const trimmedAdmin = options.adminUsername?.trim();
    this.adminUsernameNormalized = trimmedAdmin
      ? trimmedAdmin.toLowerCase()
      : null;
    this.now = options.now ?? (() => Date.now());
    this.maxUserFailures = options.maxUserFailures ?? 5;
    this.maxIpFailures = options.maxIpFailures ?? 20;
    this.rateLimitWindowMs = options.rateLimitWindowMs ?? 15 * 60 * 1000;
  }

  private isAdminUsername(username: string): boolean {
    if (!this.adminUsernameNormalized) return false;
    return username.trim().toLowerCase() === this.adminUsernameNormalized;
  }

  private toIdentity(
    row: Pick<SharedUserRow, 'id' | 'username' | 'display_name'>,
  ): AccountIdentity {
    return {
      id: row.id,
      displayName: row.display_name,
      isAdmin: this.isAdminUsername(row.username),
    };
  }

  private async createSession(userId: string): Promise<string> {
    const token = generateOpaqueToken(32);
    const tokenHash = await sha256Hex(token);
    const nowMs = this.now();
    const expiresAt = nowMs + SESSION_TTL_SECONDS * 1000;
    await this.db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      )
      .bind(tokenHash, userId, nowMs, expiresAt)
      .run();
    return token;
  }

  private async checkRateLimit(
    rateKey: string,
    nowMs: number,
  ): Promise<number | null> {
    const row = await this.db
      .prepare(
        'SELECT rate_key, attempts, window_start, locked_until FROM login_rate_limits WHERE rate_key = ?',
      )
      .bind(rateKey)
      .first<RateLimitRow>();
    if (!row) return null;
    if (row.locked_until > nowMs) {
      return Math.max(1, Math.ceil((row.locked_until - nowMs) / 1000));
    }
    return null;
  }

  private async recordFailedLogin(
    rateKey: string,
    maxFailures: number,
    nowMs: number,
  ): Promise<void> {
    const row = await this.db
      .prepare(
        'SELECT rate_key, attempts, window_start, locked_until FROM login_rate_limits WHERE rate_key = ?',
      )
      .bind(rateKey)
      .first<RateLimitRow>();

    const windowExpired =
      !row || nowMs - row.window_start > this.rateLimitWindowMs;
    const nextAttempts = windowExpired ? 1 : row.attempts + 1;
    const nextWindowStart = windowExpired ? nowMs : row.window_start;
    const nextLockedUntil =
      nextAttempts >= maxFailures ? nowMs + this.rateLimitWindowMs : 0;

    await this.db
      .prepare(
        `INSERT INTO login_rate_limits (rate_key, attempts, window_start, locked_until)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(rate_key) DO UPDATE SET
           attempts = excluded.attempts,
           window_start = excluded.window_start,
           locked_until = excluded.locked_until`,
      )
      .bind(rateKey, nextAttempts, nextWindowStart, nextLockedUntil)
      .run();
  }

  private async clearRateLimit(rateKey: string): Promise<void> {
    await this.db
      .prepare('DELETE FROM login_rate_limits WHERE rate_key = ?')
      .bind(rateKey)
      .run();
  }

  async signup(
    rawInput: unknown,
  ): Promise<ServiceResult<{ account: AccountIdentity; sessionToken: string }>> {
    const parsed = SignupRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const { username, password, displayName } = parsed.data;
    const existing = await this.db
      .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
      .bind(username)
      .first<{ id: string }>();

    if (existing) {
      return {
        ok: false,
        status: 409,
        code: 'USERNAME_TAKEN',
        error: 'That username is already taken.',
      };
    }

    const userId = generateUserId();
    const passwordHash = await hashPassword(password);
    const finalDisplayName = displayName?.trim() || generateDefaultDisplayName();
    const avatarStandee = randomStandeeId();
    const nowMs = this.now();

    try {
      await this.db
        .prepare(
          `INSERT INTO users (id, username, password_hash, display_name, avatar_standee, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          userId,
          username,
          passwordHash,
          finalDisplayName,
          avatarStandee,
          nowMs,
        )
        .run();
    } catch {
      return {
        ok: false,
        status: 409,
        code: 'USERNAME_TAKEN',
        error: 'That username is already taken.',
      };
    }

    const sessionToken = await this.createSession(userId);
    const account = this.toIdentity({
      id: userId,
      username,
      display_name: finalDisplayName,
    });

    return { ok: true, data: { account, sessionToken } };
  }

  async login(
    rawInput: unknown,
    clientIp: string,
  ): Promise<ServiceResult<{ account: AccountIdentity; sessionToken: string }>> {
    const parsed = LoginRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const { username, password } = parsed.data;
    const normalizedUser = username.toLowerCase();
    const userRateKey = `user:${normalizedUser}`;
    const ipRateKey = `ip:${clientIp || 'unknown'}`;
    const nowMs = this.now();

    const userRetry = await this.checkRateLimit(userRateKey, nowMs);
    const ipRetry = await this.checkRateLimit(ipRateKey, nowMs);
    const retryAfter = Math.max(userRetry ?? 0, ipRetry ?? 0);
    if (retryAfter > 0) {
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: `Too many failed login attempts. Try again in ${Math.ceil(retryAfter / 60)} minute(s).`,
        retryAfterSeconds: retryAfter,
      };
    }

    const row = await this.db
      .prepare(
        `SELECT id, username, password_hash, display_name, avatar_standee, created_at
         FROM users WHERE username = ? COLLATE NOCASE`,
      )
      .bind(username)
      .first<SharedUserRow>();

    let passwordValid = false;
    if (row) {
      passwordValid = await verifyPassword(password, row.password_hash);
    } else {
      await runDummyPasswordCheck(password);
    }

    if (!row || !passwordValid) {
      await this.recordFailedLogin(userRateKey, this.maxUserFailures, nowMs);
      await this.recordFailedLogin(ipRateKey, this.maxIpFailures, nowMs);
      return {
        ok: false,
        status: 401,
        code: 'INVALID_CREDENTIALS',
        error: 'Invalid username or password.',
      };
    }

    await this.clearRateLimit(userRateKey);
    const sessionToken = await this.createSession(row.id);
    return {
      ok: true,
      data: {
        account: this.toIdentity(row),
        sessionToken,
      },
    };
  }

  /** Deletes only this session token's row (leaving any Night of the Ninja session intact). */
  async logout(sessionToken: string | null): Promise<void> {
    if (!sessionToken) return;
    const tokenHash = await sha256Hex(sessionToken);
    await this.db
      .prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .run();
  }

  async getSessionAccount(
    sessionToken: string | null,
  ): Promise<AccountIdentity | null> {
    if (!sessionToken) return null;
    const tokenHash = await sha256Hex(sessionToken);
    const nowMs = this.now();

    const row = await this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, s.expires_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        username: string;
        display_name: string;
        expires_at: number;
      }>();

    if (!row) return null;
    if (row.expires_at <= nowMs) {
      await this.db
        .prepare('DELETE FROM sessions WHERE token_hash = ?')
        .bind(tokenHash)
        .run();
      return null;
    }

    return this.toIdentity(row);
  }

  async updateDisplayName(
    userId: string,
    rawDisplayName: string,
  ): Promise<ServiceResult<AccountIdentity>> {
    const parsed = DisplayNameSchema.safeParse(rawDisplayName);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const existing = await this.db
      .prepare('SELECT id, username, display_name FROM users WHERE id = ?')
      .bind(userId)
      .first<Pick<SharedUserRow, 'id' | 'username' | 'display_name'>>();

    if (!existing) {
      return {
        ok: false,
        status: 404,
        code: 'USER_NOT_FOUND',
        error: 'Account not found.',
      };
    }

    await this.db
      .prepare('UPDATE users SET display_name = ? WHERE id = ?')
      .bind(parsed.data, userId)
      .run();

    return {
      ok: true,
      data: this.toIdentity({
        id: existing.id,
        username: existing.username,
        display_name: parsed.data,
      }),
    };
  }

  async getUserBasicInfo(userId: string): Promise<SharedUserBasicInfo | null> {
    const row = await this.db
      .prepare('SELECT id, display_name, created_at FROM users WHERE id = ?')
      .bind(userId)
      .first<PublicSharedUserRow>();
    if (!row) return null;
    return {
      id: row.id,
      displayName: row.display_name,
      createdAt: row.created_at,
    };
  }

  /**
   * Batch-fetches display names for cross-database reads (leaderboard / profiles)
   * using one `SELECT id, display_name FROM users WHERE id IN (...)` per page.
   */
  async getDisplayNamesByIds(
    userIds: readonly string[],
  ): Promise<Map<string, string>> {
    const unique = Array.from(new Set(userIds.filter((id) => id.length > 0)));
    const result = new Map<string, string>();
    if (unique.length === 0) return result;

    const placeholders = unique.map(() => '?').join(', ');
    const rows = await this.db
      .prepare(
        `SELECT id, display_name FROM users WHERE id IN (${placeholders})`,
      )
      .bind(...unique)
      .all<{ id: string; display_name: string }>();

    for (const row of rows.results ?? []) {
      result.set(row.id, row.display_name);
    }
    return result;
  }

  async adminResetPassword(
    caller: AccountIdentity | null,
    rawInput: unknown,
  ): Promise<ServiceResult<{ resetUserId: string }>> {
    if (!caller || !caller.isAdmin) {
      return {
        ok: false,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Only the configured admin account can reset passwords.',
      };
    }

    const parsed = AdminResetPasswordRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const { username, newPassword } = parsed.data;
    const target = await this.db
      .prepare('SELECT id, username FROM users WHERE username = ? COLLATE NOCASE')
      .bind(username)
      .first<{ id: string; username: string }>();

    if (!target) {
      return {
        ok: false,
        status: 404,
        code: 'USER_NOT_FOUND',
        error: 'Target account not found.',
      };
    }

    const nextHash = await hashPassword(newPassword);
    await this.db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .bind(nextHash, target.id)
      .run();

    // Invalidate all active sessions for the reset account and clear any lockout (matches NotN)
    await this.db
      .prepare('DELETE FROM sessions WHERE user_id = ?')
      .bind(target.id)
      .run();
    await this.clearRateLimit(`user:${target.username.toLowerCase()}`);

    return { ok: true, data: { resetUserId: target.id } };
  }
}
