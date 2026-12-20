import {
  AdminResetPasswordRequestSchema,
  LEADERBOARD_WIN_RATE_MIN_GAMES,
  LoginRequestSchema,
  SignupRequestSchema,
  UpdateProfileRequestSchema,
  totalResources,
  type AuthUser,
  type BoardLayout,
  type CatanPlayerCareerStats,
  type CatanRecentMatchSummary,
  type FiveSixRule,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type LeaderboardSort,
  type MyStatsResponse,
  type PlayerMatchStats,
  type PublicProfile,
  type ResourceMap,
  type SeatColor,
} from '@catan/shared';
import { SESSION_TTL_SECONDS } from './cookies.js';
import {
  generateDefaultDisplayName,
  generateMatchId,
  generateOpaqueToken,
  generateUserId,
  hashPassword,
  randomPreferredColor,
  runDummyPasswordCheck,
  sha256Hex,
  verifyPassword,
} from './password.js';

/**
 * Minimal subset of Cloudflare D1Database used by AccountsService and RoomRegistryService.
 * Matches `@cloudflare/workers-types` D1Database directly and can also be backed
 * by `node:sqlite` in automated unit tests.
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
  readonly db: D1LikeDatabase;
  readonly adminUsername?: string;
  readonly now?: () => number;
  readonly maxUserFailures?: number;
  readonly maxIpFailures?: number;
  readonly rateLimitWindowMs?: number;
}

export interface MatchSeatStatCommit {
  readonly seat: number;
  readonly accountId: string | null;
  readonly finalPoints: number;
  readonly victoryPointCards: number;
  readonly longestRoad: boolean;
  readonly largestArmy: boolean;
  readonly knightsPlayed: number;
  readonly stats: PlayerMatchStats;
}

export interface MatchRecordCommit {
  readonly playedAt: number;
  readonly seats: number;
  readonly layout: BoardLayout;
  readonly fiveSixRule: FiveSixRule;
  readonly winnerSeat: number;
  readonly turns: number;
  readonly durationMs: number;
  readonly players: readonly MatchSeatStatCommit[];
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

interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  display_name: string;
  preferred_color: string;
  created_at: number;
}

interface PublicUserRow {
  id: string;
  display_name: string;
  preferred_color: string;
  created_at: number;
}

interface CareerStatsRow {
  games_played: number;
  wins: number;
  total_points: number;
  longest_road_awards: number;
  largest_army_awards: number;
}

interface RecentMatchRow {
  match_id: string;
  played_at: number;
  seats: number;
  layout: string;
  five_six_rule: string;
  winner_seat: number;
  turns: number;
  duration_ms: number;
  seat: number;
  final_points: number;
  victory_point_cards: number;
  longest_road: number;
  largest_army: number;
  knights_played: number;
  resources_gained_json: string;
  cards_lost_discard: number;
  cards_lost_steal: number;
  roads_built: number;
  settlements_built: number;
  cities_built: number;
}

interface RateLimitRow {
  rate_key: string;
  attempts: number;
  window_start: number;
  locked_until: number;
}

interface LeaderboardRow {
  id: string;
  display_name: string;
  preferred_color: string;
  games_played: number;
  wins: number;
  total_points: number;
  longest_road_awards: number;
  largest_army_awards: number;
}

function computeWinRate(wins: number, gamesPlayed: number): number {
  if (gamesPlayed <= 0) return 0;
  return Math.round((wins / gamesPlayed) * 1000) / 10;
}

function emptyCareerStats(): CatanPlayerCareerStats {
  return {
    gamesPlayed: 0,
    wins: 0,
    winRate: 0,
    totalPoints: 0,
    longestRoadAwards: 0,
    largestArmyAwards: 0,
  };
}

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

  private toAuthUser(
    row: Pick<UserRow, 'id' | 'username' | 'display_name' | 'preferred_color'>,
  ): AuthUser {
    return {
      id: row.id,
      displayName: row.display_name,
      preferredColor: row.preferred_color as SeatColor,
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
  ): Promise<ServiceResult<{ user: AuthUser; sessionToken: string }>> {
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
    const preferredColor = randomPreferredColor();
    const nowMs = this.now();

    try {
      await this.db
        .prepare(
          `INSERT INTO users (id, username, password_hash, display_name, preferred_color, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          userId,
          username,
          passwordHash,
          finalDisplayName,
          preferredColor,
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

    await this.db
      .prepare('INSERT INTO catan_player_stats (user_id, updated_at) VALUES (?, ?)')
      .bind(userId, nowMs)
      .run();

    const sessionToken = await this.createSession(userId);
    const user = this.toAuthUser({
      id: userId,
      username,
      display_name: finalDisplayName,
      preferred_color: preferredColor,
    });

    return { ok: true, data: { user, sessionToken } };
  }

  async login(
    rawInput: unknown,
    clientIp: string,
  ): Promise<ServiceResult<{ user: AuthUser; sessionToken: string }>> {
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
        `SELECT id, username, password_hash, display_name, preferred_color, created_at
         FROM users WHERE username = ? COLLATE NOCASE`,
      )
      .bind(username)
      .first<UserRow>();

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
        user: this.toAuthUser(row),
        sessionToken,
      },
    };
  }

  async logout(sessionToken: string | null): Promise<void> {
    if (!sessionToken) return;
    const tokenHash = await sha256Hex(sessionToken);
    await this.db
      .prepare('DELETE FROM sessions WHERE token_hash = ?')
      .bind(tokenHash)
      .run();
  }

  async getSessionUser(sessionToken: string | null): Promise<AuthUser | null> {
    if (!sessionToken) return null;
    const tokenHash = await sha256Hex(sessionToken);
    const nowMs = this.now();

    const row = await this.db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.preferred_color, s.expires_at
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`,
      )
      .bind(tokenHash)
      .first<{
        id: string;
        username: string;
        display_name: string;
        preferred_color: string;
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

    return this.toAuthUser(row);
  }

  async updateProfile(
    userId: string,
    rawInput: unknown,
  ): Promise<ServiceResult<AuthUser>> {
    const parsed = UpdateProfileRequestSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: parsed.error.issues.map((i) => i.message).join(' '),
      };
    }

    const existing = await this.db
      .prepare(
        'SELECT id, username, display_name, preferred_color FROM users WHERE id = ?',
      )
      .bind(userId)
      .first<Pick<UserRow, 'id' | 'username' | 'display_name' | 'preferred_color'>>();

    if (!existing) {
      return {
        ok: false,
        status: 404,
        code: 'USER_NOT_FOUND',
        error: 'Account not found.',
      };
    }

    const nextDisplayName = parsed.data.displayName ?? existing.display_name;
    const nextColor = parsed.data.preferredColor ?? existing.preferred_color;

    await this.db
      .prepare(
        'UPDATE users SET display_name = ?, preferred_color = ? WHERE id = ?',
      )
      .bind(nextDisplayName, nextColor, userId)
      .run();

    return {
      ok: true,
      data: this.toAuthUser({
        id: existing.id,
        username: existing.username,
        display_name: nextDisplayName,
        preferred_color: nextColor,
      }),
    };
  }

  async getCareerStats(userId: string): Promise<CatanPlayerCareerStats> {
    const row = await this.db
      .prepare(
        `SELECT games_played, wins, total_points, longest_road_awards, largest_army_awards
         FROM catan_player_stats WHERE user_id = ?`,
      )
      .bind(userId)
      .first<CareerStatsRow>();

    if (!row) return emptyCareerStats();
    return {
      gamesPlayed: row.games_played,
      wins: row.wins,
      winRate: computeWinRate(row.wins, row.games_played),
      totalPoints: row.total_points,
      longestRoadAwards: row.longest_road_awards,
      largestArmyAwards: row.largest_army_awards,
    };
  }

  async getPublicProfile(profileId: string): Promise<PublicProfile | null> {
    const userRow = await this.db
      .prepare(
        'SELECT id, display_name, preferred_color, created_at FROM users WHERE id = ?',
      )
      .bind(profileId)
      .first<PublicUserRow>();

    if (!userRow) return null;

    const stats = await this.getCareerStats(profileId);
    return {
      id: userRow.id,
      displayName: userRow.display_name,
      preferredColor: userRow.preferred_color as SeatColor,
      createdAt: userRow.created_at,
      stats,
    };
  }

  async getMyStats(userId: string, limit = 20): Promise<MyStatsResponse> {
    const stats = await this.getCareerStats(userId);
    const clamped = Math.max(1, Math.min(50, Math.floor(limit)));
    const rows = await this.db
      .prepare(
        `SELECT m.id AS match_id, m.played_at, m.seats, m.layout, m.five_six_rule,
                m.winner_seat, m.turns, m.duration_ms,
                mp.seat, mp.final_points, mp.victory_point_cards, mp.longest_road,
                mp.largest_army, mp.knights_played, mp.resources_gained_json,
                mp.cards_lost_discard, mp.cards_lost_steal,
                mp.roads_built, mp.settlements_built, mp.cities_built
         FROM catan_match_players mp
         INNER JOIN catan_matches m ON m.id = mp.match_id
         WHERE mp.user_id = ?
         ORDER BY m.played_at DESC
         LIMIT ?`,
      )
      .bind(userId, clamped)
      .all<RecentMatchRow>();

    const recentMatches: CatanRecentMatchSummary[] = (rows.results ?? []).map(
      (r) => {
        let resourcesGained: Record<string, ResourceMap> = {};
        try {
          resourcesGained = JSON.parse(r.resources_gained_json) as Record<
            string,
            ResourceMap
          >;
        } catch {
          resourcesGained = {};
        }
        return {
          matchId: r.match_id,
          playedAt: r.played_at,
          seats: r.seats,
          layout: r.layout as BoardLayout,
          fiveSixRule: r.five_six_rule as FiveSixRule,
          winnerSeat: r.winner_seat,
          turns: r.turns,
          durationMs: r.duration_ms,
          mySeat: r.seat,
          won: r.seat === r.winner_seat,
          finalPoints: r.final_points,
          victoryPointCards: r.victory_point_cards,
          longestRoad: r.longest_road === 1,
          largestArmy: r.largest_army === 1,
          knightsPlayed: r.knights_played,
          resourcesGained,
          cardsLostDiscard: r.cards_lost_discard,
          cardsLostSteal: r.cards_lost_steal,
          roadsBuilt: r.roads_built,
          settlementsBuilt: r.settlements_built,
          citiesBuilt: r.cities_built,
        };
      },
    );

    return { stats, recentMatches };
  }

  async getLeaderboard(
    sort: LeaderboardSort = 'wins',
    limit = 50,
  ): Promise<LeaderboardResponse> {
    const clampedLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const minGames = sort === 'winRate' ? LEADERBOARD_WIN_RATE_MIN_GAMES : 1;

    const orderBy =
      sort === 'winRate'
        ? '(CAST(s.wins AS REAL) / s.games_played) DESC, s.wins DESC, s.games_played ASC'
        : 's.wins DESC, (CAST(s.wins AS REAL) / s.games_played) DESC, s.games_played ASC';

    const queryResult = await this.db
      .prepare(
        `SELECT u.id, u.display_name, u.preferred_color,
                s.games_played, s.wins, s.total_points,
                s.longest_road_awards, s.largest_army_awards
         FROM catan_player_stats s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.games_played >= ?
         ORDER BY ${orderBy}
         LIMIT ?`,
      )
      .bind(minGames, clampedLimit)
      .all<LeaderboardRow>();

    const entries: LeaderboardEntry[] = (queryResult.results ?? []).map((r) => ({
      profileId: r.id,
      displayName: r.display_name,
      preferredColor: r.preferred_color as SeatColor,
      gamesPlayed: r.games_played,
      wins: r.wins,
      winRate: computeWinRate(r.wins, r.games_played),
      totalPoints: r.total_points,
      longestRoadAwards: r.longest_road_awards,
      largestArmyAwards: r.largest_army_awards,
    }));

    return {
      sort,
      minGamesForWinRate: LEADERBOARD_WIN_RATE_MIN_GAMES,
      entries,
    };
  }

  async adminResetPassword(
    caller: AuthUser | null,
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

    await this.db
      .prepare('DELETE FROM sessions WHERE user_id = ?')
      .bind(target.id)
      .run();
    await this.clearRateLimit(`user:${target.username.toLowerCase()}`);

    return { ok: true, data: { resetUserId: target.id } };
  }

  /**
   * Persists a completed match and updates career stats for seated logged-in players.
   * Never stores hands, dev decks, or RNG seeds.
   */
  async recordMatch(commit: MatchRecordCommit): Promise<string | null> {
    const loggedInPlayers = commit.players.filter((p) => p.accountId !== null);
    if (loggedInPlayers.length === 0) return null;

    // Verify which logged-in accounts still exist in `users`
    const validAccountIds = new Set<string>();
    for (const p of loggedInPlayers) {
      const exists = await this.db
        .prepare('SELECT id FROM users WHERE id = ?')
        .bind(p.accountId)
        .first<{ id: string }>();
      if (exists) validAccountIds.add(exists.id);
    }
    if (validAccountIds.size === 0) return null;

    const matchId = generateMatchId();
    const nowMs = this.now();

    await this.db
      .prepare(
        `INSERT INTO catan_matches (
           id, played_at, seats, layout, five_six_rule, winner_seat, turns, duration_ms
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        matchId,
        commit.playedAt,
        commit.seats,
        commit.layout,
        commit.fiveSixRule,
        commit.winnerSeat,
        commit.turns,
        commit.durationMs,
      )
      .run();

    for (const p of commit.players) {
      const userId =
        p.accountId && validAccountIds.has(p.accountId) ? p.accountId : null;
      const discardLost = totalResources(p.stats.lostToDiscard);
      const stealLost = totalResources(p.stats.lostToSteal);

      await this.db
        .prepare(
          `INSERT INTO catan_match_players (
             match_id, seat, user_id, final_points, victory_point_cards,
             longest_road, largest_army, knights_played, resources_gained_json,
             cards_lost_discard, cards_lost_steal,
             roads_built, settlements_built, cities_built, dev_cards_bought
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          matchId,
          p.seat,
          userId,
          p.finalPoints,
          p.victoryPointCards,
          p.longestRoad ? 1 : 0,
          p.largestArmy ? 1 : 0,
          p.knightsPlayed,
          JSON.stringify(p.stats.gainedBySource),
          discardLost,
          stealLost,
          p.stats.piecesBuilt.roads,
          p.stats.piecesBuilt.settlements,
          p.stats.piecesBuilt.cities,
          p.stats.devCardsBought,
        )
        .run();

      if (userId) {
        const wonInc = p.seat === commit.winnerSeat ? 1 : 0;
        const lrInc = p.longestRoad ? 1 : 0;
        const laInc = p.largestArmy ? 1 : 0;
        await this.db
          .prepare(
            `INSERT INTO catan_player_stats (
               user_id, games_played, wins, total_points,
               longest_road_awards, largest_army_awards, updated_at
             )
             VALUES (?, 1, ?, ?, ?, ?, ?)
             ON CONFLICT(user_id) DO UPDATE SET
               games_played = games_played + 1,
               wins = wins + excluded.wins,
               total_points = total_points + excluded.total_points,
               longest_road_awards = longest_road_awards + excluded.longest_road_awards,
               largest_army_awards = largest_army_awards + excluded.largest_army_awards,
               updated_at = excluded.updated_at`,
          )
          .bind(userId, wonInc, p.finalPoints, lrInc, laInc, nowMs)
          .run();
      }
    }

    return matchId;
  }
}
