import {
  nextFloat,
  nextInt,
  sampleRandomDiscard,
} from '@catan/engine';
import {
  BUILD_COSTS,
  RESOURCES,
  emptyResources,
  hasResources,
  type ClientGameAction,
  type ClientMessage,
  type FiveSixRule,
  type LegalActionsResult,
  type PlayerView,
  type PublicRoomInfo,
  type Resource,
  type RoomDeadlineInfo,
  type SeatColor,
  type ServerMessage,
  type ViewerIdentity,
} from '@catan/shared';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from './room-host.js';

const COLORS: readonly SeatColor[] = [
  'red',
  'blue',
  'orange',
  'white',
  'green',
  'brown',
];

class FastMemoryStorage implements RoomStorageAdapter {
  private map = new Map<string, unknown>();
  public alarmAt: number | null = null;
  async get<T>(key: string): Promise<T | undefined> {
    return this.map.get(key) as T | undefined;
  }
  async put<T>(key: string, value: T): Promise<void> {
    this.map.set(key, value);
  }
  async setAlarm(timestampMs: number): Promise<void> {
    this.alarmAt = timestampMs;
  }
  async deleteAlarm(): Promise<void> {
    this.alarmAt = null;
  }
}

class SimSocket implements RoomConnection {
  public meta: ConnectionMeta | null = null;
  public closed = false;
  public latestRoom: PublicRoomInfo | null = null;
  public latestView: PlayerView | null = null;
  public latestLegal: LegalActionsResult | null = null;
  public latestYou: ViewerIdentity | null = null;
  public latestDeadline: RoomDeadlineInfo | null = null;
  public rejectedCount = 0;
  public messagesChecked = 0;
  public onServerMessage?: (msg: ServerMessage, raw: string) => void;

  constructor(public readonly id: string) {}

  send(payload: string): void {
    const parsed = JSON.parse(payload) as ServerMessage;
    if (parsed.type === 'ROOM') {
      this.latestRoom = parsed.room;
      this.latestYou = parsed.you;
    } else if (parsed.type === 'STATE') {
      this.latestRoom = parsed.room;
      this.latestView = parsed.view;
      this.latestLegal = parsed.legal;
      this.latestYou = parsed.you;
      this.latestDeadline = parsed.deadline;
    } else if (parsed.type === 'ACTION_REJECTED') {
      this.rejectedCount++;
    }
    this.onServerMessage?.(parsed, payload);
    this.messagesChecked++;
  }

  close(): void {
    this.closed = true;
  }

  getMeta(): ConnectionMeta | null {
    return this.meta;
  }

  setMeta(meta: ConnectionMeta): void {
    this.meta = meta;
  }
}

function pickOne<T>(
  items: readonly T[],
  seed: number,
): { item: T; nextSeed: number } {
  const res = nextInt(seed, items.length);
  return { item: items[res.value]!, nextSeed: res.nextSeed };
}

function pickClientAction(
  sock: SimSocket,
  botSeed: number,
  allowTrade: boolean,
): { action: ClientGameAction | null; nextSeed: number } {
  const view = sock.latestView;
  const legal = sock.latestLegal;
  const self = view?.self;
  if (!view || !legal || !self) return { action: null, nextSeed: botSeed };

  let seed = botSeed;

  if (legal.mustDiscard !== undefined) {
    const disc = sampleRandomDiscard(self.resources, legal.mustDiscard, seed);
    return {
      action: { type: 'DISCARD', cards: disc.cards, stepId: view.stepId },
      nextSeed: disc.nextSeed,
    };
  }

  const nonFlags = legal.actions.filter(
    (a) => a.type !== 'FLAG_SPECIAL_BUILD' && a.type !== 'UNFLAG_SPECIAL_BUILD',
  );

  if (view.phase === 'main' && self.seat !== view.activeSeat) {
    const resp = nonFlags.filter((a) => a.type === 'RESPOND_TRADE');
    const r = nextFloat(seed);
    seed = r.nextSeed;
    if (legal.canCounterOfferId && r.value < 0.15) {
      const held = RESOURCES.filter((res) => self.resources[res] > 0);
      if (held.length > 0) {
        const g = pickOne(held, seed);
        seed = g.nextSeed;
        const askPool = RESOURCES.filter((res) => res !== g.item);
        const a = pickOne(askPool, seed);
        seed = a.nextSeed;
        const give = emptyResources();
        give[g.item] = 1;
        const ask = emptyResources();
        ask[a.item] = 1;
        return {
          action: {
            type: 'RESPOND_TRADE',
            offerId: legal.canCounterOfferId,
            response: { counter: { give, ask } },
          },
          nextSeed: seed,
        };
      }
    }
    if (resp.length > 0) {
      const accept = resp.find(
        (a) => a.type === 'RESPOND_TRADE' && a.response === 'accept',
      );
      const decline = resp.find(
        (a) => a.type === 'RESPOND_TRADE' && a.response === 'decline',
      );
      const r2 = nextFloat(seed);
      seed = r2.nextSeed;
      if (accept && r2.value < 0.35) {
        return { action: accept as ClientGameAction, nextSeed: seed };
      }
      if (decline) {
        return { action: decline as ClientGameAction, nextSeed: seed };
      }
    }
    return { action: null, nextSeed: seed };
  }

  if (nonFlags.length === 0) return { action: null, nextSeed: seed };

  if (
    view.phase === 'setupSettlement' ||
    view.phase === 'setupRoad' ||
    view.phase === 'moveRobber' ||
    view.phase === 'steal' ||
    view.phase === 'freeRoads'
  ) {
    const p = pickOne(nonFlags, seed);
    return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
  }

  if (view.phase === 'beforeRoll') {
    const devPlays = nonFlags.filter((a) => a.type !== 'ROLL_DICE');
    if (devPlays.length > 0) {
      const r = nextFloat(seed);
      seed = r.nextSeed;
      if (r.value < 0.5) {
        const p = pickOne(devPlays, seed);
        return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
      }
    }
    const roll = nonFlags.find((a) => a.type === 'ROLL_DICE')!;
    return { action: roll as ClientGameAction, nextSeed: seed };
  }

  const cities = nonFlags.filter((a) => a.type === 'UPGRADE_CITY');
  if (cities.length > 0) {
    const p = pickOne(cities, seed);
    return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
  }
  const settlements = nonFlags.filter((a) => a.type === 'PLACE_SETTLEMENT');
  if (settlements.length > 0) {
    const p = pickOne(settlements, seed);
    return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
  }
  const devBuys = nonFlags.filter((a) => a.type === 'BUY_DEV_CARD');
  if (devBuys.length > 0) {
    return { action: devBuys[0]! as ClientGameAction, nextSeed: seed };
  }
  const confirms = nonFlags.filter((a) => a.type === 'CONFIRM_TRADE');
  if (confirms.length > 0) {
    const p = pickOne(confirms, seed);
    return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
  }
  const devPlays = nonFlags.filter(
    (a) =>
      a.type === 'PLAY_KNIGHT' ||
      a.type === 'PLAY_ROAD_BUILDING' ||
      a.type === 'PLAY_YEAR_OF_PLENTY' ||
      a.type === 'PLAY_MONOPOLY',
  );
  if (devPlays.length > 0) {
    const p = pickOne(devPlays, seed);
    return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
  }
  const roads = nonFlags.filter((a) => a.type === 'PLACE_ROAD');
  if (roads.length > 0) {
    const r = nextFloat(seed);
    seed = r.nextSeed;
    if (r.value < 0.75) {
      const p = pickOne(roads, seed);
      return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
    }
  }

  const bankTrades = nonFlags.filter((a) => a.type === 'BANK_TRADE');
  if (bankTrades.length > 0) {
    const wanted: Resource[] = [];
    if (self.resources.ore < 3) wanted.push('ore');
    if (self.resources.grain < 2) wanted.push('grain');
    if (self.resources.brick < 1) wanted.push('brick');
    if (self.resources.lumber < 1) wanted.push('lumber');
    if (self.resources.wool < 1) wanted.push('wool');
    const targeted = bankTrades.filter(
      (a) => a.type === 'BANK_TRADE' && wanted.includes(a.receive),
    );
    const pool = targeted.length > 0 ? targeted : bankTrades;
    const p = pickOne(pool, seed);
    return { action: p.item as ClientGameAction, nextSeed: p.nextSeed };
  }

  if (
    view.phase === 'main' &&
    legal.canProposeTrade &&
    view.currentTrade === null &&
    allowTrade
  ) {
    const held = RESOURCES.filter((res) => self.resources[res] > 0);
    if (held.length > 0) {
      const g = pickOne(held, seed);
      seed = g.nextSeed;
      const askPool = RESOURCES.filter((res) => res !== g.item);
      const a = pickOne(askPool, seed);
      seed = a.nextSeed;
      const give = emptyResources();
      give[g.item] = 1;
      const ask = emptyResources();
      ask[a.item] = 1;
      return {
        action: {
          type: 'PROPOSE_TRADE',
          give,
          ask,
          askWildcard: 0,
          stepId: view.stepId,
        },
        nextSeed: seed,
      };
    }
  }

  const endAction = nonFlags.find(
    (a) =>
      a.type === 'END_TURN' ||
      a.type === 'END_PAIRED_ACTION' ||
      a.type === 'END_SPECIAL_BUILD',
  );
  if (endAction) {
    return { action: endAction as ClientGameAction, nextSeed: seed };
  }

  const fallback = pickOne(nonFlags, seed);
  return { action: fallback.item as ClientGameAction, nextSeed: fallback.nextSeed };
}

export function assertProtocolMessageZeroLeak(
  msg: ServerMessage,
  rawPayload: string,
  viewerSeat: number | null,
  allRejoinCodes: ReadonlyMap<number, string>,
  checkedLogLen: { value: number },
): void {
  const raw = msg as unknown as Record<string, unknown>;
  if ('gameState' in raw) throw new Error('Leaked gameState');
  if ('rngSeed' in raw) throw new Error('Leaked rngSeed');
  if ('roomSeed' in raw) throw new Error('Leaked roomSeed');
  if ('devDeck' in raw) throw new Error('Leaked devDeck');
  if (
    rawPayload.includes('"rngSeed"') ||
    rawPayload.includes('"roomSeed"') ||
    rawPayload.includes('"devDeck"')
  ) {
    throw new Error('Leaked secret key in raw WebSocket payload');
  }

  if (msg.type === 'ROOM' || msg.type === 'STATE') {
    for (const m of msg.room.members) {
      const mr = m as unknown as Record<string, unknown>;
      if ('rejoinCode' in mr || 'sessionToken' in mr || 'accountId' in mr) {
        throw new Error('Leaked private member field in public room info');
      }
    }
    if (msg.you.rejoinCode !== null) {
      for (const [seat, code] of allRejoinCodes.entries()) {
        if (seat !== viewerSeat && msg.you.rejoinCode === code) {
          throw new Error('Leaked another player rejoinCode');
        }
      }
    }
  }

  if (msg.type === 'STATE') {
    const view: PlayerView = msg.view;
    const vr = view as unknown as Record<string, unknown>;
    if ('rngSeed' in vr) throw new Error('Leaked view.rngSeed');
    if ('devDeck' in vr) throw new Error('Leaked view.devDeck');
    if ('seed' in (view.config as unknown as Record<string, unknown>)) {
      throw new Error('Leaked view.config.seed');
    }
    if (view.phase !== 'gameOver' && view.finalStats !== null) {
      throw new Error('Leaked finalStats before gameOver');
    }

    for (const p of view.players) {
      const pr = p as unknown as Record<string, unknown>;
      if ('resources' in pr || 'devCards' in pr) {
        throw new Error(`Leaked private hand/devCards on player ${p.seat}`);
      }
      if (
        view.phase !== 'gameOver' &&
        ('totalPoints' in pr || 'victoryPointCards' in pr)
      ) {
        throw new Error(`Leaked hidden VP on player ${p.seat}`);
      }
    }

    if (viewerSeat === null) {
      if (view.self !== null || msg.legal !== null) {
        throw new Error('Leaked self or legal actions to spectator');
      }
    } else if (view.self && view.self.seat !== viewerSeat) {
      throw new Error('Leaked wrong seat self hand');
    }

    for (let i = checkedLogLen.value; i < view.log.length; i++) {
      const entry = view.log[i]!;
      if (entry.payload.type === 'steal') {
        const { thief, victim, resource } = entry.payload;
        if (
          viewerSeat === null ||
          (viewerSeat !== thief && viewerSeat !== victim)
        ) {
          if (resource !== null) {
            throw new Error('Leaked steal resource to third party / spectator');
          }
        } else if (typeof resource !== 'string') {
          throw new Error('Missing steal resource for thief/victim');
        }
      }
    }
    checkedLogLen.value = view.log.length;
  }
}

export interface ServerSimGameResult {
  readonly turns: number;
  readonly hitTurnCap: boolean;
  readonly rejections: number;
  readonly staleRejected: boolean;
  readonly messagesChecked: number;
}

export async function runFullGameThroughRoomHost(opts: {
  readonly seats: number;
  readonly fiveSixRule: FiveSixRule;
  readonly seed: number;
  readonly maxTurns?: number;
  readonly sendStaleProbe?: boolean;
}): Promise<ServerSimGameResult> {
  const maxTurns = opts.maxTurns ?? 2000;
  const storage = new FastMemoryStorage();
  const sockets = new Map<string, SimSocket>();
  let clock = 100_000;
  let sockSeq = 1;

  const host = new RoomHost({
    roomCode: 'SIMRMM',
    storage,
    getConnections: () =>
      Array.from(sockets.values()).filter((s) => !s.closed),
    now: () => clock,
    seed: opts.seed,
  });

  const allRejoinCodes = new Map<number, string>();
  const openSocket = async (): Promise<SimSocket> => {
    const sock = new SimSocket(`sock_${sockSeq++}`);
    const checkedLogLen = { value: 0 };
    sock.onServerMessage = (msg, raw) => {
      const seat = sock.latestYou?.seat ?? null;
      assertProtocolMessageZeroLeak(
        msg,
        raw,
        seat,
        allRejoinCodes,
        checkedLogLen,
      );
    };
    sockets.set(sock.id, sock);
    await host.onConnect(sock);
    return sock;
  };
  const send = async (sock: SimSocket, msg: ClientMessage): Promise<void> => {
    await host.onMessage(sock, JSON.stringify(msg));
  };

  const seatSockets: SimSocket[] = [];
  for (let i = 0; i < opts.seats; i++) {
    const sock = await openSocket();
    await send(sock, {
      type: 'HELLO',
      sessionToken: `tok_sim_${opts.seed}_${i}`,
    });
    await send(sock, { type: 'JOIN', name: `Bot${i + 1}`, color: COLORS[i]! });
    seatSockets.push(sock);
  }

  await send(seatSockets[0]!, {
    type: 'UPDATE_SETTINGS',
    settings: { fiveSixRule: opts.fiveSixRule },
  });
  for (const s of seatSockets) {
    await send(s, { type: 'TOGGLE_READY', ready: true });
  }
  await send(seatSockets[0]!, { type: 'START' });

  for (const s of seatSockets) {
    if (
      s.latestYou?.seat !== null &&
      s.latestYou?.seat !== undefined &&
      s.latestYou.rejoinCode
    ) {
      allRejoinCodes.set(s.latestYou.seat, s.latestYou.rejoinCode);
    }
  }

  // Live spectator connected for entire match
  const spectator = await openSocket();
  await send(spectator, {
    type: 'HELLO',
    sessionToken: `tok_spec_${opts.seed}`,
  });

  const socketForSeat = (seat: number): SimSocket => {
    const found = seatSockets.find((s) => s.latestYou?.seat === seat);
    if (!found) throw new Error(`No socket for seat ${seat}`);
    return found;
  };

  let botSeed = (opts.seed ^ 0x51f15e) | 0;
  let lastTurn = 0;
  let actionsThisTurn = 0;
  let wantTradeThisTurn = false;
  let proposedTradeThisTurn = false;
  let staleProbeDone = false;
  let staleRejected = false;
  let hitTurnCap = false;

  while (seatSockets[0]!.latestView!.phase !== 'gameOver') {
    clock += 200;
    const view = seatSockets[0]!.latestView!;
    if (view.turnNumber > maxTurns) {
      hitTurnCap = true;
      break;
    }

    if (view.turnNumber !== lastTurn) {
      lastTurn = view.turnNumber;
      actionsThisTurn = 0;
      proposedTradeThisTurn = false;
      const tr = nextFloat(botSeed);
      botSeed = tr.nextSeed;
      wantTradeThisTurn = tr.value < 0.1;
    }

    if (opts.sendStaleProbe && !staleProbeDone && view.phase === 'beforeRoll') {
      staleProbeDone = true;
      const actSock = socketForSeat(view.activeSeat);
      const before = actSock.rejectedCount;
      await send(actSock, {
        type: 'ACTION',
        action: { type: 'ROLL_DICE', stepId: Math.max(0, view.stepId - 1) },
      });
      staleRejected = actSock.rejectedCount === before + 1;
    }

    let actorSock: SimSocket;
    let chosen: ClientGameAction | null = null;

    if (view.phase === 'discard') {
      const seat = Object.keys(view.pendingDiscards)
        .map(Number)
        .sort((a, b) => a - b)[0]!;
      actorSock = socketForSeat(seat);
      const pick = pickClientAction(actorSock, botSeed, false);
      botSeed = pick.nextSeed;
      chosen = pick.action;
    } else if (view.phase === 'main' && view.currentTrade) {
      const pending = view.currentTrade.toSeats.find(
        (s) => view.currentTrade!.responses[s] === 'pending',
      );
      if (pending !== undefined) {
        actorSock = socketForSeat(pending);
        const pick = pickClientAction(actorSock, botSeed, false);
        botSeed = pick.nextSeed;
        chosen = pick.action;
      } else {
        actorSock = socketForSeat(view.activeSeat);
        const confirms = actorSock.latestLegal!.actions.filter(
          (a) => a.type === 'CONFIRM_TRADE',
        );
        if (confirms.length > 0 && actionsThisTurn < 15) {
          const p = pickOne(confirms, botSeed);
          botSeed = p.nextSeed;
          chosen = p.item as ClientGameAction;
        } else {
          chosen = {
            type: 'CANCEL_TRADE',
            offerId: view.currentTrade.id,
            stepId: view.stepId,
          };
        }
      }
    } else {
      if (
        view.phase === 'main' &&
        opts.seats >= 5 &&
        opts.fiveSixRule === 'specialBuild' &&
        actionsThisTurn === 0
      ) {
        for (const s of seatSockets) {
          const seat = s.latestYou!.seat!;
          if (seat === view.currentPlayer) continue;
          const hand = s.latestView!.self!.resources;
          const canAfford =
            hasResources(hand, BUILD_COSTS.city) ||
            hasResources(hand, BUILD_COSTS.settlement) ||
            hasResources(hand, BUILD_COSTS.devCard) ||
            hasResources(hand, BUILD_COSTS.road);
          const hasFlag = s.latestLegal!.actions.some(
            (a) => a.type === 'FLAG_SPECIAL_BUILD',
          );
          if (canAfford && hasFlag) {
            await send(s, {
              type: 'ACTION',
              action: { type: 'FLAG_SPECIAL_BUILD' },
            });
          }
        }
      }

      actorSock = socketForSeat(view.activeSeat);
      if (actionsThisTurn >= 20) {
        if (view.phase === 'main') {
          chosen = { type: 'END_TURN', stepId: view.stepId };
        } else if (view.phase === 'pairedAction') {
          chosen = { type: 'END_PAIRED_ACTION', stepId: view.stepId };
        } else if (view.phase === 'specialBuild') {
          chosen = { type: 'END_SPECIAL_BUILD', stepId: view.stepId };
        }
      }

      if (!chosen) {
        const pick = pickClientAction(
          actorSock,
          botSeed,
          wantTradeThisTurn && !proposedTradeThisTurn,
        );
        botSeed = pick.nextSeed;
        chosen = pick.action;
        if (chosen?.type === 'PROPOSE_TRADE') {
          proposedTradeThisTurn = true;
        }
      }
    }

    if (!chosen) {
      throw new Error(`No client action chosen for phase=${view.phase}`);
    }

    await send(actorSock, { type: 'ACTION', action: chosen });
    actionsThisTurn++;
  }

  const totalRejections = seatSockets.reduce(
    (sum, s) => sum + s.rejectedCount,
    0,
  );
  const unexpectedRejections = opts.sendStaleProbe
    ? totalRejections - (staleRejected ? 1 : 0)
    : totalRejections;

  const messagesChecked = Array.from(sockets.values()).reduce(
    (sum, s) => sum + s.messagesChecked,
    0,
  );

  return {
    turns: hitTurnCap ? maxTurns : seatSockets[0]!.latestView!.turnNumber,
    hitTurnCap,
    rejections: unexpectedRejections,
    staleRejected,
    messagesChecked,
  };
}
