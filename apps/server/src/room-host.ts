import {
  applyAction,
  createGame,
  defaultActionFor,
  legalActions,
  nextInt,
  pickRandomBotAction,
  projectStateForPlayer,
  shuffle,
} from '@catan/engine';
import {
  ClientMessageSchema,
  DEFAULT_ROOM_SETTINGS,
  MAX_CHAT_HISTORY,
  MAX_ROOM_MEMBERS,
  MAX_WS_MESSAGE_BYTES,
  MIN_ROOM_MEMBERS,
  type AdminRoomPlayerInfo,
  type ClientGameAction,
  type GameAction,
  type GameEventPayload,
  type GameState,
  type PublicRoomInfo,
  type PublicRoomMember,
  type RoomChatMessage,
  type RoomDeadlineInfo,
  type RoomRegistryStatus,
  type RoomSettings,
  type RoomStage,
  type RoomSystemNotice,
  type SeatColor,
  type SeatDeadlineInfo,
  type ServerMessage,
  type ViewerIdentity,
} from '@catan/shared';
import type {
  MatchRecordCommit,
  MatchSeatStatCommit,
} from './catan-profile-service.js';
import { generateMemberId } from './password.js';
import { generateRejoinCode, normalizeRejoinCode } from './room-code.js';
import type {
  RoomRegistryMember,
  RoomRegistrySnapshot,
} from './room-registry.js';

export interface RoomStorageAdapter {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  setAlarm(timestampMs: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface ConnectionMeta {
  memberId: string | null;
  sessionToken: string | null;
  isSpectator: boolean;
  /** Verified logged-in account info (from HttpOnly session cookie; never trusted from client payload) */
  accountId?: string | null;
  accountDisplayName?: string | null;
  accountPreferredColor?: SeatColor | null;
}

export interface RoomConnection {
  readonly id: string;
  send(payload: string): void;
  close(code?: number, reason?: string): void;
  getMeta(): ConnectionMeta | null;
  setMeta(meta: ConnectionMeta): void;
}

interface StoredMember {
  memberId: string;
  name: string;
  color: SeatColor;
  seat: number | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  autopilot: boolean;
  pauseOffers: boolean;
  sessionToken: string | null;
  rejoinCode: string;
  accountId: string | null;
}

interface SeatDeadlineEntry {
  deadlineAt: number;
  stepId: number;
}

interface StoredRoomSnapshot {
  created: boolean;
  stage: RoomStage;
  settings: RoomSettings;
  members: StoredMember[];
  roomSeed: number;
  gameState: GameState | null;
  startedAt: number | null;
  statsRecorded: boolean;
  paused: boolean;
  deadlines: Record<number, SeatDeadlineEntry>;
  pausedRemainingMs: Record<number, number> | null;
  mainDeadlineTurn: number | null;
  kickedTokens: string[];
  kickedAccountIds: string[];
  lastActivityAt: number;
  allDisconnectedSince: number | null;
  expireAt: number | null;
  notices: RoomSystemNotice[];
  nextNoticeId: number;
  chat: RoomChatMessage[];
  nextChatId: number;
}

export interface RoomHostOptions {
  readonly roomCode: string;
  readonly storage: RoomStorageAdapter;
  readonly getConnections: () => Iterable<RoomConnection>;
  readonly now?: () => number;
  /** Optional deterministic seed for tests (production uses crypto.getRandomValues) */
  readonly seed?: number;
  readonly requireCreated?: boolean;
  readonly emptyLobbyExpireMs?: number;
  readonly emptyGameExpireMs?: number;
  readonly gameOverExpireMs?: number;
  readonly disconnectedGraceMs?: number;
  readonly onCheckActiveRoom?: (opts: {
    accountId: string | null;
    sessionToken: string | null;
  }) => Promise<string | null> | string | null;
  readonly onRegistrySync?: (
    snapshot: RoomRegistrySnapshot,
  ) => Promise<void> | void;
  readonly onGameOver?: (commit: MatchRecordCommit) => Promise<void> | void;
}

const STORAGE_KEY_SNAPSHOT = 'roomSnapshot';
const DEFAULT_EMPTY_LOBBY_EXPIRE_MS = 15 * 60 * 1000;
const DEFAULT_EMPTY_GAME_EXPIRE_MS = 30 * 60 * 1000;
const DEFAULT_GAME_OVER_EXPIRE_MS = 30 * 60 * 1000;
const DEFAULT_DISCONNECTED_GRACE_MS = 60 * 1000;
const MAX_MESSAGES_PER_SECOND = 20;
const MAX_CHAT_MESSAGES_PER_WINDOW = 5;
const CHAT_RATE_WINDOW_MS = 10_000;
const MAX_NOTICES = 50;
const MAX_AUTOPILOT_DRAIN_STEPS = 128;

const textEncoder = new TextEncoder();

function cryptoRandomSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0]! || 1337;
}

function sendMsg(conn: RoomConnection, msg: ServerMessage): void {
  try {
    conn.send(JSON.stringify(msg));
  } catch {
    // Dead socket must not interrupt broadcasts to other clients
  }
}

/**
 * Computes client animation grace time (ms) to add to the next deadline:
 * - 2s after a dice roll
 * - 3s after production with any payout
 * - 3s after Monopoly
 * - 1s after a build
 */
export function computeAnimationGraceMs(
  events: readonly GameEventPayload[],
): number {
  let graceMs = 0;
  for (const e of events) {
    if (e.type === 'diceRolled') {
      graceMs += 2_000;
    } else if (
      e.type === 'production' &&
      Object.keys(e.payouts).length > 0
    ) {
      graceMs += 3_000;
    } else if (e.type === 'playedMonopoly') {
      graceMs += 3_000;
    } else if (
      e.type === 'builtRoad' ||
      e.type === 'builtSettlement' ||
      e.type === 'upgradedCity' ||
      e.type === 'setupSettlement' ||
      e.type === 'setupRoad'
    ) {
      graceMs += 1_000;
    }
  }
  return graceMs;
}

function phaseBaseTimerMs(
  phase: GameState['phase'],
  settings: RoomSettings,
): number | null {
  switch (phase) {
    case 'setupSettlement':
    case 'setupRoad':
      return settings.setupTimer !== null ? settings.setupTimer * 1000 : null;
    case 'main':
      return settings.turnTimer !== null ? settings.turnTimer * 1000 : null;
    case 'beforeRoll':
    case 'discard':
    case 'moveRobber':
    case 'steal':
    case 'freeRoads':
    case 'pairedAction':
    case 'specialBuild':
      return settings.turnTimer !== null ? settings.quickTimer * 1000 : null;
    case 'lobby':
    case 'gameOver':
      return null;
  }
}

/**
 * Authoritative Catan room controller shared between the Cloudflare Durable Object
 * (`GameRoom`) and deterministic in-memory unit tests. Kept completely free of
 * Cloudflare-specific imports.
 */
export class RoomHost {
  private readonly roomCode: string;
  private readonly storage: RoomStorageAdapter;
  private readonly getConnections: () => Iterable<RoomConnection>;
  private readonly now: () => number;
  private readonly deterministicSeed?: number;
  private readonly requireCreated: boolean;
  private readonly emptyLobbyExpireMs: number;
  private readonly emptyGameExpireMs: number;
  private readonly gameOverExpireMs: number;
  private readonly disconnectedGraceMs: number;
  private readonly onCheckActiveRoom?: RoomHostOptions['onCheckActiveRoom'];
  private readonly onRegistrySync?: RoomHostOptions['onRegistrySync'];
  private readonly onGameOver?: RoomHostOptions['onGameOver'];

  private loaded = false;
  private snap!: StoredRoomSnapshot;
  private readonly rateBuckets = new Map<string, number[]>();
  private readonly chatRateBuckets = new Map<string, number[]>();

  constructor(options: RoomHostOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.storage = options.storage;
    this.getConnections = options.getConnections;
    this.now = options.now ?? (() => Date.now());
    this.deterministicSeed = options.seed;
    this.requireCreated = options.requireCreated ?? false;
    this.emptyLobbyExpireMs =
      options.emptyLobbyExpireMs ?? DEFAULT_EMPTY_LOBBY_EXPIRE_MS;
    this.emptyGameExpireMs =
      options.emptyGameExpireMs ?? DEFAULT_EMPTY_GAME_EXPIRE_MS;
    this.gameOverExpireMs =
      options.gameOverExpireMs ?? DEFAULT_GAME_OVER_EXPIRE_MS;
    this.disconnectedGraceMs =
      options.disconnectedGraceMs ?? DEFAULT_DISCONNECTED_GRACE_MS;
    this.onCheckActiveRoom = options.onCheckActiveRoom;
    this.onRegistrySync = options.onRegistrySync;
    this.onGameOver = options.onGameOver;
  }

  async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    const saved = await this.storage.get<StoredRoomSnapshot>(
      STORAGE_KEY_SNAPSHOT,
    );
    const nowMs = this.now();
    if (saved) {
      this.snap = {
        ...saved,
        chat: Array.isArray(saved.chat) ? saved.chat : [],
        nextChatId: typeof saved.nextChatId === 'number' ? saved.nextChatId : 1,
      };
    } else {
      this.snap = {
        created: !this.requireCreated,
        stage: 'LOBBY',
        settings: { ...DEFAULT_ROOM_SETTINGS },
        members: [],
        roomSeed: this.deterministicSeed ?? cryptoRandomSeed(),
        gameState: null,
        startedAt: null,
        statsRecorded: false,
        paused: false,
        deadlines: {},
        pausedRemainingMs: null,
        mainDeadlineTurn: null,
        kickedTokens: [],
        kickedAccountIds: [],
        lastActivityAt: nowMs,
        allDisconnectedSince: null,
        expireAt: null,
        notices: [],
        nextNoticeId: 1,
        chat: [],
        nextChatId: 1,
      };
      if (this.snap.created) {
        await this.persist();
      }
    }
    this.loaded = true;
  }

  /** Marks a newly provisioned room as officially created (via POST /api/rooms). */
  async markCreated(): Promise<void> {
    await this.ensureLoaded();
    const nowMs = this.now();
    this.snap.created = true;
    this.snap.stage = 'LOBBY';
    this.snap.lastActivityAt = nowMs;
    this.snap.allDisconnectedSince = nowMs;
    this.snap.expireAt = nowMs + this.emptyLobbyExpireMs;
    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
  }

  /** Admin action: forcibly close a stuck room, disconnect all clients, and free locks. */
  async closeByAdmin(
    reason = 'This room was closed by an administrator.',
  ): Promise<void> {
    await this.ensureLoaded();
    this.snap.stage = 'CLOSED';
    this.snap.expireAt = null;
    this.snap.deadlines = {};
    this.snap.pausedRemainingMs = null;
    this.snap.lastActivityAt = this.now();

    for (const conn of this.getConnections()) {
      sendMsg(conn, { type: 'ERROR', code: 'ROOM_CLOSED', error: reason });
      conn.setMeta({ memberId: null, sessionToken: null, isSpectator: false });
      conn.close(4003, reason);
    }

    await this.storage.deleteAlarm();
    await this.persist();
    await this.syncRegistry();
  }

  /** Exposed strictly for unit tests (never broadcast). */
  getAuthoritativeState(): GameState | null {
    return this.snap?.gameState ?? null;
  }

  /** Exposed strictly for unit tests (never broadcast). */
  getPublicRoomInfoForTest(): PublicRoomInfo {
    return this.buildPublicRoomInfo();
  }

  /** Exposed strictly for unit tests / local E2E test route (never in production). */
  async setTestSeed(seed: number): Promise<void> {
    await this.ensureLoaded();
    if (this.snap.stage !== 'LOBBY') return;
    this.snap.roomSeed = seed | 0 || 1337;
    await this.persist();
  }

  /**
   * Local E2E helper (never enabled in production): advances the live game using
   * real engine legal actions until a target phase/condition is reached so E2E
   * tests can exercise discard, steal, build, dev card, trade and gameOver flows
   * deterministically without clicking through 100+ random turns.
   */
  async fastForwardForTest(opts: {
    target:
      | 'setupDone'
      | 'discard'
      | 'canTradeAndBuild'
      | 'canBankTrade'
      | 'hasPlayableDev'
      | 'mainWithResources'
      | 'nearWin'
      | 'gameOver';
    maxSteps?: number;
  }): Promise<{ reached: boolean; steps: number; phase: string; activeSeat: number }> {
    await this.ensureLoaded();
    const maxSteps = Math.min(opts.maxSteps ?? 1600, 5000);
    let steps = 0;
    let botSeed = (this.snap.roomSeed ^ 0x9e3779b9) >>> 0 || 12345;

    const matchesTarget = (gs: GameState): boolean => {
      if (opts.target === 'gameOver') return gs.phase === 'gameOver';
      if (opts.target === 'setupDone') {
        return gs.phase === 'beforeRoll';
      }
      if (opts.target === 'discard') {
        return (
          gs.phase === 'discard' && Object.keys(gs.pendingDiscards).length > 0
        );
      }
      if (opts.target === 'canBankTrade') {
        if (gs.phase !== 'main') return false;
        const la = legalActions(gs, gs.activeSeat);
        return la.actions.some((a) => a.type === 'BANK_TRADE');
      }
      if (opts.target === 'canTradeAndBuild') {
        if (gs.phase !== 'main') return false;
        const la = legalActions(gs, gs.activeSeat);
        const canBuild = la.actions.some(
          (a) =>
            a.type === 'PLACE_ROAD' ||
            a.type === 'PLACE_SETTLEMENT' ||
            a.type === 'UPGRADE_CITY',
        );
        const canBuy = la.actions.some((a) => a.type === 'BUY_DEV_CARD');
        const active = gs.players[gs.activeSeat]!;
        const othersHaveCards = gs.players.some(
          (p) =>
            p.seat !== gs.activeSeat &&
            p.resources.lumber +
              p.resources.brick +
              p.resources.wool +
              p.resources.grain +
              p.resources.ore >=
              2,
        );
        const activeTotal =
          active.resources.lumber +
          active.resources.brick +
          active.resources.wool +
          active.resources.grain +
          active.resources.ore;
        return (canBuild || canBuy) && othersHaveCards && activeTotal >= 3;
      }
      if (opts.target === 'hasPlayableDev') {
        if (gs.phase !== 'main' && gs.phase !== 'beforeRoll') return false;
        const la = legalActions(gs, gs.activeSeat);
        return la.actions.some(
          (a) =>
            a.type === 'PLAY_KNIGHT' ||
            a.type === 'PLAY_ROAD_BUILDING' ||
            a.type === 'PLAY_YEAR_OF_PLENTY' ||
            a.type === 'PLAY_MONOPOLY',
        );
      }
      if (opts.target === 'mainWithResources') {
        if (gs.phase !== 'main') return false;
        const active = gs.players[gs.activeSeat];
        if (!active) return false;
        const total =
          active.resources.lumber +
          active.resources.brick +
          active.resources.wool +
          active.resources.grain +
          active.resources.ore;
        return total >= 5;
      }
      if (opts.target === 'nearWin') {
        if (gs.phase !== 'main') return false;
        const active = gs.players[gs.activeSeat];
        return Boolean(active && active.totalPoints >= 8);
      }
      return false;
    };

    while (
      this.snap.stage === 'IN_PROGRESS' &&
      this.snap.gameState &&
      steps < maxSteps &&
      !matchesTarget(this.snap.gameState)
    ) {
      const gs = this.snap.gameState;
      let actorSeat = gs.activeSeat;
      if (gs.phase === 'discard') {
        const owed = Object.keys(gs.pendingDiscards).map(Number);
        if (owed.length === 0) break;
        actorSeat = owed[0]!;
      }
      const picked = pickRandomBotAction(gs, actorSeat, botSeed);
      botSeed = picked.nextSeed;
      if (!picked.action) break;
      const res = applyAction(gs, picked.action);
      if (!res.ok) break;
      this.snap.gameState = res.state;
      steps++;
      if (res.state.phase === 'gameOver') {
        await this.handleReachedGameOver();
        break;
      }
    }

    if (this.snap.stage === 'IN_PROGRESS' && this.snap.gameState) {
      this.recomputeDeadlines(null, this.snap.gameState.turnNumber, 0);
    }
    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();

    return {
      reached: this.snap.gameState ? matchesTarget(this.snap.gameState) : false,
      steps,
      phase: this.snap.gameState?.phase ?? this.snap.stage,
      activeSeat: this.snap.gameState?.activeSeat ?? -1,
    };
  }

  /** Exposed strictly for unit tests (never broadcast). */
  getSeedForTest(): number {
    return this.snap.roomSeed;
  }

  async onConnect(conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
    if (!this.snap.created) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_NOT_FOUND',
        error: `Room ${this.roomCode} does not exist.`,
      });
      conn.close(4004, 'Room not found');
      return;
    }
    if (this.snap.stage === 'CLOSED' || this.snap.stage === 'EXPIRED') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_CLOSED',
        error: `Room ${this.roomCode} is closed.`,
      });
      conn.close(4003, 'Room closed');
      return;
    }

    const existingMeta = conn.getMeta();
    conn.setMeta({
      memberId: existingMeta?.memberId ?? null,
      sessionToken: existingMeta?.sessionToken ?? null,
      isSpectator: existingMeta?.isSpectator ?? false,
      accountId: existingMeta?.accountId ?? null,
      accountDisplayName: existingMeta?.accountDisplayName ?? null,
      accountPreferredColor: existingMeta?.accountPreferredColor ?? null,
    });

    this.snap.allDisconnectedSince = null;
    if (this.snap.stage !== 'GAME_OVER' && this.snap.stage !== 'ENDED_BY_HOST') {
      this.snap.expireAt = null;
    }
    await this.syncAlarm();
  }

  async onClose(conn: RoomConnection): Promise<void> {
    await this.ensureLoaded();
    this.rateBuckets.delete(conn.id);
    this.chatRateBuckets.delete(conn.id);
    const meta = conn.getMeta();
    const memberId = meta?.memberId ?? null;

    if (memberId) {
      const stillConnectedElsewhere = Array.from(this.getConnections()).some(
        (other) => other.id !== conn.id && other.getMeta()?.memberId === memberId,
      );
      if (!stillConnectedElsewhere) {
        const member = this.findMemberById(memberId);
        if (member) {
          member.connected = false;
          if (this.snap.stage === 'IN_PROGRESS' && this.snap.gameState) {
            this.refreshDeadlinesOnConnectivityChange();
          }
        }
      }
    }

    const activeConns = Array.from(this.getConnections()).filter(
      (c) => c.id !== conn.id,
    );
    if (activeConns.length === 0) {
      const nowMs = this.now();
      this.snap.allDisconnectedSince = nowMs;
      if (this.snap.stage === 'LOBBY') {
        this.snap.expireAt = nowMs + this.emptyLobbyExpireMs;
      } else if (this.snap.stage === 'IN_PROGRESS') {
        this.snap.expireAt = nowMs + this.emptyGameExpireMs;
      }
    }

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private checkRateLimit(connId: string): boolean {
    const nowMs = this.now();
    const bucket = this.rateBuckets.get(connId) ?? [];
    const recent = bucket.filter((ts) => nowMs - ts < 1000);
    if (recent.length >= MAX_MESSAGES_PER_SECOND) {
      this.rateBuckets.set(connId, recent);
      return false;
    }
    recent.push(nowMs);
    this.rateBuckets.set(connId, recent);
    return true;
  }

  async onMessage(conn: RoomConnection, raw: string): Promise<void> {
    await this.ensureLoaded();

    if (!this.checkRateLimit(conn.id)) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'RATE_LIMITED',
        error: 'Rate limit exceeded (max 20 messages per second).',
      });
      return;
    }

    if (textEncoder.encode(raw).byteLength > MAX_WS_MESSAGE_BYTES) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'MESSAGE_TOO_LARGE',
        error: `Message exceeds ${MAX_WS_MESSAGE_BYTES} bytes.`,
      });
      return;
    }

    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_JSON',
        error: 'Malformed JSON payload.',
      });
      return;
    }

    const parsed = ClientMessageSchema.safeParse(json);
    if (!parsed.success) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_MESSAGE',
        error: parsed.error.issues[0]?.message ?? 'Invalid message payload.',
      });
      return;
    }

    const msg = parsed.data;
    if (msg.type === 'PING') {
      sendMsg(conn, {
        type: 'PONG',
        ...(msg.ts !== undefined ? { ts: msg.ts } : {}),
        serverTime: this.now(),
      });
      return;
    }

    if (this.snap.stage === 'CLOSED' || this.snap.stage === 'EXPIRED') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_CLOSED',
        error: 'This room is closed.',
      });
      return;
    }

    this.snap.lastActivityAt = this.now();

    switch (msg.type) {
      case 'HELLO':
        await this.handleHello(conn, msg.sessionToken, msg.rejoinCode);
        break;
      case 'JOIN':
        await this.handleJoin(conn, msg.name, msg.color);
        break;
      case 'LEAVE':
        await this.handleLeave(conn);
        break;
      case 'KICK':
        await this.handleKick(conn, msg.memberId);
        break;
      case 'UPDATE_SETTINGS':
        await this.handleUpdateSettings(conn, msg.settings);
        break;
      case 'TOGGLE_READY':
        await this.handleToggleReady(conn, msg.ready);
        break;
      case 'START':
        await this.handleStart(conn);
        break;
      case 'ACTION':
        await this.handleAction(conn, msg.action);
        break;
      case 'SET_PAUSE_OFFERS':
        await this.handleSetPauseOffers(conn, msg.paused);
        break;
      case 'PAUSE':
        await this.handlePause(conn);
        break;
      case 'RESUME':
        await this.handleResume(conn);
        break;
      case 'SET_AUTOPILOT':
        await this.handleSetAutopilot(conn, msg.seat, msg.enabled);
        break;
      case 'END_GAME':
        await this.handleEndGame(conn);
        break;
      case 'REMATCH':
        await this.handleRematch(conn);
        break;
      case 'SYNC':
        this.sendToConnection(conn);
        break;
      case 'CHAT':
        await this.handleChat(conn, msg.text);
        break;
    }
  }

  async onAlarm(): Promise<void> {
    await this.ensureLoaded();
    const nowMs = this.now();

    if (this.snap.expireAt !== null && nowMs >= this.snap.expireAt) {
      this.snap.stage = 'EXPIRED';
      this.snap.expireAt = null;
      this.snap.deadlines = {};
      this.snap.pausedRemainingMs = null;
      for (const conn of this.getConnections()) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'ROOM_EXPIRED',
          error: 'Room expired due to inactivity.',
        });
        conn.close(4008, 'Room expired');
      }
      await this.storage.deleteAlarm();
      await this.persist();
      await this.syncRegistry();
      return;
    }

    if (
      this.snap.stage !== 'IN_PROGRESS' ||
      !this.snap.gameState ||
      this.snap.paused
    ) {
      await this.syncAlarm();
      return;
    }

    const expiredSeats = Object.entries(this.snap.deadlines)
      .map(([s, entry]) => ({ seat: Number(s), entry }))
      .filter(({ entry }) => nowMs >= entry.deadlineAt)
      .sort((a, b) => a.seat - b.seat);

    let changed = false;
    for (const { seat, entry } of expiredSeats) {
      const gs = this.snap.gameState;
      if (!gs || this.snap.stage !== 'IN_PROGRESS') break;

      // Stale alarm guard: if state moved on, do nothing.
      if (entry.stepId !== gs.stepId) {
        continue;
      }

      const fallback = defaultActionFor(gs, seat);
      if (!fallback) {
        delete this.snap.deadlines[seat];
        continue;
      }

      const prevPhase = gs.phase;
      const prevTurn = gs.turnNumber;
      const res = applyAction(gs, fallback);
      if (!res.ok) continue;

      this.snap.gameState = res.state;
      changed = true;

      const member = this.findMemberBySeat(seat);
      const label = member ? member.name : `Seat ${seat + 1}`;
      this.pushNotice(seat, `${label} timed out, autopilot played.`);

      if (res.state.phase === 'gameOver') {
        await this.handleReachedGameOver();
        break;
      }

      const graceMs = computeAnimationGraceMs(res.events);
      this.recomputeDeadlines(prevPhase, prevTurn, graceMs);
    }

    if (changed && this.snap.stage === 'IN_PROGRESS') {
      await this.drainAutopilotSeats();
    }

    if (changed) {
      await this.persist();
      await this.syncRegistry();
      this.broadcastAll();
    }
    await this.syncAlarm();
  }

  // ---- Message handlers ----

  private async handleHello(
    conn: RoomConnection,
    sessionToken?: string,
    rawRejoinCode?: string,
  ): Promise<void> {
    const meta = conn.getMeta() ?? {
      memberId: null,
      sessionToken: null,
      isSpectator: false,
    };

    const effectiveSession = sessionToken ?? meta.sessionToken ?? null;
    meta.sessionToken = effectiveSession;

    // 1. Rejoin code lookup (highest priority, lets user reclaim from another device)
    let matched: StoredMember | undefined;
    if (rawRejoinCode) {
      const norm = normalizeRejoinCode(rawRejoinCode);
      matched = this.snap.members.find((m) => m.rejoinCode === norm);
      if (!matched) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'INVALID_REJOIN_CODE',
          error: 'Invalid rejoin code.',
        });
        return;
      }
    }

    // 2. Logged-in account auto-reclaim
    if (!matched && meta.accountId) {
      matched = this.snap.members.find((m) => m.accountId === meta.accountId);
    }

    // 3. Browser session token auto-reclaim
    if (!matched && effectiveSession) {
      matched = this.snap.members.find(
        (m) => m.sessionToken === effectiveSession,
      );
    }

    if (matched) {
      // Detach any old socket pointing to this member
      for (const other of this.getConnections()) {
        if (other.id !== conn.id && other.getMeta()?.memberId === matched.memberId) {
          other.setMeta({
            ...(other.getMeta() ?? {
              memberId: null,
              sessionToken: null,
              isSpectator: false,
            }),
            memberId: null,
          });
          other.close(4001, 'Reconnected from another session');
        }
      }

      matched.connected = true;
      matched.autopilot = false; // Rejoining immediately reclaims seat from autopilot
      if (effectiveSession) {
        matched.sessionToken = effectiveSession;
      }
      if (meta.accountId && !matched.accountId) {
        matched.accountId = meta.accountId;
      }

      meta.memberId = matched.memberId;
      meta.isSpectator = false;
      conn.setMeta(meta);

      if (this.snap.stage === 'IN_PROGRESS' && this.snap.gameState) {
        this.refreshDeadlinesOnConnectivityChange();
      }

      await this.persist();
      await this.syncAlarm();
      await this.syncRegistry();
      this.broadcastAll();
      return;
    }

    // Not an existing member: if game already started, join as spectator
    if (this.snap.stage !== 'LOBBY') {
      meta.memberId = null;
      meta.isSpectator = true;
      conn.setMeta(meta);
      this.sendToConnection(conn);
      return;
    }

    meta.memberId = null;
    meta.isSpectator = false;
    conn.setMeta(meta);
    this.sendToConnection(conn);
  }

  private async handleJoin(
    conn: RoomConnection,
    name: string,
    color: SeatColor,
  ): Promise<void> {
    if (this.snap.stage !== 'LOBBY') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'GAME_ALREADY_STARTED',
        error: 'Game has already started. You are viewing as a spectator.',
      });
      return;
    }

    const meta = conn.getMeta() ?? {
      memberId: null,
      sessionToken: null,
      isSpectator: false,
    };

    if (
      (meta.sessionToken && this.snap.kickedTokens.includes(meta.sessionToken)) ||
      (meta.accountId && this.snap.kickedAccountIds.includes(meta.accountId))
    ) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'KICKED',
        error: 'You were removed from this room by the host.',
      });
      return;
    }

    const existing = meta.memberId
      ? this.findMemberById(meta.memberId)
      : undefined;

    // Color uniqueness check across all other members
    const colorTaken = this.snap.members.some(
      (m) => m.color === color && m.memberId !== existing?.memberId,
    );
    if (colorTaken) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'COLOR_TAKEN',
        error: `Colour ${color} is already taken.`,
      });
      return;
    }

    if (existing) {
      existing.name = name.trim();
      existing.color = color;
      existing.connected = true;
      await this.persist();
      await this.syncRegistry();
      this.broadcastAll();
      return;
    }

    if (this.snap.members.length >= MAX_ROOM_MEMBERS) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ROOM_FULL',
        error: `Room is full (max ${MAX_ROOM_MEMBERS} players).`,
      });
      return;
    }

    // Active-seat lock across rooms
    if (this.onCheckActiveRoom) {
      const otherRoom = await this.onCheckActiveRoom({
        accountId: meta.accountId ?? null,
        sessionToken: meta.sessionToken ?? null,
      });
      if (otherRoom && otherRoom !== this.roomCode) {
        sendMsg(conn, {
          type: 'ERROR',
          code: 'ALREADY_IN_ROOM',
          error: `You already hold a seat in room ${otherRoom}.`,
        });
        return;
      }
    }

    const member: StoredMember = {
      memberId: generateMemberId(),
      name: name.trim(),
      color,
      seat: null,
      isHost: this.snap.members.length === 0,
      ready: false,
      connected: true,
      autopilot: false,
      pauseOffers: this.snap.settings.pauseOffersDefault,
      sessionToken: meta.sessionToken ?? null,
      rejoinCode: this.generateUniqueRejoinCode(),
      accountId: meta.accountId ?? null,
    };

    this.snap.members.push(member);
    meta.memberId = member.memberId;
    meta.isSpectator = false;
    conn.setMeta(meta);

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleLeave(conn: RoomConnection): Promise<void> {
    const member = this.getConnectionMember(conn);
    if (!member) return;

    const meta = conn.getMeta()!;
    meta.memberId = null;
    conn.setMeta(meta);

    if (this.snap.stage === 'LOBBY') {
      const wasHost = member.isHost;
      this.snap.members = this.snap.members.filter(
        (m) => m.memberId !== member.memberId,
      );
      if (wasHost && this.snap.members.length > 0) {
        this.snap.members[0]!.isHost = true;
      }
    } else {
      member.connected = false;
      if (this.snap.stage === 'IN_PROGRESS' && this.snap.gameState) {
        this.refreshDeadlinesOnConnectivityChange();
      }
    }

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleKick(
    conn: RoomConnection,
    targetMemberId: string,
  ): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can kick players.',
      });
      return;
    }
    if (this.snap.stage !== 'LOBBY') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'LOBBY_ONLY',
        error: 'Players can only be kicked from the lobby.',
      });
      return;
    }
    if (targetMemberId === actor.memberId) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_TARGET',
        error: 'The host cannot kick themselves.',
      });
      return;
    }
    const target = this.findMemberById(targetMemberId);
    if (!target) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_FOUND',
        error: 'Member not found.',
      });
      return;
    }

    if (
      target.sessionToken &&
      !this.snap.kickedTokens.includes(target.sessionToken)
    ) {
      this.snap.kickedTokens.push(target.sessionToken);
    }
    if (
      target.accountId &&
      !this.snap.kickedAccountIds.includes(target.accountId)
    ) {
      this.snap.kickedAccountIds.push(target.accountId);
    }
    this.snap.members = this.snap.members.filter(
      (m) => m.memberId !== targetMemberId,
    );

    for (const c of this.getConnections()) {
      if (c.getMeta()?.memberId === targetMemberId) {
        sendMsg(c, {
          type: 'ERROR',
          code: 'KICKED',
          error: 'You were kicked from the lobby by the host.',
        });
        c.setMeta({ memberId: null, sessionToken: null, isSpectator: false });
        c.close(4003, 'Kicked by host');
      }
    }

    await this.persist();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleUpdateSettings(
    conn: RoomConnection,
    patch: Partial<RoomSettings>,
  ): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can change room settings.',
      });
      return;
    }
    if (this.snap.stage !== 'LOBBY') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SETTINGS_LOCKED',
        error: 'Room settings cannot be changed after the game starts.',
      });
      return;
    }

    const prevPauseDefault = this.snap.settings.pauseOffersDefault;
    this.snap.settings = {
      ...this.snap.settings,
      ...(patch.fiveSixRule !== undefined
        ? { fiveSixRule: patch.fiveSixRule }
        : {}),
      ...(patch.turnTimer !== undefined ? { turnTimer: patch.turnTimer } : {}),
      ...(patch.setupTimer !== undefined
        ? { setupTimer: patch.setupTimer }
        : {}),
      ...(patch.pauseOffersDefault !== undefined
        ? { pauseOffersDefault: patch.pauseOffersDefault }
        : {}),
    };

    if (
      patch.pauseOffersDefault !== undefined &&
      patch.pauseOffersDefault !== prevPauseDefault
    ) {
      for (const m of this.snap.members) {
        m.pauseOffers = patch.pauseOffersDefault;
      }
    }

    await this.persist();
    this.broadcastAll();
  }

  private async handleToggleReady(
    conn: RoomConnection,
    explicitReady?: boolean,
  ): Promise<void> {
    if (this.snap.stage !== 'LOBBY') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'LOBBY_ONLY',
        error: 'Ready state is only used in the lobby.',
      });
      return;
    }
    const member = this.getConnectionMember(conn);
    if (!member) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_JOINED',
        error: 'Join the room before setting ready.',
      });
      return;
    }
    member.ready = explicitReady !== undefined ? explicitReady : !member.ready;
    await this.persist();
    this.broadcastAll();
  }

  private async handleStart(conn: RoomConnection): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can start the game.',
      });
      return;
    }
    if (this.snap.stage !== 'LOBBY') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'ALREADY_STARTED',
        error: 'Game has already started.',
      });
      return;
    }

    const { canStart, reason } = this.computeStartReadiness();
    if (!canStart) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'CANNOT_START',
        error: reason ?? 'Cannot start game yet.',
      });
      return;
    }

    await this.startNewMatch(false);
  }

  private async handleRematch(conn: RoomConnection): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can start a rematch.',
      });
      return;
    }
    if (
      this.snap.stage !== 'GAME_OVER' &&
      this.snap.stage !== 'ENDED_BY_HOST'
    ) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_FINISHED',
        error: 'Rematch is only available after the game ends.',
      });
      return;
    }
    if (this.snap.members.length < MIN_ROOM_MEMBERS) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_ENOUGH_PLAYERS',
        error: `Need at least ${MIN_ROOM_MEMBERS} players for a rematch.`,
      });
      return;
    }

    await this.startNewMatch(true);
  }

  private async startNewMatch(isRematch: boolean): Promise<void> {
    if (isRematch) {
      if (this.deterministicSeed !== undefined) {
        const next = nextInt(this.snap.roomSeed, 0x7fffffff);
        this.snap.roomSeed = next.nextSeed || 1337;
      } else {
        this.snap.roomSeed = cryptoRandomSeed();
      }
    }

    // Shuffle members into seats 0..n-1 with the room's seeded RNG
    const shuffled = shuffle(this.snap.members, this.snap.roomSeed);
    this.snap.roomSeed = shuffled.nextSeed;
    this.snap.members = shuffled.items.map((m, idx) => ({
      ...m,
      seat: idx,
      autopilot: false,
      pauseOffers: isRematch
        ? this.snap.settings.pauseOffersDefault
        : m.pauseOffers,
    }));

    const seats = this.snap.members.length;
    const gameSeed = shuffled.nextSeed;
    this.snap.gameState = createGame({
      seats,
      fiveSixRule: this.snap.settings.fiveSixRule,
      seed: gameSeed,
    });
    this.snap.stage = 'IN_PROGRESS';
    this.snap.startedAt = this.now();
    this.snap.statsRecorded = false;
    this.snap.paused = false;
    this.snap.deadlines = {};
    this.snap.pausedRemainingMs = null;
    this.snap.mainDeadlineTurn = null;
    this.snap.expireAt = null;
    this.snap.notices = [];
    if (isRematch) {
      this.snap.chat = [];
    }

    this.recomputeDeadlines(null, 0, 0);

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleAction(
    conn: RoomConnection,
    clientAction: ClientGameAction,
  ): Promise<void> {
    if (this.snap.stage !== 'IN_PROGRESS' || !this.snap.gameState) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_IN_PROGRESS',
        error: 'No game is currently in progress.',
      });
      return;
    }
    if (this.snap.paused) {
      sendMsg(conn, {
        type: 'ACTION_REJECTED',
        error: 'Game is paused.',
        stepId: this.snap.gameState.stepId,
      });
      return;
    }

    const member = this.getConnectionMember(conn);
    if (!member || member.seat === null) {
      sendMsg(conn, {
        type: 'ACTION_REJECTED',
        error: 'Spectators cannot perform game actions.',
        stepId: this.snap.gameState.stepId,
      });
      return;
    }

    const seat = member.seat;
    // Always overwrite seat from the connection; never trust client-supplied seat!
    let engineAction: GameAction = {
      ...clientAction,
      seat,
    } as GameAction;

    // "Pause offers to me": when active player proposes trade to everyone (no toSeats),
    // replace "everyone" with all other seats that have NOT paused offers.
    if (
      engineAction.type === 'PROPOSE_TRADE' &&
      engineAction.toSeats === undefined
    ) {
      const openSeats = this.snap.members
        .filter((m) => m.seat !== null && m.seat !== seat && !m.pauseOffers)
        .map((m) => m.seat!)
        .sort((a, b) => a - b);

      if (openSeats.length === 0) {
        sendMsg(conn, {
          type: 'ACTION_REJECTED',
          error: 'All other players have paused trade offers.',
          stepId: this.snap.gameState.stepId,
        });
        return;
      }
      engineAction = {
        ...engineAction,
        toSeats: openSeats,
      };
    }

    const prevPhase = this.snap.gameState.phase;
    const prevTurn = this.snap.gameState.turnNumber;
    const res = applyAction(this.snap.gameState, engineAction);
    if (!res.ok) {
      sendMsg(conn, {
        type: 'ACTION_REJECTED',
        error: res.error,
        stepId: this.snap.gameState.stepId,
      });
      return;
    }

    this.snap.gameState = res.state;

    if (res.state.phase === 'gameOver') {
      await this.handleReachedGameOver();
    } else {
      const graceMs = computeAnimationGraceMs(res.events);
      this.recomputeDeadlines(prevPhase, prevTurn, graceMs);
      await this.drainAutopilotSeats();
    }

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleSetPauseOffers(
    conn: RoomConnection,
    paused: boolean,
  ): Promise<void> {
    const member = this.getConnectionMember(conn);
    if (!member) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_JOINED',
        error: 'Join the room first.',
      });
      return;
    }
    member.pauseOffers = paused;
    await this.persist();
    this.broadcastAll();
  }

  private async handlePause(conn: RoomConnection): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can pause the game.',
      });
      return;
    }
    if (this.snap.stage !== 'IN_PROGRESS') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_IN_PROGRESS',
        error: 'Game is not in progress.',
      });
      return;
    }
    if (this.snap.paused) return;

    const nowMs = this.now();
    const remaining: Record<number, number> = {};
    for (const [seatStr, entry] of Object.entries(this.snap.deadlines)) {
      remaining[Number(seatStr)] = Math.max(1, entry.deadlineAt - nowMs);
    }
    this.snap.paused = true;
    this.snap.pausedRemainingMs = remaining;

    await this.persist();
    await this.syncAlarm();
    this.broadcastAll();
  }

  private async handleResume(conn: RoomConnection): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can resume the game.',
      });
      return;
    }
    if (this.snap.stage !== 'IN_PROGRESS' || !this.snap.paused) return;

    const nowMs = this.now();
    const stepId = this.snap.gameState?.stepId ?? 0;
    const restored: Record<number, SeatDeadlineEntry> = {};
    if (this.snap.pausedRemainingMs) {
      for (const [seatStr, remMs] of Object.entries(
        this.snap.pausedRemainingMs,
      )) {
        restored[Number(seatStr)] = {
          deadlineAt: nowMs + Math.max(1, remMs),
          stepId,
        };
      }
    }
    this.snap.paused = false;
    this.snap.pausedRemainingMs = null;
    this.snap.deadlines = restored;

    await this.drainAutopilotSeats();
    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleSetAutopilot(
    conn: RoomConnection,
    seat: number,
    enabled: boolean,
  ): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can switch a seat to autopilot.',
      });
      return;
    }
    if (this.snap.stage !== 'IN_PROGRESS' || !this.snap.gameState) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_IN_PROGRESS',
        error: 'Game is not in progress.',
      });
      return;
    }
    const target = this.findMemberBySeat(seat);
    if (!target) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'INVALID_SEAT',
        error: `No player seated at seat ${seat}.`,
      });
      return;
    }
    if (enabled && target.connected) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SEAT_CONNECTED',
        error: 'Only a disconnected seat can be switched to autopilot.',
      });
      return;
    }

    target.autopilot = enabled;
    if (enabled && !this.snap.paused) {
      await this.drainAutopilotSeats();
    } else if (!enabled && !this.snap.paused) {
      this.refreshDeadlinesOnConnectivityChange();
    }

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  private async handleEndGame(conn: RoomConnection): Promise<void> {
    const actor = this.getConnectionMember(conn);
    if (!actor || !actor.isHost) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'HOST_ONLY',
        error: 'Only the host can end the game.',
      });
      return;
    }
    if (this.snap.stage !== 'IN_PROGRESS') {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'NOT_IN_PROGRESS',
        error: 'Game is not in progress.',
      });
      return;
    }

    // Moves to final "ended by host" state; NO stats recorded!
    this.snap.stage = 'ENDED_BY_HOST';
    this.snap.paused = false;
    this.snap.deadlines = {};
    this.snap.pausedRemainingMs = null;
    this.snap.expireAt = this.now() + this.gameOverExpireMs;
    this.pushNotice(null, 'Game ended by host.');

    await this.persist();
    await this.syncAlarm();
    await this.syncRegistry();
    this.broadcastAll();
  }

  // ---- Internal helpers ----

  private async handleReachedGameOver(): Promise<void> {
    const gs = this.snap.gameState!;
    this.snap.stage = 'GAME_OVER';
    this.snap.paused = false;
    this.snap.deadlines = {};
    this.snap.pausedRemainingMs = null;
    this.snap.expireAt = this.now() + this.gameOverExpireMs;

    if (!this.snap.statsRecorded && this.onGameOver && gs.winner !== null) {
      this.snap.statsRecorded = true;
      const nowMs = this.now();
      const durationMs =
        this.snap.startedAt !== null
          ? Math.max(0, nowMs - this.snap.startedAt)
          : 0;

      const players: MatchSeatStatCommit[] = gs.players.map((p) => {
        const member = this.findMemberBySeat(p.seat);
        const vpCards = p.devCards.filter(
          (c) => c.type === 'victoryPoint',
        ).length;
        return {
          seat: p.seat,
          accountId: member?.accountId ?? null,
          displayName: member?.name ?? `Seat ${p.seat + 1}`,
          finalPoints: p.totalPoints,
          victoryPointCards: vpCards,
          longestRoad: gs.longestRoad.holder === p.seat,
          largestArmy: gs.largestArmy.holder === p.seat,
          knightsPlayed: p.knightsPlayed,
          stats: gs.stats.players[p.seat]!,
        };
      });

      await this.onGameOver({
        playedAt: nowMs,
        seats: gs.config.seats,
        layout: gs.config.layout,
        fiveSixRule: gs.config.fiveSixRule,
        winnerSeat: gs.winner,
        turns: gs.turnNumber,
        durationMs,
        players,
      });
    }
  }

  private async drainAutopilotSeats(): Promise<void> {
    if (this.snap.paused) return;
    let steps = 0;

    while (
      this.snap.stage === 'IN_PROGRESS' &&
      this.snap.gameState &&
      steps < MAX_AUTOPILOT_DRAIN_STEPS
    ) {
      const gs = this.snap.gameState;
      const autoMember = this.snap.members.find(
        (m) =>
          m.seat !== null &&
          m.autopilot &&
          defaultActionFor(gs, m.seat) !== null,
      );
      if (!autoMember || autoMember.seat === null) break;

      const def = defaultActionFor(gs, autoMember.seat);
      if (!def) break;

      const prevPhase = gs.phase;
      const prevTurn = gs.turnNumber;
      const res = applyAction(gs, def);
      if (!res.ok) break;

      this.snap.gameState = res.state;
      steps++;
      this.pushNotice(
        autoMember.seat,
        `${autoMember.name} (autopilot) played.`,
      );

      if (res.state.phase === 'gameOver') {
        await this.handleReachedGameOver();
        break;
      }

      const graceMs = computeAnimationGraceMs(res.events);
      this.recomputeDeadlines(prevPhase, prevTurn, graceMs);
    }
  }

  private recomputeDeadlines(
    prevPhase: GameState['phase'] | null,
    prevTurnNumber: number,
    animationGraceMs: number,
  ): void {
    const gs = this.snap.gameState;
    if (this.snap.stage !== 'IN_PROGRESS' || !gs) {
      this.snap.deadlines = {};
      return;
    }

    const nowMs = this.now();
    const prevDeadlines = this.snap.deadlines;
    const nextDeadlines: Record<number, SeatDeadlineEntry> = {};
    const baseMs = phaseBaseTimerMs(gs.phase, this.snap.settings);

    for (let seat = 0; seat < gs.config.seats; seat++) {
      if (defaultActionFor(gs, seat) === null) continue;
      const member = this.findMemberBySeat(seat);
      const isDisconnected = member ? !member.connected : false;
      const prevEntry = prevDeadlines[seat];

      if (
        gs.phase === 'main' &&
        prevPhase === 'main' &&
        gs.turnNumber === prevTurnNumber &&
        prevEntry
      ) {
        // Same turn's main phase: keep running deadline + animation grace.
        nextDeadlines[seat] = {
          deadlineAt: prevEntry.deadlineAt + animationGraceMs,
          stepId: gs.stepId,
        };
      } else if (
        gs.phase === 'discard' &&
        prevPhase === 'discard' &&
        prevEntry
      ) {
        // Simultaneous discard: preserve remaining seats' existing deadlines.
        nextDeadlines[seat] = {
          deadlineAt: prevEntry.deadlineAt,
          stepId: gs.stepId,
        };
      } else if (baseMs !== null) {
        nextDeadlines[seat] = {
          deadlineAt: nowMs + baseMs + animationGraceMs,
          stepId: gs.stepId,
        };
      } else if (isDisconnected) {
        nextDeadlines[seat] = {
          deadlineAt: nowMs + this.disconnectedGraceMs + animationGraceMs,
          stepId: gs.stepId,
        };
      }
    }

    this.snap.deadlines = nextDeadlines;
    this.snap.mainDeadlineTurn = gs.phase === 'main' ? gs.turnNumber : null;
  }

  private refreshDeadlinesOnConnectivityChange(): void {
    const gs = this.snap.gameState;
    if (this.snap.stage !== 'IN_PROGRESS' || !gs || this.snap.paused) return;

    const nowMs = this.now();
    const baseMs = phaseBaseTimerMs(gs.phase, this.snap.settings);
    const nextDeadlines: Record<number, SeatDeadlineEntry> = {
      ...this.snap.deadlines,
    };

    for (let seat = 0; seat < gs.config.seats; seat++) {
      if (defaultActionFor(gs, seat) === null) {
        delete nextDeadlines[seat];
        continue;
      }
      const member = this.findMemberBySeat(seat);
      const isDisconnected = member ? !member.connected : false;

      if (baseMs === null) {
        // Phase timer is off: disconnected seats get 60s grace, connected seats have none.
        if (isDisconnected && !nextDeadlines[seat]) {
          nextDeadlines[seat] = {
            deadlineAt: nowMs + this.disconnectedGraceMs,
            stepId: gs.stepId,
          };
        } else if (!isDisconnected) {
          delete nextDeadlines[seat];
        }
      }
    }

    this.snap.deadlines = nextDeadlines;
  }

  private async syncAlarm(): Promise<void> {
    const candidates: number[] = [];
    if (this.snap.expireAt !== null) {
      candidates.push(this.snap.expireAt);
    }
    if (this.snap.stage === 'IN_PROGRESS' && !this.snap.paused) {
      for (const entry of Object.values(this.snap.deadlines)) {
        candidates.push(entry.deadlineAt);
      }
    }

    if (candidates.length === 0) {
      await this.storage.deleteAlarm();
    } else {
      const nearest = Math.min(...candidates);
      await this.storage.setAlarm(nearest);
    }
  }

  private async persist(): Promise<void> {
    await this.storage.put(STORAGE_KEY_SNAPSHOT, this.snap);
  }

  private async syncRegistry(): Promise<void> {
    if (!this.onRegistrySync) return;
    const players: AdminRoomPlayerInfo[] = this.snap.members.map((m) => ({
      name: m.name,
      color: m.color,
      connected: m.connected,
      isHost: m.isHost,
    }));
    const members: RoomRegistryMember[] = this.snap.members.map((m) => ({
      memberId: m.memberId,
      accountId: m.accountId,
      sessionToken: m.sessionToken,
    }));

    const snapshot: RoomRegistrySnapshot = {
      roomCode: this.roomCode,
      status: this.snap.stage as RoomRegistryStatus,
      phase: this.snap.gameState?.phase ?? 'lobby',
      turnNumber: this.snap.gameState?.turnNumber ?? 0,
      players,
      lastActivityAt: this.snap.lastActivityAt,
      members,
    };
    await this.onRegistrySync(snapshot);
  }

  private checkChatRateLimit(connId: string): boolean {
    const nowMs = this.now();
    const bucket = this.chatRateBuckets.get(connId) ?? [];
    const recent = bucket.filter((ts) => nowMs - ts < CHAT_RATE_WINDOW_MS);
    if (recent.length >= MAX_CHAT_MESSAGES_PER_WINDOW) {
      this.chatRateBuckets.set(connId, recent);
      return false;
    }
    recent.push(nowMs);
    this.chatRateBuckets.set(connId, recent);
    return true;
  }

  private async handleChat(conn: RoomConnection, text: string): Promise<void> {
    const member = this.getConnectionMember(conn);
    if (!member) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'SPECTATOR_CANNOT_CHAT',
        error: 'Spectators cannot send chat messages.',
      });
      return;
    }

    if (!this.checkChatRateLimit(conn.id)) {
      sendMsg(conn, {
        type: 'ERROR',
        code: 'CHAT_RATE_LIMITED',
        error: 'Too many chat messages. Please wait a few seconds.',
      });
      return;
    }

    const entry: RoomChatMessage = {
      id: this.snap.nextChatId++,
      at: this.now(),
      seat: member.seat,
      memberId: member.memberId,
      name: member.name,
      text,
    };

    this.snap.chat.push(entry);
    if (this.snap.chat.length > MAX_CHAT_HISTORY) {
      this.snap.chat = this.snap.chat.slice(-MAX_CHAT_HISTORY);
    }

    await this.persist();
    this.broadcastAll();
  }

  private pushNotice(seat: number | null, message: string): void {
    const notice: RoomSystemNotice = {
      id: this.snap.nextNoticeId++,
      at: this.now(),
      seat,
      message,
    };
    this.snap.notices.push(notice);
    if (this.snap.notices.length > MAX_NOTICES) {
      this.snap.notices = this.snap.notices.slice(-MAX_NOTICES);
    }
  }

  private computeStartReadiness(): { canStart: boolean; reason: string | null } {
    if (this.snap.stage !== 'LOBBY') {
      return { canStart: false, reason: 'Game already started.' };
    }
    if (this.snap.members.length < MIN_ROOM_MEMBERS) {
      return {
        canStart: false,
        reason: `Need at least ${MIN_ROOM_MEMBERS} players to start.`,
      };
    }
    const unready = this.snap.members.filter((m) => !m.ready);
    if (unready.length > 0) {
      return {
        canStart: false,
        reason: 'Waiting for all players to be ready.',
      };
    }
    return { canStart: true, reason: null };
  }

  private buildPublicRoomInfo(): PublicRoomInfo {
    const { canStart, reason } = this.computeStartReadiness();
    const spectatorCount = Array.from(this.getConnections()).filter(
      (c) => c.getMeta()?.isSpectator,
    ).length;

    const members: PublicRoomMember[] = this.snap.members.map((m) => ({
      memberId: m.memberId,
      name: m.name,
      color: m.color,
      seat: m.seat,
      isHost: m.isHost,
      ready: m.ready,
      connected: m.connected,
      autopilot: m.autopilot,
      pauseOffers: m.pauseOffers,
      isLoggedIn: m.accountId !== null,
    }));

    return {
      roomCode: this.roomCode,
      stage: this.snap.stage,
      settings: { ...this.snap.settings },
      showFiveSixRule: this.snap.members.length >= 5,
      canStart,
      startDisabledReason: reason,
      paused: this.snap.paused,
      spectatorCount,
      members,
      notices: [...this.snap.notices],
      chat: [...this.snap.chat],
    };
  }

  private buildDeadlineInfo(): RoomDeadlineInfo | null {
    if (this.snap.stage !== 'IN_PROGRESS') return null;
    const nowMs = this.now();
    const seats: SeatDeadlineInfo[] = [];

    if (this.snap.paused && this.snap.pausedRemainingMs) {
      for (const [seatStr, remMs] of Object.entries(
        this.snap.pausedRemainingMs,
      )) {
        seats.push({
          seat: Number(seatStr),
          deadlineAt: nowMs + remMs,
          remainingMs: remMs,
        });
      }
    } else {
      for (const [seatStr, entry] of Object.entries(this.snap.deadlines)) {
        seats.push({
          seat: Number(seatStr),
          deadlineAt: entry.deadlineAt,
          remainingMs: Math.max(0, entry.deadlineAt - nowMs),
        });
      }
    }

    if (seats.length === 0) return null;
    seats.sort((a, b) => a.deadlineAt - b.deadlineAt);
    return {
      nextAt: this.snap.paused ? null : seats[0]!.deadlineAt,
      paused: this.snap.paused,
      seats,
    };
  }

  private buildViewerIdentity(conn: RoomConnection): ViewerIdentity {
    const member = this.getConnectionMember(conn);
    if (member) {
      return {
        memberId: member.memberId,
        seat: member.seat,
        isHost: member.isHost,
        isSpectator: false,
        rejoinCode: member.rejoinCode,
      };
    }
    return {
      memberId: null,
      seat: null,
      isHost: false,
      isSpectator: Boolean(conn.getMeta()?.isSpectator),
      rejoinCode: null,
    };
  }

  private sendToConnection(
    conn: RoomConnection,
    precomputedRoom?: PublicRoomInfo,
    precomputedDeadline?: RoomDeadlineInfo | null,
  ): void {
    const room = precomputedRoom ?? this.buildPublicRoomInfo();
    const you = this.buildViewerIdentity(conn);

    if (this.snap.stage === 'LOBBY' || !this.snap.gameState) {
      sendMsg(conn, { type: 'ROOM', room, you });
      return;
    }

    const viewer = you.seat !== null ? you.seat : 'spectator';
    const view = projectStateForPlayer(this.snap.gameState, viewer);
    const legal =
      you.seat !== null && this.snap.stage === 'IN_PROGRESS'
        ? legalActions(this.snap.gameState, you.seat)
        : null;
    const deadline =
      precomputedDeadline !== undefined
        ? precomputedDeadline
        : this.buildDeadlineInfo();

    sendMsg(conn, {
      type: 'STATE',
      view,
      legal,
      room,
      you,
      deadline,
    });
  }

  private broadcastAll(): void {
    const room = this.buildPublicRoomInfo();
    const deadline = this.buildDeadlineInfo();
    for (const conn of this.getConnections()) {
      this.sendToConnection(conn, room, deadline);
    }
  }

  private getConnectionMember(conn: RoomConnection): StoredMember | undefined {
    const memberId = conn.getMeta()?.memberId;
    if (!memberId) return undefined;
    return this.findMemberById(memberId);
  }

  private findMemberById(memberId: string): StoredMember | undefined {
    return this.snap.members.find((m) => m.memberId === memberId);
  }

  private findMemberBySeat(seat: number): StoredMember | undefined {
    return this.snap.members.find((m) => m.seat === seat);
  }

  private generateUniqueRejoinCode(): string {
    for (let i = 0; i < 16; i++) {
      const candidate = generateRejoinCode();
      if (!this.snap.members.some((m) => m.rejoinCode === candidate)) {
        return candidate;
      }
    }
    return generateRejoinCode();
  }
}
