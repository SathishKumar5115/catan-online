import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import type { AdminRoomInfo, ServerMessage } from '@catan/shared';
import type { D1LikeDatabase, D1LikeStatement } from '../accounts-service.js';
import { handleApiRequest, type ApiEnv } from '../api.js';
import { CatanProfileService } from '../catan-profile-service.js';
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
  return { prepare: (q) => makeStatement(q) };
}

function createTestDbs() {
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
    catanDb: wrapSqliteAsD1(catanRaw),
    catanRaw,
  };
}

function extractCookie(res: Response): string {
  const raw = res.headers.get('Set-Cookie') ?? '';
  return raw.split(';')[0] ?? '';
}

async function signup(
  env: ApiEnv,
  username: string,
  password: string,
  displayName: string,
): Promise<{ cookie: string; userId: string }> {
  const res = await handleApiRequest(
    new Request('https://catan.tabletop-game.workers.dev/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, displayName }),
    }),
    env,
  );
  expect(res?.status).toBe(201);
  const body = (await res!.json()) as { user: { id: string } };
  return { cookie: extractCookie(res!), userId: body.user.id };
}

describe('sandbox mode: API auth, room isolation, controls, and zero side effects', () => {
  it('refuses non-admin and guest POST /api/rooms { sandbox: true } with 403 SANDBOX_ADMIN_ONLY, allows admin, and hides sandbox from normal active-rooms', async () => {
    const { accountsDb, catanDb } = createTestDbs();
    const inited: Array<{
      code: string;
      init?: {
        sandbox?: boolean;
        ownerAccountId?: string | null;
      };
    }> = [];
    const env: ApiEnv = {
      ACCOUNTS: accountsDb,
      DB: catanDb,
      ADMIN_USERNAME: 'bossadmin',
      onInitRoom: async (code, init) => {
        inited.push({ code, init });
      },
    };

    const admin = await signup(env, 'bossadmin', 'secretpass123', 'Boss');
    const regular = await signup(env, 'aliceplayer', 'secretpass123', 'Alice');

    // 1. Unauthenticated guest -> 403 SANDBOX_ADMIN_ONLY
    const guestRes = await handleApiRequest(
      new Request('https://catan.tabletop-game.workers.dev/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sandbox: true }),
      }),
      env,
    );
    expect(guestRes?.status).toBe(403);
    const guestJson = (await guestRes!.json()) as { code: string };
    expect(guestJson.code).toBe('SANDBOX_ADMIN_ONLY');

    // 2. Non-admin account -> 403 SANDBOX_ADMIN_ONLY
    const regularRes = await handleApiRequest(
      new Request('https://catan.tabletop-game.workers.dev/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: regular.cookie,
        },
        body: JSON.stringify({ sandbox: true }),
      }),
      env,
    );
    expect(regularRes?.status).toBe(403);
    const regularJson = (await regularRes!.json()) as { code: string };
    expect(regularJson.code).toBe('SANDBOX_ADMIN_ONLY');

    // 3. Admin account -> 201 + sandbox init with ownerAccountId
    const adminRes = await handleApiRequest(
      new Request('https://catan.tabletop-game.workers.dev/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: admin.cookie,
        },
        body: JSON.stringify({ sandbox: true }),
      }),
      env,
    );
    expect(adminRes?.status).toBe(201);
    const adminJson = (await adminRes!.json()) as {
      roomCode: string;
      sandbox: boolean;
    };
    expect(adminJson.sandbox).toBe(true);
    expect(inited).toHaveLength(1);
    expect(inited[0]!.init?.sandbox).toBe(true);
    expect(inited[0]!.init?.ownerAccountId).toBe(admin.userId);

    // 4. Sandbox room does NOT show up in /api/rooms/active for admin or regular
    const activeAdmin = await handleApiRequest(
      new Request('https://catan.tabletop-game.workers.dev/api/rooms/active', {
        headers: { Cookie: admin.cookie },
      }),
      env,
    );
    expect(
      ((await activeAdmin!.json()) as { activeRoomCode: string | null })
        .activeRoomCode,
    ).toBeNull();

    // 5. Non-admin GET /api/rooms/:code does NOT expose the sandbox room
    const probeRes = await handleApiRequest(
      new Request(
        `https://catan.tabletop-game.workers.dev/api/rooms/${adminJson.roomCode}`,
        { headers: { Cookie: regular.cookie } },
      ),
      env,
    );
    expect(
      ((await probeRes!.json()) as { exists: boolean }).exists,
    ).toBe(false);

    // 6. Admin list /api/admin/rooms shows the sandbox room with `sandbox: true`
    const listRes = await handleApiRequest(
      new Request('https://catan.tabletop-game.workers.dev/api/admin/rooms', {
        headers: { Cookie: admin.cookie },
      }),
      env,
    );
    expect(listRes?.status).toBe(200);
    const listJson = (await listRes!.json()) as { rooms: AdminRoomInfo[] };
    const found = listJson.rooms.find((r) => r.roomCode === adminJson.roomCode);
    expect(found).toBeDefined();
    expect(found?.sandbox).toBe(true);
  });

  it('refuses non-owner connections to a sandbox room and refuses every SANDBOX_* message in normal rooms and from non-owners', async () => {
    const storage = new InMemoryDurableStorage();
    const sockets = new Set<MockSocket>();
    const host = new RoomHost({
      roomCode: 'SBX111',
      storage,
      getConnections: () => sockets,
      seed: 1234,
      requireCreated: true,
    });
    await host.markCreated({
      sandbox: true,
      ownerAccountId: 'acc-admin',
    });

    // Non-owner guest cannot connect at all (not even as spectator)
    const guest = new MockSocket('guest-1');
    sockets.add(guest);
    await host.onConnect(guest);
    expect(guest.closed).toBe(true);
    expect(guest.parsedMessages.some((m) => m.type === 'ERROR' && m.code === 'SANDBOX_PRIVATE' && m.error === 'This is a private test table')).toBe(true);
    expect(guest.parsedMessages.some((m) => m.type === 'SANDBOX_STATE')).toBe(false);

    // Another logged-in account cannot connect either
    const otherUser = new MockSocket('other-1');
    otherUser.setMeta({
      memberId: null,
      sessionToken: null,
      isSpectator: false,
      accountId: 'acc-other',
      accountDisplayName: 'Bob',
    });
    sockets.add(otherUser);
    await host.onConnect(otherUser);
    expect(otherUser.closed).toBe(true);
    expect(otherUser.parsedMessages.some((m) => m.type === 'ERROR' && m.code === 'SANDBOX_PRIVATE')).toBe(true);

    // Even if a non-owner tries to send a sandbox message directly, it is refused
    otherUser.parsedMessages.length = 0;
    await host.onMessage(
      otherUser,
      JSON.stringify({ type: 'SANDBOX_SET_SEE_ALL', enabled: true }),
    );
    expect(otherUser.parsedMessages.some((m) => m.type === 'ERROR' && m.code === 'SANDBOX_OWNER_ONLY')).toBe(true);
    expect(otherUser.parsedMessages.some((m) => m.type === 'SANDBOX_STATE')).toBe(false);

    // Normal room refuses EVERY sandbox message
    const normalStorage = new InMemoryDurableStorage();
    const normalSockets = new Set<MockSocket>();
    const normalHost = new RoomHost({
      roomCode: 'NRM111',
      storage: normalStorage,
      getConnections: () => normalSockets,
      seed: 5555,
    });
    const p1 = new MockSocket('p1');
    p1.setMeta({
      memberId: null,
      sessionToken: 'tok-p1-1234',
      isSpectator: false,
      accountId: 'acc-admin',
    });
    normalSockets.add(p1);
    await normalHost.onConnect(p1);
    await normalHost.onMessage(p1, JSON.stringify({ type: 'HELLO', sessionToken: 'tok-p1-1234' }));
    await normalHost.onMessage(p1, JSON.stringify({ type: 'JOIN', name: 'Boss', color: 'red' }));

    const sandboxPayloads = [
      { type: 'SANDBOX_ADD_DUMMY' },
      { type: 'SANDBOX_REMOVE_DUMMY', memberId: 'm1' },
      { type: 'SANDBOX_SET_KEEP_ORDER', keepLobbyOrder: true },
      { type: 'SANDBOX_SET_SEAT', seat: 0 },
      { type: 'SANDBOX_SET_SEE_ALL', enabled: true },
      { type: 'SANDBOX_GRANT', seat: 0, resource: 'brick', delta: 1 },
      { type: 'SANDBOX_GIVE_DEV_CARD', seat: 0, cardType: 'knight' },
      { type: 'SANDBOX_SET_NEXT_ROLL', dice: [3, 4] },
      { type: 'SANDBOX_MOVE_ROBBER', hexId: 'h0' },
      { type: 'SANDBOX_JUMP_TO', target: 'setupDone' },
      { type: 'SANDBOX_RESET', sameBoard: true },
    ];
    for (const payload of sandboxPayloads) {
      p1.parsedMessages.length = 0;
      await normalHost.onMessage(p1, JSON.stringify(payload));
      expect(
        p1.parsedMessages.some((m) => m.type === 'ERROR' && m.code === 'SANDBOX_ONLY'),
      ).toBe(true);
      expect(p1.parsedMessages.some((m) => m.type === 'SANDBOX_STATE')).toBe(false);
    }
  });

  it('lets the sandbox owner play every seat, keep lobby order, use multi-connection preview, toggle see-all, force rolls, reset same/new board, and writes ZERO D1 stats on gameOver', async () => {
    const { catanDb, catanRaw } = createTestDbs();
    const profiles = new CatanProfileService({ db: catanDb });
    const registry = new RoomRegistryService({ db: catanDb });

    let nowMs = 1_000_000;
    const storage = new InMemoryDurableStorage();
    const sockets = new Set<MockSocket>();
    const host = new RoomHost({
      roomCode: 'SBX222',
      storage,
      getConnections: () => sockets,
      now: () => nowMs,
      seed: 7777,
      requireCreated: true,
      onRegistrySync: (snap) => registry.syncRoomSnapshot(snap),
      onGameOver: async (commit) => {
        await profiles.recordMatch(commit);
      },
    });

    await host.markCreated({
      sandbox: true,
      ownerAccountId: 'acc-admin',
    });

    const ownerConn = new MockSocket('owner-main');
    ownerConn.setMeta({
      memberId: null,
      sessionToken: 'tok-owner-1111',
      isSpectator: false,
      accountId: 'acc-admin',
      accountDisplayName: 'Admin',
      accountPreferredColor: 'red',
    });
    sockets.add(ownerConn);
    await host.onConnect(ownerConn);
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'HELLO', sessionToken: 'tok-owner-1111' }),
    );

    // Defaults to turnTimer: null (Off) in sandbox rooms and auto-seats owner
    const lobbyInfo = host.getPublicRoomInfoForTest();
    expect(lobbyInfo.isSandbox).toBe(true);
    expect(lobbyInfo.settings.turnTimer).toBeNull();
    expect(lobbyInfo.members).toHaveLength(1);
    expect(lobbyInfo.members[0]!.name).toBe('Admin');

    // Add 3 dummy test players (Test 2, Test 3, Test 4) & keep lobby order
    for (let i = 0; i < 3; i++) {
      await host.onMessage(ownerConn, JSON.stringify({ type: 'SANDBOX_ADD_DUMMY' }));
    }
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'SANDBOX_SET_KEEP_ORDER', keepLobbyOrder: true }),
    );
    expect(host.getPublicRoomInfoForTest().members.map((m) => m.name)).toEqual([
      'Admin',
      'Test 2',
      'Test 3',
      'Test 4',
    ]);

    // Turn timer ON to verify dummy seats still never time out
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'UPDATE_SETTINGS', settings: { turnTimer: 60 } }),
    );
    await host.onMessage(ownerConn, JSON.stringify({ type: 'START' }));

    const gsAfterStart = host.getAuthoritativeState()!;
    expect(gsAfterStart.phase).toBe('setupSettlement');
    const firstBoardTokens = gsAfterStart.board.hexes.map((h) => h.token);

    // Open a second owner connection (simulating Device Preview iframe) -> must NOT kick ownerConn!
    const previewConn = new MockSocket('owner-preview');
    previewConn.setMeta({
      memberId: null,
      sessionToken: 'tok-owner-1111',
      isSpectator: false,
      accountId: 'acc-admin',
      accountDisplayName: 'Admin',
      accountPreferredColor: 'red',
    });
    sockets.add(previewConn);
    await host.onConnect(previewConn);
    await host.onMessage(
      previewConn,
      JSON.stringify({ type: 'HELLO', sessionToken: 'tok-owner-1111' }),
    );
    expect(ownerConn.closed).toBe(false);
    expect(previewConn.closed).toBe(false);

    // Preview connection switches to Seat 2 independently while ownerConn stays on Seat 0
    await host.onMessage(
      previewConn,
      JSON.stringify({ type: 'SANDBOX_SET_SEAT', seat: 2 }),
    );
    const previewState = [...previewConn.parsedMessages]
      .reverse()
      .find((m): m is Extract<ServerMessage, { type: 'STATE' }> => m.type === 'STATE');
    expect(previewState?.you.seat).toBe(2);

    // Jump to setupDone, enable See All, verify SANDBOX_STATE arrives ONLY on ownerConn (not previewConn where seeAll is off)
    previewConn.parsedMessages.length = 0;
    ownerConn.parsedMessages.length = 0;
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'SANDBOX_SET_SEE_ALL', enabled: true }),
    );
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'SANDBOX_JUMP_TO', target: 'setupDone' }),
    );
    expect(ownerConn.parsedMessages.some((m) => m.type === 'SANDBOX_STATE')).toBe(true);
    expect(previewConn.parsedMessages.some((m) => m.type === 'SANDBOX_STATE')).toBe(false);

    // Switch to Seat 1 (a dummy) and advance clock past 60s -> dummy never times out
    const activeNow = host.getAuthoritativeState()!.activeSeat;
    if (activeNow === 0) {
      // Force roll 7 or jump to a dummy's turn via force roll 6 + end turn
      await host.onMessage(
        ownerConn,
        JSON.stringify({ type: 'SANDBOX_SET_NEXT_ROLL', dice: [3, 3] }),
      );
      await host.onMessage(
        ownerConn,
        JSON.stringify({
          type: 'ACTION',
          action: {
            type: 'ROLL_DICE',
            stepId: host.getAuthoritativeState()!.stepId,
          },
        }),
      );
      expect(host.getAuthoritativeState()!.lastRoll).toEqual([3, 3]);
      await host.onMessage(
        ownerConn,
        JSON.stringify({
          type: 'ACTION',
          action: {
            type: 'END_TURN',
            stepId: host.getAuthoritativeState()!.stepId,
          },
        }),
      );
    }
    // Now Seat 1 (Test 2, dummy) is active -> advancing clock 5 minutes triggers no timeout
    expect(host.getAuthoritativeState()!.activeSeat).toBe(1);
    const stepBeforeAlarm = host.getAuthoritativeState()!.stepId;
    nowMs += 300_000;
    await host.onAlarm();
    expect(host.getAuthoritativeState()!.stepId).toBe(stepBeforeAlarm);

    // Reset same board -> identical hex tokens
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'SANDBOX_RESET', sameBoard: true }),
    );
    expect(
      host.getAuthoritativeState()!.board.hexes.map((h) => h.token),
    ).toEqual(firstBoardTokens);

    // Jump all the way to gameOver -> ZERO rows written to catan_matches / catan_player_stats!
    await host.onMessage(
      ownerConn,
      JSON.stringify({ type: 'SANDBOX_JUMP_TO', target: 'gameOver' }),
    );
    expect(host.getAuthoritativeState()!.phase).toBe('gameOver');
    const matchCount = catanRaw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_matches')
      .get() as { cnt: number };
    const statsCount = catanRaw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_player_stats')
      .get() as { cnt: number };
    expect(matchCount.cnt).toBe(0);
    expect(statsCount.cnt).toBe(0);
  });

  it('preserves exact normal room behaviour (default 60s timer, stats recorded on finish, zero sandbox fields)', async () => {
    const { catanDb, catanRaw } = createTestDbs();
    const profiles = new CatanProfileService({ db: catanDb });
    const storage = new InMemoryDurableStorage();
    const sockets = new Set<MockSocket>();

    const host = new RoomHost({
      roomCode: 'NRM333',
      storage,
      getConnections: () => sockets,
      seed: 9001,
      onGameOver: async (commit) => {
        await profiles.recordMatch(commit);
      },
    });

    const names = ['Ravi', 'Meena', 'Kiran'] as const;
    const colors = ['red', 'blue', 'orange'] as const;
    const conns: MockSocket[] = [];
    for (let i = 0; i < 3; i++) {
      const s = new MockSocket(`c-${i}`);
      s.setMeta({
        memberId: null,
        sessionToken: `tok-norm-${i}-xxxx`,
        isSpectator: false,
        accountId: `acc-${i}`,
      });
      sockets.add(s);
      conns.push(s);
      await host.onConnect(s);
      await host.onMessage(
        s,
        JSON.stringify({ type: 'HELLO', sessionToken: `tok-norm-${i}-xxxx` }),
      );
      await host.onMessage(
        s,
        JSON.stringify({ type: 'JOIN', name: names[i], color: colors[i] }),
      );
      await host.onMessage(
        s,
        JSON.stringify({ type: 'TOGGLE_READY', ready: true }),
      );
    }

    const roomInfo = host.getPublicRoomInfoForTest();
    expect(roomInfo.isSandbox).toBeUndefined();
    expect(roomInfo.settings.turnTimer).toBe(60);

    await host.onMessage(conns[0]!, JSON.stringify({ type: 'START' }));
    await host.fastForwardForTest({ target: 'gameOver', maxSteps: 3000 });
    expect(host.getAuthoritativeState()!.phase).toBe('gameOver');

    for (const c of conns) {
      expect(c.parsedMessages.some((m) => m.type === 'SANDBOX_STATE')).toBe(false);
    }
    const matchCount = catanRaw
      .prepare('SELECT COUNT(*) AS cnt FROM catan_matches')
      .get() as { cnt: number };
    expect(matchCount.cnt).toBe(1);
  });

  it('sends full step deadlineTotalMs starting at 100% for sandbox owner on every step while dummy seats have no deadline, and Jump To logs no timeout notices', async () => {
    let nowMs = 5_000_000;
    const storage = new InMemoryDurableStorage();
    const sockets = new Set<MockSocket>();
    const host = new RoomHost({
      roomCode: 'SBX333',
      storage,
      getConnections: () => sockets,
      now: () => nowMs,
      seed: 4242,
      requireCreated: true,
    });

    await host.markCreated({
      sandbox: true,
      ownerAccountId: 'acc-admin',
    });

    const owner = new MockSocket('owner-timer');
    owner.setMeta({
      memberId: null,
      sessionToken: 'tok-owner-timer',
      isSpectator: false,
      accountId: 'acc-admin',
      accountDisplayName: 'Admin',
      accountPreferredColor: 'red',
    });
    sockets.add(owner);
    await host.onConnect(owner);
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'HELLO', sessionToken: 'tok-owner-timer' }),
    );
    await host.onMessage(owner, JSON.stringify({ type: 'SANDBOX_ADD_DUMMY' }));
    await host.onMessage(owner, JSON.stringify({ type: 'SANDBOX_ADD_DUMMY' }));
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'SANDBOX_SET_KEEP_ORDER', keepLobbyOrder: true }),
    );
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'UPDATE_SETTINGS', settings: { turnTimer: 60 } }),
    );
    await host.onMessage(owner, JSON.stringify({ type: 'START' }));

    const latestState = () =>
      [...owner.parsedMessages]
        .reverse()
        .find(
          (m): m is Extract<ServerMessage, { type: 'STATE' }> =>
            m.type === 'STATE',
        )!;

    // Step 1: setupSettlement (2 * 60s = 120_000ms), full ring (remainingMs === totalMs)
    const s1 = latestState();
    expect(s1.view.phase).toBe('setupSettlement');
    expect(s1.deadline?.seats.map((d) => d.seat)).toEqual([0]);
    expect(s1.deadlineTotalMs).toBe(120_000);
    expect(s1.deadline?.seats[0]?.remainingMs).toBe(120_000);
    expect(s1.deadline?.seats[0]?.totalMs).toBe(120_000);

    // Place settlement -> setupRoad (60/2 = 30s + 1s build grace = 31_000ms), starts full!
    const setAct = s1.legal!.actions.find((a) => a.type === 'PLACE_SETTLEMENT')!;
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'ACTION', action: setAct }),
    );
    const s2 = latestState();
    expect(s2.view.phase).toBe('setupRoad');
    expect(s2.deadlineTotalMs).toBe(31_000);
    expect(s2.deadline?.seats[0]?.remainingMs).toBe(31_000);

    // Place road -> Seat 1 (dummy) active, so NO deadline is set for dummy seat
    const roadAct = s2.legal!.actions.find((a) => a.type === 'PLACE_ROAD')!;
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'ACTION', action: roadAct }),
    );
    const s3 = latestState();
    expect(s3.view.activeSeat).toBe(1);
    expect(s3.deadline).toBeNull();
    expect(s3.deadlineTotalMs).toBeNull();

    // Jump to setupDone -> Seat 0 beforeRoll (max(5, 60/12) = 5_000ms), starts full, ZERO timeout notices!
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'SANDBOX_JUMP_TO', target: 'setupDone' }),
    );
    const s4 = latestState();
    expect(s4.view.phase).toBe('beforeRoll');
    expect(s4.view.activeSeat).toBe(0);
    expect(s4.deadlineTotalMs).toBe(5_000);
    expect(s4.deadline?.seats[0]?.remainingMs).toBe(5_000);
    expect(
      s4.room.notices.some((n) => n.message.includes('timed out')),
    ).toBe(false);

    // Force a non-7 roll -> main phase (60s + animation grace), starts full!
    await host.onMessage(
      owner,
      JSON.stringify({ type: 'SANDBOX_SET_NEXT_ROLL', dice: [2, 3] }),
    );
    const s4b = latestState();
    await host.onMessage(
      owner,
      JSON.stringify({
        type: 'ACTION',
        action: { type: 'ROLL_DICE', stepId: s4b.view.stepId },
      }),
    );
    const s5 = latestState();
    expect(s5.view.phase).toBe('main');
    expect(s5.deadlineTotalMs).toBeGreaterThanOrEqual(62_000);
    expect(s5.deadline?.seats[0]?.remainingMs).toBe(s5.deadlineTotalMs);
  });
});
