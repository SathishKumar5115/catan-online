import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  FORMER_PLAYER_NAME,
  SEAT_COLORS,
  type AdminRoomInfo,
  type AuthUser,
  type LeaderboardResponse,
  type MyStatsResponse,
  type RoomStatusResponse,
  type SeatColor,
} from '@catan/shared';
import type { D1LikeDatabase, D1LikeStatement } from '../accounts-service.js';
import { handleApiRequest, type ApiEnv } from '../api.js';
import { CatanProfileService } from '../catan-profile-service.js';
import { sha256Hex } from '../password.js';
import { RoomHost } from '../room-host.js';
import { RoomRegistryService } from '../room-registry.js';
import { InMemoryDurableStorage, MockSocket } from './test-helpers.js';

const NOTN_MIGRATION_1 = readFileSync(
  resolve(
    import.meta.dirname,
    '../../test-fixtures/notn-0001_accounts_and_stats.sql',
  ),
  'utf8',
);
const NOTN_MIGRATION_2 = readFileSync(
  resolve(
    import.meta.dirname,
    '../../test-fixtures/notn-0002_room_registry.sql',
  ),
  'utf8',
);
const NOTN_ACCOUNTS_FIXTURE = readFileSync(
  resolve(
    import.meta.dirname,
    '../../test-fixtures/notn-accounts-schema.sql',
  ),
  'utf8',
);
const CATAN_MIGRATION_1 = readFileSync(
  resolve(
    import.meta.dirname,
    '../../migrations/0001_catan_profiles_and_stats.sql',
  ),
  'utf8',
);
const CATAN_MIGRATION_2 = readFileSync(
  resolve(import.meta.dirname, '../../migrations/0002_room_registry.sql'),
  'utf8',
);

function wrapSqliteAsD1(raw: DatabaseSync): D1LikeDatabase {
  const makeStatement = (
    query: string,
    bound: unknown[] = [],
  ): D1LikeStatement => ({
    bind(...values: unknown[]) {
      return makeStatement(query, values);
    },
    async first<T = Record<string, unknown>>(): Promise<T | null> {
      const stmt = raw.prepare(query);
      const row = stmt.get(...(bound as SQLInputValue[]));
      return (row as T | undefined) ?? null;
    },
    async all<T = Record<string, unknown>>(): Promise<{ results: T[] }> {
      const stmt = raw.prepare(query);
      const rows = stmt.all(...(bound as SQLInputValue[]));
      return { results: rows as T[] };
    },
    async run(): Promise<unknown> {
      const stmt = raw.prepare(query);
      return stmt.run(...(bound as SQLInputValue[]));
    },
  });

  return {
    prepare(query: string) {
      return makeStatement(query);
    },
  };
}

function createDualTestD1(): {
  accountsDb: D1LikeDatabase;
  accountsRaw: DatabaseSync;
  catanDb: D1LikeDatabase;
  catanRaw: DatabaseSync;
} {
  const accountsRaw = new DatabaseSync(':memory:');
  accountsRaw.exec('PRAGMA foreign_keys = ON;');
  accountsRaw.exec(NOTN_MIGRATION_1);
  accountsRaw.exec(NOTN_MIGRATION_2);

  const catanRaw = new DatabaseSync(':memory:');
  catanRaw.exec('PRAGMA foreign_keys = ON;');
  catanRaw.exec(CATAN_MIGRATION_1);
  catanRaw.exec(CATAN_MIGRATION_2);

  return {
    accountsDb: wrapSqliteAsD1(accountsRaw),
    accountsRaw,
    catanDb: wrapSqliteAsD1(catanRaw),
    catanRaw,
  };
}

/**
 * Standalone fixture copy of Night of the Ninja's PBKDF2-SHA256 password hash/verify
 * (from night-of-the-ninja commit 322b137 `apps/server/src/password.ts`) for cross-game tests.
 */
async function notnHashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 },
    key,
    256,
  );
  const b64u = (bytes: Uint8Array) =>
    Buffer.from(bytes)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `pbkdf2_sha256$100000$${b64u(salt)}$${b64u(new Uint8Array(bits))}`;
}

async function notnVerifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = Number.parseInt(parts[1]!, 10);
  const fromB64u = (s: string) =>
    new Uint8Array(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
  const salt = fromB64u(parts[2]!);
  const expected = fromB64u(parts[3]!);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  const actual = new Uint8Array(bits);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i]! ^ expected[i]!;
  return diff === 0;
}

function extractCookieValue(setCookieHeader: string | null): string {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0] ?? '';
}

async function apiJson<T>(
  env: ApiEnv,
  path: string,
  options: {
    method?: string;
    body?: unknown;
    cookie?: string;
    sessionHeader?: string;
    ip?: string;
    now?: () => number;
  } = {},
): Promise<{ status: number; data: T; headers: Headers; cookie: string }> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  if (options.cookie) headers.set('Cookie', options.cookie);
  if (options.sessionHeader) headers.set('X-Session-Token', options.sessionHeader);
  if (options.ip) headers.set('CF-Connecting-IP', options.ip);

  const req = new Request(`http://127.0.0.1:8787${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res = await handleApiRequest(req, env, options.now);
  if (!res) throw new Error(`No handler for ${path}`);
  const data = (await res.json()) as T;
  return {
    status: res.status,
    data,
    headers: res.headers,
    cookie: extractCookieValue(res.headers.get('Set-Cookie')),
  };
}

describe('schema drift guard for shared NotN ACCOUNTS fixture', () => {
  it('verifies test-fixtures/notn-accounts-schema.sql contains every column Catan reads/writes with expected types and no preferred_color', () => {
    const raw = new DatabaseSync(':memory:');
    raw.exec(NOTN_ACCOUNTS_FIXTURE);

    const cols = (table: string) => {
      const rows = raw.prepare(`PRAGMA table_info(${table})`).all() as Array<{
        name: string;
        type: string;
      }>;
      return Object.fromEntries(rows.map((r) => [r.name, r.type.toUpperCase()]));
    };

    const usersCols = cols('users');
    expect(usersCols).toEqual({
      id: 'TEXT',
      username: 'TEXT',
      password_hash: 'TEXT',
      display_name: 'TEXT',
      avatar_standee: 'INTEGER',
      created_at: 'INTEGER',
    });
    expect(usersCols).not.toHaveProperty('preferred_color');

    expect(cols('sessions')).toEqual({
      token_hash: 'TEXT',
      user_id: 'TEXT',
      created_at: 'INTEGER',
      expires_at: 'INTEGER',
    });

    expect(cols('login_rate_limits')).toEqual({
      rate_key: 'TEXT',
      attempts: 'INTEGER',
      window_start: 'INTEGER',
      locked_until: 'INTEGER',
    });
  });
});

describe('shared ACCOUNTS + Catan DB safety, cross-game accounts, profiles, rate limits, and stats', () => {
  it('keeps NotN schema and NotN-only tables byte-for-byte unchanged across full Catan accounts, rooms, admin, and stats flows', async () => {
    const { accountsDb, accountsRaw, catanDb, catanRaw } = createDualTestD1();
    const env: ApiEnv = {
      ACCOUNTS: accountsDb,
      DB: catanDb,
      ADMIN_USERNAME: 'adminuser',
    };

    // 1. Seed NotN user + NotN session + ALL NotN-only tables (`player_stats`, `player_card_stats`, `active_rooms`, `active_room_members`)
    const notnHash = await notnHashPassword('notnSecret99');
    accountsRaw
      .prepare(
        `INSERT INTO users (id, username, password_hash, display_name, avatar_standee, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('usr_notn_existing', 'ninjaplayer', notnHash, 'Kage', 7, 1_700_000_000_000);

    const notnSessionHash = await sha256Hex('notn_session_token_keep_me');
    accountsRaw
      .prepare(
        `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(
        notnSessionHash,
        'usr_notn_existing',
        1_700_000_000_000,
        Date.now() + 86_400_000,
      );

    accountsRaw
      .prepare(
        `INSERT INTO player_stats (user_id, games_played, wins, rounds_played, rounds_survived, kills, lotus_rounds, lotus_wins, crane_rounds, crane_wins, ronin_rounds, ronin_wins, updated_at)
         VALUES ('usr_notn_existing', 12, 7, 40, 31, 9, 20, 11, 15, 8, 5, 2, 1700000100000)`,
      )
      .run();
    accountsRaw
      .prepare(
        `INSERT INTO player_card_stats (user_id, card_kind, play_count)
         VALUES ('usr_notn_existing', 'BLIND_ASSASSIN', 14)`,
      )
      .run();
    accountsRaw
      .prepare(
        `INSERT INTO active_rooms (room_code, status, phase, round_number, players_json, player_count, created_at, last_activity_at)
         VALUES ('ABCD', 'IN_PROGRESS', 'NIGHT', 2, '[{"name":"Kage","connected":true,"isHost":true}]', 1, 1700000000000, 1700000200000)`,
      )
      .run();
    accountsRaw
      .prepare(
        `INSERT INTO active_room_members (member_key, room_code, player_id, updated_at)
         VALUES ('acc:usr_notn_existing', 'ABCD', 'p1', 1700000200000)`,
      )
      .run();

    // Snapshot NotN schema and NotN-only table contents BEFORE running Catan flows
    const snapshotNotnProtected = () =>
      JSON.stringify({
        schema: accountsRaw
          .prepare(
            'SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name',
          )
          .all(),
        player_stats: accountsRaw
          .prepare('SELECT * FROM player_stats ORDER BY user_id')
          .all(),
        player_card_stats: accountsRaw
          .prepare(
            'SELECT * FROM player_card_stats ORDER BY user_id, card_kind',
          )
          .all(),
        active_rooms: accountsRaw
          .prepare('SELECT * FROM active_rooms ORDER BY room_code')
          .all(),
        active_room_members: accountsRaw
          .prepare('SELECT * FROM active_room_members ORDER BY member_key')
          .all(),
      });
    const beforeSnapshot = snapshotNotnProtected();

    // 2. Cross-game login: existing NotN account signs into Catan!
    const notnLogin = await apiJson<{ user: AuthUser }>(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'ninjaplayer', password: 'notnSecret99' },
    });
    expect(notnLogin.status).toBe(200);
    expect(notnLogin.data.user.id).toBe('usr_notn_existing');
    expect(notnLogin.data.user.displayName).toBe('Kage');
    expect(SEAT_COLORS).toContain(notnLogin.data.user.preferredColor);
    expect(notnLogin.cookie).toContain('catan_session=');

    // Logging out of Catan deletes ONLY Catan's session row; NotN's session remains intact!
    await apiJson(env, '/api/auth/logout', {
      method: 'POST',
      cookie: notnLogin.cookie,
    });
    const notnSessionStillThere = accountsRaw
      .prepare('SELECT token_hash FROM sessions WHERE token_hash = ?')
      .get(notnSessionHash);
    expect(notnSessionStillThere).toBeTruthy();

    // 3. Cross-game signup: new Catan user is readable by NotN with avatar_standee 1..11 and NotN-verifiable hash
    const signupAdmin = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: {
        username: 'adminuser',
        password: 'adminPassword123',
        displayName: 'Healer',
      },
    });
    expect(signupAdmin.status).toBe(201);
    expect(signupAdmin.data.user.isAdmin).toBe(true);

    const signupCatan = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: {
        username: 'catanfriend',
        password: 'catanPassword99',
        displayName: 'Alex',
      },
    });
    expect(signupCatan.status).toBe(201);

    // Query ACCOUNTS.users using NotN's exact user query
    const notnRow = accountsRaw
      .prepare(
        `SELECT id, username, password_hash, display_name, avatar_standee, created_at
         FROM users WHERE username = ? COLLATE NOCASE`,
      )
      .get('catanfriend') as {
      id: string;
      username: string;
      password_hash: string;
      display_name: string;
      avatar_standee: number;
      created_at: number;
    };
    expect(notnRow).toBeTruthy();
    expect(notnRow.display_name).toBe('Alex');
    expect(Number.isInteger(notnRow.avatar_standee)).toBe(true);
    expect(notnRow.avatar_standee).toBeGreaterThanOrEqual(1);
    expect(notnRow.avatar_standee).toBeLessThanOrEqual(11);
    expect(await notnVerifyPassword('catanPassword99', notnRow.password_hash)).toBe(
      true,
    );

    // 4. Profiles: colour preference stored ONLY in Catan's DB (`catan_profiles`); displayName shared in `ACCOUNTS.users`
    const patchRes = await apiJson<{ user: AuthUser }>(env, '/api/profile', {
      method: 'PATCH',
      cookie: signupCatan.cookie,
      body: { displayName: 'Alex Shared', preferredColor: 'green' },
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.data.user.displayName).toBe('Alex Shared');
    expect(patchRes.data.user.preferredColor).toBe('green');

    const catanProfileRow = catanRaw
      .prepare('SELECT preferred_color FROM catan_profiles WHERE user_id = ?')
      .get(signupCatan.data.user.id) as { preferred_color: string };
    expect(catanProfileRow.preferred_color).toBe('green');

    const updatedSharedName = accountsRaw
      .prepare('SELECT display_name FROM users WHERE id = ?')
      .get(signupCatan.data.user.id) as { display_name: string };
    expect(updatedSharedName.display_name).toBe('Alex Shared');

    // 5. Shared rate limits: 5 failed Catan logins lock `user:catanfriend` in ACCOUNTS; clearing unlocks Catan
    for (let i = 0; i < 5; i++) {
      const bad = await apiJson(env, '/api/auth/login', {
        method: 'POST',
        body: { username: 'catanfriend', password: 'wrongpassword' },
        ip: '10.0.0.5',
      });
      expect(bad.status).toBe(401);
    }
    const locked = await apiJson(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'catanfriend', password: 'catanPassword99' },
      ip: '10.0.0.5',
    });
    expect(locked.status).toBe(429);

    // Clear `user:catanfriend` as NotN's admin reset does -> Catan immediately unlocks!
    accountsRaw
      .prepare('DELETE FROM login_rate_limits WHERE rate_key = ?')
      .run('user:catanfriend');
    const unlocked = await apiJson<{ user: AuthUser }>(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'catanfriend', password: 'catanPassword99' },
      ip: '10.0.0.5',
    });
    expect(unlocked.status).toBe(200);

    // 6. Catan rooms & admin live strictly in Catan's DB (`active_rooms`), never touching NotN's `active_rooms`
    const created = await apiJson<{ roomCode: string }>(env, '/api/rooms', {
      method: 'POST',
      cookie: signupAdmin.cookie,
    });
    expect(created.status).toBe(201);
    expect(created.data.roomCode).toMatch(/^[A-Z]{6}$/);

    const status = await apiJson<RoomStatusResponse>(
      env,
      `/api/rooms/${created.data.roomCode}`,
    );
    expect(status.data.exists).toBe(true);
    expect(status.data.maxPlayers).toBe(6);

    const adminRooms = await apiJson<{ rooms: AdminRoomInfo[] }>(
      env,
      '/api/admin/rooms',
      { cookie: signupAdmin.cookie },
    );
    expect(adminRooms.status).toBe(200);
    expect(
      adminRooms.data.rooms.some((r) => r.roomCode === created.data.roomCode),
    ).toBe(true);
    // Must NOT see NotN's room 'ABCD'!
    expect(adminRooms.data.rooms.some((r) => r.roomCode === 'ABCD')).toBe(false);

    await apiJson(env, `/api/admin/rooms/${created.data.roomCode}/close`, {
      method: 'POST',
      cookie: signupAdmin.cookie,
    });

    // 7. Full game stats in Catan DB: none for host-ended, once per finished game, "Former player" fallback on leaderboard
    const profiles = new CatanProfileService({ db: catanDb });
    const registry = new RoomRegistryService({ db: catanDb });
    const storage = new InMemoryDurableStorage();
    const sockets = new Map<string, MockSocket>();
    let clock = 500_000;

    const host = new RoomHost({
      roomCode: 'STATSM',
      storage,
      getConnections: () =>
        Array.from(sockets.values()).filter((s) => !s.closed),
      now: () => clock,
      seed: 999,
      onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      onGameOver: async (commit) => {
        await profiles.recordMatch(commit);
      },
    });

    const join = async (
      id: string,
      name: string,
      color: SeatColor,
      token: string,
      accountId: string | null,
    ) => {
      const s = new MockSocket(id);
      s.setMeta({
        memberId: null,
        sessionToken: null,
        isSpectator: false,
        accountId,
      });
      sockets.set(id, s);
      await host.onConnect(s);
      await host.onMessage(
        s,
        JSON.stringify({ type: 'HELLO', sessionToken: token }),
      );
      await host.onMessage(s, JSON.stringify({ type: 'JOIN', name, color }));
      await host.onMessage(
        s,
        JSON.stringify({ type: 'TOGGLE_READY', ready: true }),
      );
      return s;
    };

    const s1 = await join('s1', 'Healer', 'red', 'tok_s1', signupAdmin.data.user.id);
    await join('s2', 'Alex Shared', 'blue', 'tok_s2', signupCatan.data.user.id);
    await join('s3', 'Guest', 'orange', 'tok_s3', null);

    // Host-ended game writes NO stats
    await host.onMessage(s1, JSON.stringify({ type: 'START' }));
    clock += 10_000;
    await host.onMessage(s1, JSON.stringify({ type: 'END_GAME' }));
    expect(
      (catanRaw.prepare('SELECT COUNT(*) AS cnt FROM catan_matches').get() as { cnt: number }).cnt,
    ).toBe(0);

    // Rematch and finish naturally via 10th VP buy
    await host.onMessage(s1, JSON.stringify({ type: 'REMATCH' }));
    while (
      host.getAuthoritativeState()!.phase === 'setupSettlement' ||
      host.getAuthoritativeState()!.phase === 'setupRoad'
    ) {
      const seat = host.getAuthoritativeState()!.activeSeat;
      const actor = Array.from(sockets.values()).find(
        (s) => s.latestYou?.seat === seat,
      )!;
      await host.onMessage(
        actor,
        JSON.stringify({
          type: 'ACTION',
          action: actor.latestLegal!.actions[0]!,
        }),
      );
    }

    const gs = host.getAuthoritativeState()!;
    const rawSnap = (await storage.get<Record<string, unknown>>(
      'roomSnapshot',
    ))!;
    rawSnap['gameState'] = {
      ...gs,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      devDeck: ['victoryPoint'],
      longestRoad: { holder: 0, length: 6 },
      largestArmy: { holder: 1, length: 3 },
      players: gs.players.map((p) =>
        p.seat === 0
          ? {
              ...p,
              resources: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
              devCards: Array.from({ length: 5 }, (_, idx) => ({
                id: `v${idx}`,
                type: 'victoryPoint' as const,
                boughtTurn: 1,
                boughtEpoch: 0,
              })),
              publicPoints: 4,
              totalPoints: 9,
            }
          : p,
      ),
    };
    await storage.put('roomSnapshot', rawSnap);

    const host2 = new RoomHost({
      roomCode: 'STATSM',
      storage,
      getConnections: () =>
        Array.from(sockets.values()).filter((s) => !s.closed),
      now: () => clock,
      onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      onGameOver: async (commit) => {
        await profiles.recordMatch(commit);
      },
    });
    await host2.ensureLoaded();
    clock += 60_000;

    const seat0Sock = Array.from(sockets.values()).find(
      (s) => s.latestYou?.seat === 0,
    )!;
    await host2.onMessage(
      seat0Sock,
      JSON.stringify({
        type: 'ACTION',
        action: {
          type: 'BUY_DEV_CARD',
          stepId: host2.getAuthoritativeState()!.stepId,
        },
      }),
    );

    expect(host2.getAuthoritativeState()!.phase).toBe('gameOver');
    expect(
      (catanRaw.prepare('SELECT COUNT(*) AS cnt FROM catan_matches').get() as { cnt: number }).cnt,
    ).toBe(1);
    expect(
      (
        catanRaw
          .prepare('SELECT COUNT(*) AS cnt FROM catan_match_players')
          .get() as { cnt: number }
      ).cnt,
    ).toBe(3);

    // display_name_at_game is populated for every seat
    const savedNames = catanRaw
      .prepare('SELECT display_name_at_game FROM catan_match_players ORDER BY seat')
      .all() as Array<{ display_name_at_game: string }>;
    expect(savedNames.every((r) => r.display_name_at_game.length > 0)).toBe(true);

    // Post-game SYNC does not duplicate stats
    await host2.onMessage(seat0Sock, JSON.stringify({ type: 'SYNC' }));
    expect(
      (catanRaw.prepare('SELECT COUNT(*) AS cnt FROM catan_matches').get() as { cnt: number }).cnt,
    ).toBe(1);

    // Insert a stats row in Catan DB for a user_id missing from ACCOUNTS.users -> leaderboard shows "Former player"
    catanRaw
      .prepare(
        `INSERT INTO catan_player_stats (user_id, games_played, wins, total_points, longest_road_awards, largest_army_awards, updated_at)
         VALUES ('usr_deleted_elsewhere', 3, 2, 27, 1, 1, 1700000500000)`,
      )
      .run();

    const lb = await apiJson<LeaderboardResponse>(
      env,
      '/api/leaderboard?sort=wins',
    );
    expect(lb.status).toBe(200);
    const former = lb.data.entries.find(
      (e) => e.profileId === 'usr_deleted_elsewhere',
    );
    expect(former).toBeDefined();
    expect(former!.displayName).toBe(FORMER_PLAYER_NAME);

    const myStats = await apiJson<MyStatsResponse>(env, '/api/me/stats', {
      cookie: signupAdmin.cookie,
    });
    expect(myStats.status).toBe(200);
    expect(myStats.data.stats.gamesPlayed).toBe(1);
    expect(myStats.data.recentMatches).toHaveLength(1);

    // 8. ASSERT NotN schema AND all NotN-only tables are BYTE-FOR-BYTE UNCHANGED!
    expect(snapshotNotnProtected()).toBe(beforeSnapshot);
  });

  it('allows guest room creation, auth/me null, and leaderboard cleanly when ACCOUNTS binding is absent', async () => {
    const { catanDb } = createDualTestD1();
    const guestOnlyEnv: ApiEnv = { DB: catanDb };

    const me = await apiJson<{ user: AuthUser | null }>(
      guestOnlyEnv,
      '/api/auth/me',
    );
    expect(me.status).toBe(200);
    expect(me.data.user).toBeNull();

    const room = await apiJson<{ roomCode: string }>(
      guestOnlyEnv,
      '/api/rooms',
      { method: 'POST' },
    );
    expect(room.status).toBe(201);
    expect(room.data.roomCode).toMatch(/^[A-Z]{6}$/);

    const lb = await apiJson<LeaderboardResponse>(
      guestOnlyEnv,
      '/api/leaderboard',
    );
    expect(lb.status).toBe(200);
    expect(lb.data.entries).toEqual([]);
  });
});
