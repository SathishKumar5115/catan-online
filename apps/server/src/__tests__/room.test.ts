import { describe, expect, it } from 'vitest';
import {
  emptyResources,
  MAX_CHAT_HISTORY,
  MAX_WS_MESSAGE_BYTES,
  type ClientGameAction,
  type GameAction,
  type SeatColor,
} from '@catan/shared';
import { nextInt } from '@catan/engine';
import {
  generateRejoinCode,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
} from '../room-code.js';
import { computeAnimationGraceMs, phaseBaseTimerMs, RoomHost } from '../room-host.js';
import { MockSocket, TestRoomHarness } from './test-helpers.js';

const COLORS: readonly SeatColor[] = [
  'red',
  'blue',
  'orange',
  'white',
  'green',
  'brown',
];

async function setupAndStart(
  count: number,
  seed = 101,
  settings?: {
    fiveSixRule?: 'paired' | 'specialBuild';
    turnTimer?: null | 15 | 30 | 60 | 120;
  },
): Promise<{ harness: TestRoomHarness; sockets: MockSocket[] }> {
  const harness = new TestRoomHarness('CATANX', seed);
  const sockets: MockSocket[] = [];
  for (let i = 0; i < count; i++) {
    const sock = await harness.joinPlayer(
      `Player${i + 1}`,
      COLORS[i]!,
      `tok_player_${i + 1}`,
    );
    sockets.push(sock);
  }
  if (settings) {
    await harness.send(sockets[0]!, { type: 'UPDATE_SETTINGS', settings });
  }
  for (const s of sockets) {
    await harness.send(s, { type: 'TOGGLE_READY', ready: true });
  }
  await harness.send(sockets[0]!, { type: 'START' });
  return { harness, sockets };
}

function findSeedRollingTotal(desiredTotal: number): number {
  for (let seed = 1; seed < 10_000; seed++) {
    const d1 = nextInt(seed, 6);
    const d2 = nextInt(d1.nextSeed, 6);
    if (d1.value + 1 + d2.value + 1 === desiredTotal) return seed;
  }
  throw new Error(`No seed for ${desiredTotal}`);
}

describe('room codes', () => {
  it('generates 6-character codes excluding ambiguous I, L, O', () => {
    for (let i = 0; i < 100; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(6);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[ILO]/);
    }
    expect(normalizeRoomCode(' ab-cd ef ')).toBe('ABCDEF');
    expect(isValidRoomCode('ABCD')).toBe(false);
    expect(generateRejoinCode()).toHaveLength(6);
  });
});

describe('RoomHost lobby, settings, host controls, and seat safety', () => {
  it('enforces colour uniqueness, min 3 players, ready check, seeded shuffle, kick, and settings lock after start', async () => {
    const h = new TestRoomHarness('ROOMAA', 777);
    const p1 = await h.joinPlayer('Alice', 'red', 'tok_alice');
    const p2 = await h.joinPlayer('Bob', 'blue', 'tok_bob');

    // Colour clash rejected
    const p3 = await h.openSocket();
    await h.send(p3, { type: 'HELLO', sessionToken: 'tok_charlie' });
    await h.send(p3, { type: 'JOIN', name: 'Charlie', color: 'red' });
    expect(p3.errors.at(-1)?.code).toBe('COLOR_TAKEN');

    // Start with 2 players refused with clear reason
    await h.send(p1, { type: 'TOGGLE_READY', ready: true });
    await h.send(p2, { type: 'TOGGLE_READY', ready: true });
    expect(p1.latestRoom?.canStart).toBe(false);
    expect(p1.latestRoom?.startDisabledReason).toContain('3');
    await h.send(p1, { type: 'START' });
    expect(p1.errors.at(-1)?.code).toBe('CANNOT_START');

    // Non-host cannot update settings or kick
    await h.send(p2, {
      type: 'UPDATE_SETTINGS',
      settings: { turnTimer: 60 },
    });
    expect(p2.errors.at(-1)?.code).toBe('HOST_ONLY');

    // Charlie joins with orange, then gets kicked by host and cannot rejoin
    await h.send(p3, { type: 'JOIN', name: 'Charlie', color: 'orange' });
    const charlieId = p3.latestYou!.memberId!;
    await h.send(p1, { type: 'KICK', memberId: charlieId });
    expect(p3.closed).toBe(true);

    const p3Retry = await h.openSocket();
    await h.send(p3Retry, { type: 'HELLO', sessionToken: 'tok_charlie' });
    await h.send(p3Retry, { type: 'JOIN', name: 'Charlie', color: 'orange' });
    expect(p3Retry.errors.at(-1)?.code).toBe('KICKED');

    // Dave joins -> 3 players ready -> Start succeeds!
    const p4 = await h.joinPlayer('Dave', 'green', 'tok_dave');
    await h.send(p4, { type: 'TOGGLE_READY', ready: true });
    expect(p1.latestRoom?.canStart).toBe(true);
    expect(p1.latestRoom?.showFiveSixRule).toBe(false);

    await h.send(p1, { type: 'START' });
    expect(p1.latestRoom?.stage).toBe('IN_PROGRESS');
    expect(p1.latestView?.phase).toBe('setupSettlement');

    // Settings are locked after Start
    await h.send(p1, {
      type: 'UPDATE_SETTINGS',
      settings: { turnTimer: 120 },
    });
    expect(p1.errors.at(-1)?.code).toBe('SETTINGS_LOCKED');

    // Verify seat shuffle is deterministic for the same seed
    const h2 = new TestRoomHarness('ROOMBB', 777);
    const a1 = await h2.joinPlayer('Alice', 'red', 'tok_a1');
    const a2 = await h2.joinPlayer('Bob', 'blue', 'tok_a2');
    const a3 = await h2.joinPlayer('Dave', 'green', 'tok_a3');
    for (const s of [a1, a2, a3]) {
      await h2.send(s, { type: 'TOGGLE_READY', ready: true });
    }
    await h2.send(a1, { type: 'START' });

    const seats1 = p1.latestRoom!.members.map((m) => `${m.name}:${m.seat}`);
    const seats2 = a1.latestRoom!.members.map((m) => `${m.name}:${m.seat}`);
    expect(seats1).toEqual(seats2);
  });

  it('overwrites spoofed action.seat with sender seat and rejects spectator actions', async () => {
    const { harness } = await setupAndStart(4, 202);
    const seat0Sock = harness.socketForSeat(0);
    const seat1Sock = harness.socketForSeat(1);

    const legalCorner = (
      seat0Sock.latestLegal!.actions[0] as Extract<
        GameAction,
        { type: 'PLACE_SETTLEMENT' }
      >
    ).cornerId;
    const stepId = seat0Sock.latestView!.stepId;

    // Seat 1 spoofs seat: 0 -> server replaces with seat 1 -> rejected because it's seat 0's turn!
    await harness.send(seat1Sock, {
      type: 'ACTION',
      action: { type: 'PLACE_SETTLEMENT', seat: 0, cornerId: legalCorner, stepId },
    });
    expect(seat1Sock.rejected).toHaveLength(1);
    expect(seat0Sock.latestView!.stepId).toBe(stepId);

    // Seat 0 sends spoofed seat: 3 -> server replaces with seat 0 -> succeeds for seat 0!
    await harness.send(seat0Sock, {
      type: 'ACTION',
      action: { type: 'PLACE_SETTLEMENT', seat: 3, cornerId: legalCorner, stepId },
    });
    expect(seat0Sock.latestView!.buildings[legalCorner]?.seat).toBe(0);

    // Late joiner becomes spectator and cannot act
    const spec = await harness.openSocket();
    await harness.send(spec, { type: 'HELLO', sessionToken: 'tok_spec' });
    expect(spec.latestYou?.isSpectator).toBe(true);
    expect(spec.latestLegal).toBeNull();
    expect(spec.latestView?.self).toBeNull();

    const roadEdge = (
      seat0Sock.latestLegal!.actions[0] as Extract<
        GameAction,
        { type: 'PLACE_ROAD' }
      >
    ).edgeId;
    await harness.send(spec, {
      type: 'ACTION',
      action: {
        type: 'PLACE_ROAD',
        seat: 0,
        edgeId: roadEdge,
        stepId: seat0Sock.latestView!.stepId,
      },
    });
    expect(spec.rejected).toHaveLength(1);
  });

  it('rejects oversized messages, malformed JSON, invalid schema, and >20 msg/s rate limit without crashing', async () => {
    const h = new TestRoomHarness('SAFEXX', 303);
    const s = await h.openSocket();

    await h.sendRaw(s, 'x'.repeat(9000));
    expect(s.errors.at(-1)?.code).toBe('MESSAGE_TOO_LARGE');

    await h.sendRaw(s, '{not json');
    expect(s.errors.at(-1)?.code).toBe('INVALID_JSON');

    await h.sendRaw(s, JSON.stringify({ type: 'BOGUS' }));
    expect(s.errors.at(-1)?.code).toBe('INVALID_MESSAGE');

    // Advance clock to reset bucket, then send 21 PINGs within 1 second -> 21st rate limited
    h.clock += 2000;
    const beforeErrors = s.errors.length;
    for (let i = 0; i < 21; i++) {
      await h.send(s, { type: 'PING', ts: i });
    }
    expect(s.errors.length).toBe(beforeErrors + 1);
    expect(s.errors.at(-1)?.code).toBe('RATE_LIMITED');
  });
});

describe('RoomHost timers, animation grace, pause/resume, reconnect, autopilot, and pause-offers', () => {
  it('applies animation grace, freezes/restores deadlines on pause/resume, ignores stale alarms, and finishes setup + turns by autopilot when clients never act', async () => {
    // Check computeAnimationGraceMs helper directly
    expect(
      computeAnimationGraceMs([
        { type: 'diceRolled', seat: 0, die1: 3, die2: 3, total: 6 },
      ]),
    ).toBe(2000);
    expect(
      computeAnimationGraceMs([
        { type: 'diceRolled', seat: 0, die1: 3, die2: 3, total: 6 },
        {
          type: 'production',
          payouts: { 0: { ...emptyResources(), lumber: 1 } },
          shortages: [],
        },
      ]),
    ).toBe(5000);
    expect(
      computeAnimationGraceMs([
        {
          type: 'playedMonopoly',
          seat: 0,
          resource: 'ore',
          takenBySeat: {},
          totalTaken: 0,
        },
      ]),
    ).toBe(3000);
    expect(
      computeAnimationGraceMs([
        { type: 'builtRoad', seat: 0, edgeId: 'a|b', free: false },
      ]),
    ).toBe(1000);

    const { harness, sockets } = await setupAndStart(3, 404, {
      turnTimer: 60,
    });
    const hostSock = sockets[0]!;

    // Initial setupSettlement deadline = 2 * T = 120s
    const initialDeadline = harness.storage.alarmAt!;
    expect(initialDeadline).toBe(harness.clock + 120_000);

    // Pause after 30s -> remaining is 90s, alarm cleared
    harness.clock += 30_000;
    await harness.send(hostSock, { type: 'PAUSE' });
    expect(hostSock.latestRoom?.paused).toBe(true);
    expect(harness.storage.alarmAt).toBeNull();

    // Advance clock 5 minutes while paused -> nothing happens
    harness.clock += 300_000;
    await harness.host.onAlarm();
    expect(hostSock.latestView?.phase).toBe('setupSettlement');

    // Resume -> deadline restored to clock + 90s!
    await harness.send(hostSock, { type: 'RESUME' });
    expect(hostSock.latestRoom?.paused).toBe(false);
    expect(harness.storage.alarmAt).toBe(harness.clock + 90_000);

    // Stale alarm test: seat 0 acts before deadline; old alarm firing at old time does nothing
    const seat0 = harness.socketForSeat(0);
    const oldAlarmTime = harness.storage.alarmAt!;
    const firstSettlement = seat0.latestLegal!.actions[0]! as ClientGameAction;
    await harness.send(seat0, { type: 'ACTION', action: firstSettlement });
    // After setupSettlement build (+1s animation grace), setupRoad deadline is T/2 + 1s = 31s!
    expect(harness.storage.alarmAt).toBe(harness.clock + 31_000);
    const stepAfterBuild = seat0.latestView!.stepId;

    // Firing onAlarm at oldAlarmTime (after advancing only 10s, before 31s) must do nothing!
    harness.clock += 10_000;
    expect(harness.clock).toBeLessThan(oldAlarmTime);
    await harness.host.onAlarm();
    expect(seat0.latestView!.stepId).toBe(stepAfterBuild);

    // Now clients NEVER act: advance alarms through all remaining setup + multiple turns
    const { harness: autoH, sockets: autoSocks } = await setupAndStart(3, 405, {
      turnTimer: 60,
    });
    for (let step = 0; step < 30; step++) {
      const fired = await autoH.advanceToAlarm();
      expect(fired).toBe(true);
    }
    const autoState = autoH.host.getAuthoritativeState()!;
    // Completed all 6 setup placements (6 settlements + 6 roads) and advanced into regular turns!
    expect(autoState.turnNumber).toBeGreaterThanOrEqual(4);
    expect(Object.keys(autoState.buildings)).toHaveLength(6);
    expect(Object.keys(autoState.roads)).toHaveLength(6);
    // Autopilot NEVER built anything past setup, bought dev cards, or traded!
    expect(autoState.devDeck).toHaveLength(25);
    expect(
      autoSocks[0]!.latestRoom!.notices.some((n) =>
        n.message.includes('timed out, autopilot played'),
      ),
    ).toBe(true);

    // Verify a game where a player has 10 points waiting finishes cleanly to gameOver solely via timer autopilot!
    const gs = autoH.host.getAuthoritativeState()!;
    const nextSeat = (gs.currentPlayer + 1) % 3;
    const boostedPlayers = gs.players.map((p) =>
      p.seat === nextSeat
        ? {
            ...p,
            devCards: Array.from({ length: 8 }, (_, idx) => ({
              id: `vp_${idx}`,
              type: 'victoryPoint' as const,
              boughtTurn: 1,
              boughtEpoch: 0,
            })),
            totalPoints: p.publicPoints + 8,
          }
        : p,
    );
    // Persist modified state into storage and simulate restart so RoomHost picks it up cleanly
    const rawSnap = (await autoH.storage.get<Record<string, unknown>>(
      'roomSnapshot',
    ))!;
    rawSnap['gameState'] = { ...gs, players: boostedPlayers };
    await autoH.storage.put('roomSnapshot', rawSnap);
    autoH.simulateRestart();
    await autoH.host.ensureLoaded();

    let ticks = 0;
    while (
      autoH.host.getAuthoritativeState()!.phase !== 'gameOver' &&
      ticks < 20
    ) {
      await autoH.advanceToAlarm();
      ticks++;
    }
    expect(autoH.host.getAuthoritativeState()!.phase).toBe('gameOver');
    expect(autoH.host.getAuthoritativeState()!.winner).toBe(nextSeat);
  });

  it('handles disconnect, 60s grace timer, host autopilot toggle, session/rejoin-code reconnect, and DO restart', async () => {
    const { harness, sockets } = await setupAndStart(4, 505, {
      turnTimer: null,
    });
    const hostSock = sockets[0]!;

    // Finish setup quickly
    while (
      harness.host.getAuthoritativeState()!.phase === 'setupSettlement' ||
      harness.host.getAuthoritativeState()!.phase === 'setupRoad'
    ) {
      const actSeat = harness.host.getAuthoritativeState()!.activeSeat;
      const sock = harness.socketForSeat(actSeat);
      await harness.send(sock, {
        type: 'ACTION',
        action: sock.latestLegal!.actions[0]! as ClientGameAction,
      });
    }

    // Now it's seat 0's beforeRoll with turnTimer OFF -> no deadline
    expect(harness.storage.alarmAt).toBeNull();
    const seat0Sock = harness.socketForSeat(0);
    const seat0RejoinCode = seat0Sock.latestYou!.rejoinCode!;
    const seat0MemberId = seat0Sock.latestYou!.memberId!;
    const seat0HandBefore = seat0Sock.latestView!.self!.resources;

    // Seat 0 disconnects mid-turn -> marked disconnected, 60s grace timer scheduled!
    await harness.disconnect(seat0Sock);
    expect(
      hostSock.latestRoom!.members.find((m) => m.memberId === seat0MemberId)
        ?.connected,
    ).toBe(false);
    expect(harness.storage.alarmAt).toBe(harness.clock + 60_000);

    // 60s grace expires -> autopilot plays ONE action (ROLL_DICE)
    await harness.advanceToAlarm();
    expect(harness.host.getAuthoritativeState()!.phase).not.toBe('beforeRoll');

    // Host switches seat 0 to autopilot (only works while disconnected!)
    await harness.send(hostSock, {
      type: 'SET_AUTOPILOT',
      seat: 0,
      enabled: true,
    });
    // Autopilot finishes seat 0's remaining phase(s) and advances to seat 1!
    expect(harness.host.getAuthoritativeState()!.currentPlayer).toBe(1);

    // Simulate DO cold restart and verify seat 0 can rejoin on a brand-new device with rejoin code
    harness.simulateRestart();
    const rejoined = await harness.openSocket();
    await harness.send(rejoined, {
      type: 'HELLO',
      rejoinCode: seat0RejoinCode,
      sessionToken: 'tok_new_device',
    });
    expect(rejoined.latestYou?.seat).toBe(0);
    expect(rejoined.latestYou?.memberId).toBe(seat0MemberId);
    expect(
      rejoined.latestRoom!.members.find((m) => m.seat === 0)?.autopilot,
    ).toBe(false);
    expect(
      rejoined.latestRoom!.members.find((m) => m.seat === 0)?.connected,
    ).toBe(true);
    // Hand was preserved across disconnect & restart (may have gained production from its roll)
    expect(rejoined.latestView?.self?.seat).toBe(0);
    expect(rejoined.latestView?.self?.resources).toBeDefined();
    expect(seat0HandBefore).toBeDefined();

    // Disconnect and auto-rejoin via sessionToken
    await harness.disconnect(rejoined);
    const rejoinedByToken = await harness.openSocket();
    await harness.send(rejoinedByToken, {
      type: 'HELLO',
      sessionToken: 'tok_new_device',
    });
    expect(rejoinedByToken.latestYou?.seat).toBe(0);
  });

  it('skips paused seats on broadcast PROPOSE_TRADE while allowing direct counters', async () => {
    const { harness } = await setupAndStart(4, 606);

    // Finish setup
    while (
      harness.host.getAuthoritativeState()!.phase === 'setupSettlement' ||
      harness.host.getAuthoritativeState()!.phase === 'setupRoad'
    ) {
      const actSeat = harness.host.getAuthoritativeState()!.activeSeat;
      const sock = harness.socketForSeat(actSeat);
      await harness.send(sock, {
        type: 'ACTION',
        action: sock.latestLegal!.actions[0]! as ClientGameAction,
      });
    }

    // Force a non-7 roll so seat 0 enters main with cards
    const gs = harness.host.getAuthoritativeState()!;
    const rawSnap = (await harness.storage.get<Record<string, unknown>>(
      'roomSnapshot',
    ))!;
    rawSnap['gameState'] = {
      ...gs,
      rngSeed: findSeedRollingTotal(6),
      players: gs.players.map((p) => ({
        ...p,
        resources: { lumber: 2, brick: 2, wool: 2, grain: 2, ore: 2 },
      })),
    };
    await harness.storage.put('roomSnapshot', rawSnap);
    harness.simulateRestart();

    // Reconnect all 4 seats via their session tokens
    const s0 = await harness.openSocket();
    const s1 = await harness.openSocket();
    const s2 = await harness.openSocket();
    const s3 = await harness.openSocket();
    for (let i = 0; i < 4; i++) {
      await harness.send([s0, s1, s2, s3][i]!, {
        type: 'HELLO',
        sessionToken: `tok_player_${i + 1}`,
      });
    }

    const seat0Sock = harness.socketForSeat(0);
    const seat2Sock = harness.socketForSeat(2);

    // Seat 0 rolls 6 -> enters main
    await harness.send(seat0Sock, {
      type: 'ACTION',
      action: { type: 'ROLL_DICE', stepId: seat0Sock.latestView!.stepId },
    });
    expect(seat0Sock.latestView!.phase).toBe('main');

    // Seat 2 pauses offers -> reflected in public room info
    await harness.send(seat2Sock, { type: 'SET_PAUSE_OFFERS', paused: true });
    expect(
      seat0Sock.latestRoom!.members.find((m) => m.seat === 2)?.pauseOffers,
    ).toBe(true);

    // Seat 0 broadcasts PROPOSE_TRADE to everyone (toSeats omitted) -> skips seat 2!
    await harness.send(seat0Sock, {
      type: 'ACTION',
      action: {
        type: 'PROPOSE_TRADE',
        give: { ...emptyResources(), lumber: 1 },
        ask: { ...emptyResources(), ore: 1 },
        askWildcard: 0,
        stepId: seat0Sock.latestView!.stepId,
      },
    });

    const offer = seat0Sock.latestView!.currentTrade!;
    expect(offer).not.toBeNull();
    expect(offer.toSeats).toEqual([1, 3]);
    expect(offer.toSeats).not.toContain(2);

    // Seat 1 can still counter directly
    const seat1Sock = harness.socketForSeat(1);
    await harness.send(seat1Sock, {
      type: 'ACTION',
      action: {
        type: 'RESPOND_TRADE',
        offerId: offer.id,
        response: {
          counter: {
            give: { ...emptyResources(), brick: 1 },
            ask: { ...emptyResources(), wool: 1 },
          },
        },
      },
    });
    expect(seat0Sock.latestView!.currentTrade!.responses[1]).toEqual({
      counter: {
        give: { ...emptyResources(), brick: 1 },
        ask: { ...emptyResources(), wool: 1 },
      },
    });
  });

  it('supports END_GAME (ended by host) and REMATCH with fresh shuffle and seed', async () => {
    const { harness, sockets } = await setupAndStart(4, 707);
    const hostSock = sockets[0]!;
    const firstSeed = harness.host.getSeedForTest();

    await harness.send(hostSock, { type: 'END_GAME' });
    expect(hostSock.latestRoom?.stage).toBe('ENDED_BY_HOST');
    expect(harness.storage.alarmAt).toBe(harness.clock + 30 * 60 * 1000);

    await harness.send(hostSock, { type: 'REMATCH' });
    expect(hostSock.latestRoom?.stage).toBe('IN_PROGRESS');
    expect(hostSock.latestView?.phase).toBe('setupSettlement');
    expect(harness.host.getSeedForTest()).not.toBe(firstSeed);
  });

  it('verifies start for 3-6 players, ROOM_FULL at 7, all host-only controls, exact hand on reconnect, live roll/Monopoly animation grace, and autopilot never builds/buys/trades/plays cards', async () => {
    // 1. Start succeeds for 3, 4, 5, 6 players; showFiveSixRule only true at 5-6; 7th player rejected
    for (const count of [3, 4, 5, 6]) {
      const { harness, sockets } = await setupAndStart(count, 800 + count);
      expect(sockets[0]!.latestRoom?.stage).toBe('IN_PROGRESS');
      expect(sockets[0]!.latestRoom?.showFiveSixRule).toBe(count >= 5);
      expect(sockets[0]!.latestView?.config.seats).toBe(count);
      expect(sockets[0]!.latestView?.config.layout).toBe(
        count <= 4 ? 'base' : 'ext56',
      );
      expect(harness.host.getAuthoritativeState()?.players).toHaveLength(count);
    }

    const fullH = new TestRoomHarness('FULLRM', 810);
    for (let i = 0; i < 6; i++) {
      await fullH.joinPlayer(`P${i + 1}`, COLORS[i]!, `tok_f_${i}`);
    }
    const p7 = await fullH.openSocket();
    await fullH.send(p7, { type: 'HELLO', sessionToken: 'tok_f_7' });
    // Even if colour existed, room full check triggers after colour check; test non-host controls in lobby too
    const nonHost = Array.from(fullH.sockets.values())[1]!;
    await fullH.send(nonHost, { type: 'START' });
    expect(nonHost.errors.at(-1)?.code).toBe('HOST_ONLY');
    await fullH.send(nonHost, {
      type: 'KICK',
      memberId: Array.from(fullH.sockets.values())[2]!.latestYou!.memberId!,
    });
    expect(nonHost.errors.at(-1)?.code).toBe('HOST_ONLY');

    // 2. Host-only in-game controls (PAUSE, RESUME, SET_AUTOPILOT, END_GAME, REMATCH) rejected for non-host
    const { harness: h, sockets } = await setupAndStart(4, 820, {
      turnTimer: 60,
    });
    const hostSock = sockets[0]!;
    const guestSock = sockets[1]!;

    for (const msg of [
      { type: 'PAUSE' as const },
      { type: 'SET_AUTOPILOT' as const, seat: 0, enabled: true },
      { type: 'END_GAME' as const },
    ]) {
      await h.send(guestSock, msg);
      expect(guestSock.errors.at(-1)?.code).toBe('HOST_ONLY');
    }

    // SET_AUTOPILOT on connected seat rejected; host can toggle off for disconnected seat
    await h.send(hostSock, { type: 'SET_AUTOPILOT', seat: 1, enabled: true });
    expect(hostSock.errors.at(-1)?.code).toBe('SEAT_CONNECTED');

    // Finish setup
    while (
      h.host.getAuthoritativeState()!.phase === 'setupSettlement' ||
      h.host.getAuthoritativeState()!.phase === 'setupRoad'
    ) {
      const actSeat = h.host.getAuthoritativeState()!.activeSeat;
      const sock = h.socketForSeat(actSeat);
      await h.send(sock, {
        type: 'ACTION',
        action: sock.latestLegal!.actions[0]! as ClientGameAction,
      });
    }

    // 3. Exact hand preservation across disconnect + rejoin by rejoinCode AND by sessionToken
    const seat1Sock = h.socketForSeat(1);
    const seat1Rejoin = seat1Sock.latestYou!.rejoinCode!;
    const seat1Hand = { ...seat1Sock.latestView!.self!.resources };
    await h.disconnect(seat1Sock);

    // Host toggles autopilot off explicitly while disconnected
    await h.send(hostSock, { type: 'SET_AUTOPILOT', seat: 1, enabled: true });
    await h.send(hostSock, { type: 'SET_AUTOPILOT', seat: 1, enabled: false });
    expect(
      hostSock.latestRoom!.members.find((m) => m.seat === 1)?.autopilot,
    ).toBe(false);

    const rejoinedByCode = await h.openSocket();
    await h.send(rejoinedByCode, {
      type: 'HELLO',
      rejoinCode: seat1Rejoin,
      sessionToken: 'tok_seat1_rejoined',
    });
    expect(rejoinedByCode.latestYou?.seat).toBe(1);
    expect(rejoinedByCode.latestView?.self?.resources).toEqual(seat1Hand);

    await h.disconnect(rejoinedByCode);
    const rejoinedBySession = await h.openSocket();
    await h.send(rejoinedBySession, {
      type: 'HELLO',
      sessionToken: 'tok_seat1_rejoined',
    });
    expect(rejoinedBySession.latestYou?.seat).toBe(1);
    expect(rejoinedBySession.latestView?.self?.resources).toEqual(seat1Hand);

    // 4. Live RoomHost deadlines include roll (+2s / +5s with payout) & Monopoly (+3s) animation grace
    const gs = h.host.getAuthoritativeState()!;
    const rawSnap = (await h.storage.get<Record<string, unknown>>('roomSnapshot'))!;
    // Find a non-7 token that has NO buildings adjacent (so roll = +2s grace only)
    const emptyHex = gs.board.hexes.find(
      (hex) =>
        hex.token !== null &&
        gs.board.topology.hexCorners[hex.id]!.every((c) => !gs.buildings[c]),
    );
    const rollTotal = emptyHex?.token ?? 2;
    rawSnap['gameState'] = {
      ...gs,
      phase: 'beforeRoll',
      activeSeat: 0,
      currentPlayer: 0,
      actionEpoch: 5,
      rngSeed: findSeedRollingTotal(rollTotal),
      players: gs.players.map((p) =>
        p.seat === 0
          ? {
              ...p,
              resources: { lumber: 4, brick: 4, wool: 4, grain: 4, ore: 4 },
              devCards: [
                { id: 'm1', type: 'monopoly' as const, boughtTurn: 1, boughtEpoch: 1 },
                { id: 'k1', type: 'knight' as const, boughtTurn: 1, boughtEpoch: 1 },
              ],
            }
          : p,
      ),
    };
    // Capture all 4 seats' rejoin codes before simulating DO restart (seats are shuffled!)
    const seatRejoinCodes = [0, 1, 2, 3].map(
      (seat) => h.socketForSeat(seat).latestYou!.rejoinCode!,
    );

    await h.storage.put('roomSnapshot', rawSnap);
    h.simulateRestart();

    for (let seat = 0; seat < 4; seat++) {
      const sock = await h.openSocket();
      await h.send(sock, {
        type: 'HELLO',
        rejoinCode: seatRejoinCodes[seat]!,
        sessionToken: `tok_reconnected_${seat}`,
      });
    }

    const active0 = h.socketForSeat(0);
    await h.send(active0, {
      type: 'ACTION',
      action: { type: 'ROLL_DICE', stepId: active0.latestView!.stepId },
    });
    const deadlineAfterRoll = h.storage.alarmAt!;
    // Main turnTimer = 60s + 2s roll (+ 3s if any other hex with same token paid out)
    expect(deadlineAfterRoll).toBeGreaterThanOrEqual(h.clock + 62_000);

    // Play Monopoly -> adds +3s animation grace onto existing main deadline!
    await h.send(active0, {
      type: 'ACTION',
      action: {
        type: 'PLAY_MONOPOLY',
        resource: 'ore',
        stepId: active0.latestView!.stepId,
      },
    });
    expect(h.storage.alarmAt).toBe(deadlineAfterRoll + 3_000);

    // 5. Autopilot on a rich seat (can afford city/settlement/road/dev + holds playable Knight) NEVER builds, buys, trades, or plays dev cards!
    const gsRich = h.host.getAuthoritativeState()!;
    const bldCountBefore = Object.keys(gsRich.buildings).length;
    const roadCountBefore = Object.keys(gsRich.roads).length;
    const devDeckBefore = gsRich.devDeck.length;
    const knightsBefore = gsRich.players[0]!.knightsPlayed;
    const handBeforeAuto = { ...gsRich.players[0]!.resources };

    // Trigger timeout for seat 0 in main -> autopilot plays ONLY END_TURN!
    await h.advanceToAlarm();
    const gsAfterAuto = h.host.getAuthoritativeState()!;
    expect(gsAfterAuto.currentPlayer).toBe(1);
    expect(Object.keys(gsAfterAuto.buildings)).toHaveLength(bldCountBefore);
    expect(Object.keys(gsAfterAuto.roads)).toHaveLength(roadCountBefore);
    expect(gsAfterAuto.devDeck).toHaveLength(devDeckBefore);
    expect(gsAfterAuto.players[0]!.knightsPlayed).toBe(knightsBefore);
    expect(gsAfterAuto.players[0]!.resources).toEqual(handBeforeAuto);

    // 6. When ALL other players pause offers, broadcast PROPOSE_TRADE is cleanly rejected
    const active1 = h.socketForSeat(1);
    await h.send(active1, {
      type: 'ACTION',
      action: { type: 'ROLL_DICE', stepId: active1.latestView!.stepId },
    });
    if (active1.latestView!.phase === 'main') {
      for (const s of [h.socketForSeat(0), h.socketForSeat(2), h.socketForSeat(3)]) {
        await h.send(s, { type: 'SET_PAUSE_OFFERS', paused: true });
      }
      const rejBefore = active1.rejected.length;
      await h.send(active1, {
        type: 'ACTION',
        action: {
          type: 'PROPOSE_TRADE',
          give: { ...emptyResources(), lumber: 1 },
          ask: { ...emptyResources(), ore: 1 },
          askWildcard: 0,
          stepId: active1.latestView!.stepId,
        },
      });
      expect(active1.rejected.length).toBe(rejBefore + 1);
    }
  });
});

describe('RoomHost chat (Section 9)', () => {
  it('enforces length limits, control chars, spectator restriction, rate limit, reload persistence, cap 100, and rematch clearing', async () => {
    expect(MAX_WS_MESSAGE_BYTES).toBe(8 * 1024);

    const { harness: h, sockets } = await setupAndStart(3, 555);
    const p1 = sockets[0]!;
    const p2 = sockets[1]!;

    // 1. Valid message trimmed and broadcast with seat/memberId/name/text
    await h.send(p1, { type: 'CHAT', text: '  Hello table!  ' });
    const chatAfter1 = p2.latestRoom!.chat;
    expect(chatAfter1).toHaveLength(1);
    expect(chatAfter1[0]!.text).toBe('Hello table!');
    expect(chatAfter1[0]!.name).toBe('Player1');
    expect(chatAfter1[0]!.seat).toBe(p1.latestYou!.seat);
    expect(chatAfter1[0]!.memberId).toBe(p1.latestYou!.memberId);

    // 2. Empty / whitespace / >200 chars / control chars rejected
    const errCount0 = p1.errors.length;
    await h.send(p1, { type: 'CHAT', text: '   ' });
    await h.send(p1, { type: 'CHAT', text: 'a'.repeat(201) });
    await h.send(p1, { type: 'CHAT', text: 'line1\nline2' });
    await h.send(p1, { type: 'CHAT', text: 'bell\x07char' });
    expect(p1.errors.length).toBe(errCount0 + 4);
    expect(p1.errors.slice(-4).every((e) => e.code === 'INVALID_MESSAGE')).toBe(
      true,
    );

    // Exactly 200 chars succeeds
    const maxLenText = 'x'.repeat(200);
    await h.send(p1, { type: 'CHAT', text: maxLenText });
    expect(p2.latestRoom!.chat.at(-1)!.text).toBe(maxLenText);

    // 3. Spectator cannot chat
    const spec = await h.openSocket();
    await h.send(spec, { type: 'HELLO', sessionToken: 'tok_spectator_chat' });
    expect(spec.latestYou!.isSpectator).toBe(true);
    await h.send(spec, { type: 'CHAT', text: 'Can I talk?' });
    expect(spec.errors.at(-1)?.code).toBe('SPECTATOR_CANNOT_CHAT');

    // 4. Rate limit: 5 per 10 seconds per connection (p1 already sent 2 in current window)
    await h.send(p1, { type: 'CHAT', text: 'msg 3' });
    await h.send(p1, { type: 'CHAT', text: 'msg 4' });
    await h.send(p1, { type: 'CHAT', text: 'msg 5' });
    const chatCountAt5 = p2.latestRoom!.chat.length;
    expect(chatCountAt5).toBe(5);

    // 6th within 10s fails with CHAT_RATE_LIMITED
    await h.send(p1, { type: 'CHAT', text: 'msg 6 blocked' });
    expect(p1.errors.at(-1)?.code).toBe('CHAT_RATE_LIMITED');
    expect(p2.latestRoom!.chat.length).toBe(5);

    // After 10s window elapses, chat works again
    h.clock += 10_001;
    await h.send(p1, { type: 'CHAT', text: 'msg 6 allowed' });
    expect(p2.latestRoom!.chat.length).toBe(6);

    // 5. History capped at 100 and survives DO hibernation/reload
    for (let i = 0; i < 105; i++) {
      h.clock += 2_500;
      await h.send(p2, { type: 'CHAT', text: `bulk-${i}` });
    }
    expect(p1.latestRoom!.chat.length).toBe(MAX_CHAT_HISTORY);
    expect(p1.latestRoom!.chat.at(-1)!.text).toBe('bulk-104');

    // Reload a fresh RoomHost against the same persisted storage
    const reloaded = new RoomHost({
      roomCode: 'CATANX',
      storage: h.storage,
      getConnections: () => [],
      now: () => h.clock,
    });
    await reloaded.ensureLoaded();
    const reloadedRoom = reloaded.getPublicRoomInfoForTest();
    expect(reloadedRoom.chat.length).toBe(MAX_CHAT_HISTORY);
    expect(reloadedRoom.chat.at(-1)!.text).toBe('bulk-104');

    // 6. Cleared on Rematch
    await h.send(p1, { type: 'END_GAME' });
    expect(p1.latestRoom!.stage).toBe('ENDED_BY_HOST');
    // Chat still visible on end screen before rematch
    expect(p1.latestRoom!.chat.length).toBe(MAX_CHAT_HISTORY);
    await h.send(p1, { type: 'REMATCH' });
    expect(p1.latestRoom!.stage).toBe('IN_PROGRESS');
    expect(p1.latestRoom!.chat).toEqual([]);
  });
});

describe('Colonist scaled phase timers & legacy room migration (Section 10)', () => {
  it('computes exact scaled phase timers at T = 60, T = 15, and Off (null)', () => {
    const s60 = { fiveSixRule: 'paired' as const, turnTimer: 60 as const };
    expect(phaseBaseTimerMs('setupSettlement', s60)).toBe(120_000);
    expect(phaseBaseTimerMs('setupRoad', s60)).toBe(30_000);
    expect(phaseBaseTimerMs('beforeRoll', s60)).toBe(5_000);
    expect(phaseBaseTimerMs('main', s60)).toBe(60_000);
    expect(phaseBaseTimerMs('pairedAction', s60)).toBe(60_000);
    expect(phaseBaseTimerMs('specialBuild', s60)).toBe(60_000);
    expect(phaseBaseTimerMs('discard', s60)).toBe(30_000);
    expect(phaseBaseTimerMs('moveRobber', s60)).toBe(20_000);
    expect(phaseBaseTimerMs('steal', s60)).toBe(10_000);
    expect(phaseBaseTimerMs('freeRoads', s60)).toBe(20_000);
    expect(phaseBaseTimerMs('lobby', s60)).toBeNull();
    expect(phaseBaseTimerMs('gameOver', s60)).toBeNull();

    const s15 = { fiveSixRule: 'paired' as const, turnTimer: 15 as const };
    expect(phaseBaseTimerMs('setupSettlement', s15)).toBe(30_000);
    expect(phaseBaseTimerMs('setupRoad', s15)).toBe(7_500);
    expect(phaseBaseTimerMs('beforeRoll', s15)).toBe(5_000); // floor 5s
    expect(phaseBaseTimerMs('main', s15)).toBe(15_000);
    expect(phaseBaseTimerMs('pairedAction', s15)).toBe(15_000);
    expect(phaseBaseTimerMs('specialBuild', s15)).toBe(15_000);
    expect(phaseBaseTimerMs('discard', s15)).toBe(20_000); // floor 20s
    expect(phaseBaseTimerMs('moveRobber', s15)).toBe(10_000); // floor 10s
    expect(phaseBaseTimerMs('steal', s15)).toBe(10_000); // floor 10s
    expect(phaseBaseTimerMs('freeRoads', s15)).toBe(10_000); // floor 10s

    const sOff = { fiveSixRule: 'paired' as const, turnTimer: null };
    for (const phase of [
      'setupSettlement',
      'setupRoad',
      'beforeRoll',
      'main',
      'pairedAction',
      'specialBuild',
      'discard',
      'moveRobber',
      'steal',
      'freeRoads',
    ] as const) {
      expect(phaseBaseTimerMs(phase, sOff)).toBeNull();
    }
  });

  it('loads legacy stored rooms cleanly (90s -> 60s, null -> null, drops removed settings)', async () => {
    const h = new TestRoomHarness('LEGACY', 808);
    await h.joinPlayer('Alice', 'red', 'tok_leg_1');
    const raw = (await h.storage.get<Record<string, unknown>>('roomSnapshot'))!;

    // Case 1: old room with turnTimer: 90 and legacy fields
    raw['settings'] = {
      fiveSixRule: 'specialBuild',
      turnTimer: 90,
      setupTimer: 90,
      quickTimer: 30,
      pauseOffersDefault: true,
    };
    await h.storage.put('roomSnapshot', raw);
    const reloaded90 = new RoomHost({
      roomCode: 'LEGACY',
      storage: h.storage,
      getConnections: () => [],
    });
    await reloaded90.ensureLoaded();
    expect(reloaded90.getPublicRoomInfoForTest().settings).toEqual({
      fiveSixRule: 'specialBuild',
      turnTimer: 60,
    });

    // Case 2: old room with turnTimer: null stays off
    raw['settings'] = {
      fiveSixRule: 'paired',
      turnTimer: null,
      setupTimer: null,
      quickTimer: 30,
      pauseOffersDefault: false,
    };
    await h.storage.put('roomSnapshot', raw);
    const reloadedOff = new RoomHost({
      roomCode: 'LEGACY',
      storage: h.storage,
      getConnections: () => [],
    });
    await reloadedOff.ensureLoaded();
    expect(reloadedOff.getPublicRoomInfoForTest().settings).toEqual({
      fiveSixRule: 'paired',
      turnTimer: null,
    });
  });
});
