import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type {
  AdminRoomInfo,
  AuthUser,
  LeaderboardResponse,
  MyStatsResponse,
  RoomStatusResponse,
  SeatColor,
} from '@catan/shared';
import {
  AccountsService,
  type D1LikeDatabase,
  type D1LikeStatement,
} from '../accounts-service.js';
import { handleApiRequest, type ApiEnv } from '../api.js';
import { RoomHost } from '../room-host.js';
import { RoomRegistryService } from '../room-registry.js';
import { InMemoryDurableStorage, MockSocket } from './test-helpers.js';

const MIGRATION_1 = readFileSync(
  resolve(import.meta.dirname, '../../migrations/0001_accounts_and_stats.sql'),
  'utf8',
);
const MIGRATION_2 = readFileSync(
  resolve(import.meta.dirname, '../../migrations/0002_room_registry.sql'),
  'utf8',
);

function createTestD1(): { db: D1LikeDatabase; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(MIGRATION_1);
  raw.exec(MIGRATION_2);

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
    raw,
    db: {
      prepare(query: string) {
        return makeStatement(query);
      },
    },
  };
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

describe('D1 accounts, room registry, admin, and Catan match stats', () => {
  it('supports signup, login, rate limit, profile update, 6-char room creation, active-seat lock, and admin endpoints', async () => {
    const { db } = createTestD1();
    const env: ApiEnv = { DB: db, ADMIN_USERNAME: 'adminuser' };

    const signupAdmin = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: {
        username: 'adminuser',
        password: 'password1234',
        displayName: 'Healer',
      },
    });
    expect(signupAdmin.status).toBe(201);
    expect(signupAdmin.data.user.isAdmin).toBe(true);
    expect(signupAdmin.cookie).toContain('catan_session=');

    const signupP2 = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: {
        username: 'player2',
        password: 'password1234',
        displayName: 'Alex',
      },
    });
    expect(signupP2.status).toBe(201);
    expect(signupP2.data.user.isAdmin).toBe(false);

    // Profile update
    const updated = await apiJson<{ user: AuthUser }>(env, '/api/profile', {
      method: 'PATCH',
      cookie: signupP2.cookie,
      body: { displayName: 'Alex Catan', preferredColor: 'green' },
    });
    expect(updated.status).toBe(200);
    expect(updated.data.user.displayName).toBe('Alex Catan');
    expect(updated.data.user.preferredColor).toBe('green');

    // Rate limit after 5 failed logins
    for (let i = 0; i < 5; i++) {
      const bad = await apiJson(env, '/api/auth/login', {
        method: 'POST',
        body: { username: 'player2', password: 'wrongpassword' },
        ip: '10.0.0.1',
      });
      expect(bad.status).toBe(401);
    }
    const locked = await apiJson(env, '/api/auth/login', {
      method: 'POST',
      body: { username: 'player2', password: 'password1234' },
      ip: '10.0.0.1',
    });
    expect(locked.status).toBe(429);

    // Admin resets password -> clears lockout
    const reset = await apiJson(env, '/api/admin/reset-password', {
      method: 'POST',
      cookie: signupAdmin.cookie,
      body: { username: 'player2', newPassword: 'newpassword1234' },
    });
    expect(reset.status).toBe(200);

    // Non-admin rejected from admin routes
    const forbidden = await apiJson(env, '/api/admin/rooms', {
      cookie: signupP2.cookie,
    });
    expect(forbidden.status).toBe(401); // old session was invalidated by password reset!

    // Create 6-char room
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

    // Admin lists open rooms & closes room
    const adminRooms = await apiJson<{ rooms: AdminRoomInfo[] }>(
      env,
      '/api/admin/rooms',
      { cookie: signupAdmin.cookie },
    );
    expect(adminRooms.status).toBe(200);
    expect(adminRooms.data.rooms.some((r) => r.roomCode === created.data.roomCode)).toBe(
      true,
    );

    const closed = await apiJson(
      env,
      `/api/admin/rooms/${created.data.roomCode}/close`,
      { method: 'POST', cookie: signupAdmin.cookie },
    );
    expect(closed.status).toBe(200);
  });

  it('writes D1 stats rows once per finished game and writes NONE for host-ended games', async () => {
    const { db, raw } = createTestD1();
    const env: ApiEnv = { DB: db };
    const accounts = new AccountsService({ db });
    const registry = new RoomRegistryService({ db });

    // Create 2 logged-in users (3rd player will be a guest!)
    const u1 = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'catan_u1', password: 'password1234', displayName: 'Alice' },
    });
    const u2 = await apiJson<{ user: AuthUser }>(env, '/api/auth/signup', {
      method: 'POST',
      body: { username: 'catan_u2', password: 'password1234', displayName: 'Bob' },
    });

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
        await accounts.recordMatch(commit);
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
      await host.onMessage(s, JSON.stringify({ type: 'HELLO', sessionToken: token }));
      await host.onMessage(s, JSON.stringify({ type: 'JOIN', name, color }));
      await host.onMessage(s, JSON.stringify({ type: 'TOGGLE_READY', ready: true }));
      return s;
    };

    const s1 = await join('s1', 'Alice', 'red', 'tok_s1', u1.data.user.id);
    await join('s2', 'Bob', 'blue', 'tok_s2', u2.data.user.id);
    await join('s3', 'Guest', 'orange', 'tok_s3', null);

    // Active-seat lock blocks Alice from creating a second room while seated in STATSM
    const blocked = await apiJson(env, '/api/rooms', {
      method: 'POST',
      cookie: u1.cookie,
    });
    expect(blocked.status).toBe(409);

    // Start game 1 and END_GAME by host -> NO stats written!
    await host.onMessage(s1, JSON.stringify({ type: 'START' }));
    clock += 10_000;
    await host.onMessage(s1, JSON.stringify({ type: 'END_GAME' }));

    const matchesAfterHostEnd = raw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_matches')
      .get() as { cnt: number };
    expect(matchesAfterHostEnd.cnt).toBe(0);

    // Rematch and finish naturally via a 10-VP buy
    await host.onMessage(s1, JSON.stringify({ type: 'REMATCH' }));

    // Complete setup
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
        JSON.stringify({ type: 'ACTION', action: actor.latestLegal!.actions[0]! }),
      );
    }

    // Put seat 0 in main at 9 points + devCard cost + victoryPoint on top of deck
    const gs = host.getAuthoritativeState()!;
    const rawSnap = (await storage.get<Record<string, unknown>>('roomSnapshot'))!;
    rawSnap['gameState'] = {
      ...gs,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      devDeck: ['victoryPoint'],
      longestRoad: { holder: 0, length: 6 },
      largestArmy: { holder: 1, length: 3 },
      players: gs.players.map((p) => {
        if (p.seat === 0) {
          return {
            ...p,
            resources: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
            devCards: [
              { id: 'v1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v2', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v3', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v4', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v5', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
            ],
            publicPoints: 4,
            totalPoints: 9,
          };
        }
        return p;
      }),
    };
    await storage.put('roomSnapshot', rawSnap);

    // Reload cleanly from storage and reconnect sockets
    const host2 = new RoomHost({
      roomCode: 'STATSM',
      storage,
      getConnections: () =>
        Array.from(sockets.values()).filter((s) => !s.closed),
      now: () => clock,
      onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      onGameOver: async (commit) => {
        await accounts.recordMatch(commit);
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
        action: { type: 'BUY_DEV_CARD', stepId: host2.getAuthoritativeState()!.stepId },
      }),
    );

    expect(host2.getAuthoritativeState()!.phase).toBe('gameOver');
    expect(host2.getAuthoritativeState()!.winner).toBe(0);

    // Exactly 1 match row and 3 seat rows written!
    const matchCount = raw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_matches')
      .get() as { cnt: number };
    const playerRowCount = raw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_match_players')
      .get() as { cnt: number };
    expect(matchCount.cnt).toBe(1);
    expect(playerRowCount.cnt).toBe(3);

    // Triggering SYNC / alarm after GAME_OVER must NOT write a duplicate stats row
    await host2.onMessage(seat0Sock, JSON.stringify({ type: 'SYNC' }));
    const matchCountAfterSync = raw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_matches')
      .get() as { cnt: number };
    expect(matchCountAfterSync.cnt).toBe(1);

    // GET /api/me/stats and GET /api/leaderboard reflect the finished match
    const myStats1 = await apiJson<MyStatsResponse>(env, '/api/me/stats', {
      cookie: u1.cookie,
    });
    expect(myStats1.status).toBe(200);
    expect(myStats1.data.stats.gamesPlayed).toBe(1);
    expect(myStats1.data.recentMatches).toHaveLength(1);

    const lb = await apiJson<LeaderboardResponse>(env, '/api/leaderboard?sort=wins');
    expect(lb.status).toBe(200);
    expect(lb.data.entries).toHaveLength(2); // 2 logged-in users; guest excluded

    // Active-seat lock was released on GAME_OVER -> Alice can now create a new room!
    const newRoom = await apiJson<{ roomCode: string }>(env, '/api/rooms', {
      method: 'POST',
      cookie: u1.cookie,
    });
    expect(newRoom.status).toBe(201);
  });
});
