import {
  BUILD_COSTS,
  RESOURCES,
  emptyResources,
  hasResources,
  totalResources,
  type GameAction,
  type GameState,
  type Resource,
} from '@catan/shared';
import { legalActions, sampleRandomDiscard } from '../legal.js';
import { applyAction } from '../reducer.js';
import { nextFloat, nextInt } from '../rng.js';
import { createGame, type CreateGameOptions } from '../setup.js';

function pickOne<T>(
  items: readonly T[],
  seed: number,
): { item: T; nextSeed: number } {
  const res = nextInt(seed, items.length);
  return { item: items[res.value]!, nextSeed: res.nextSeed };
}

function sampleSmallTrade(
  state: GameState,
  seat: number,
  seed: number,
): { action: GameAction | null; nextSeed: number } {
  const hand = state.players[seat]!.resources;
  const held = RESOURCES.filter((r) => hand[r] > 0);
  if (held.length === 0) return { action: null, nextSeed: seed };

  const gPick = pickOne(held, seed);
  let curSeed = gPick.nextSeed;
  const giveRes = gPick.item;

  const askCandidates = RESOURCES.filter((r) => r !== giveRes);
  const aPick = pickOne(askCandidates, curSeed);
  curSeed = aPick.nextSeed;
  const askRes = aPick.item;

  const give = emptyResources();
  give[giveRes] = 1;
  const ask = emptyResources();
  ask[askRes] = 1;

  return {
    action: {
      type: 'PROPOSE_TRADE',
      seat,
      give,
      ask,
      askWildcard: 0,
      stepId: state.stepId,
    },
    nextSeed: curSeed,
  };
}

function sampleSmallCounter(
  state: GameState,
  seat: number,
  offerId: string,
  seed: number,
): { action: GameAction | null; nextSeed: number } {
  const hand = state.players[seat]!.resources;
  const held = RESOURCES.filter((r) => hand[r] > 0);
  if (held.length === 0) return { action: null, nextSeed: seed };

  const gPick = pickOne(held, seed);
  let curSeed = gPick.nextSeed;
  const giveRes = gPick.item;

  const askCandidates = RESOURCES.filter((r) => r !== giveRes);
  const aPick = pickOne(askCandidates, curSeed);
  curSeed = aPick.nextSeed;
  const askRes = aPick.item;

  const give = emptyResources();
  give[giveRes] = 1;
  const ask = emptyResources();
  ask[askRes] = 1;

  return {
    action: {
      type: 'RESPOND_TRADE',
      seat,
      offerId,
      response: { counter: { give, ask } },
    },
    nextSeed: curSeed,
  };
}

/**
 * Chooses a helpful bank trade target (a resource currently scarce for city/settlement/dev),
 * preventing bots from ping-ponging bank trades aimlessly.
 */
function pickSmartBankTrade(
  state: GameState,
  seat: number,
  bankTrades: readonly GameAction[],
  seed: number,
): { action: GameAction; nextSeed: number } {
  const hand = state.players[seat]!.resources;
  const player = state.players[seat]!;

  // Prefer receiving a resource needed for city (ore/grain), settlement (brick/lumber/wool/grain), or dev card (ore/wool/grain).
  const wanted: Resource[] = [];
  if (player.piecesLeft.cities > 0) {
    if (hand.ore < 3) wanted.push('ore');
    if (hand.grain < 2) wanted.push('grain');
  }
  if (player.piecesLeft.settlements > 0) {
    if (hand.brick < 1) wanted.push('brick');
    if (hand.lumber < 1) wanted.push('lumber');
    if (hand.wool < 1) wanted.push('wool');
    if (hand.grain < 1) wanted.push('grain');
  }
  if (state.devDeck.length > 0) {
    if (hand.ore < 1) wanted.push('ore');
    if (hand.wool < 1) wanted.push('wool');
    if (hand.grain < 1) wanted.push('grain');
  }

  const targeted = bankTrades.filter(
    (a) => a.type === 'BANK_TRADE' && wanted.includes(a.receive),
  );
  const pool = targeted.length > 0 ? targeted : bankTrades;
  const p = pickOne(pool, seed);
  return { action: p.item, nextSeed: p.nextSeed };
}

export interface BotTurnContext {
  readonly allowProposeTradeThisTurn?: boolean;
}

/**
 * Picks a legal action for `seat` from `legalActions(state, seat)`:
 * - Whenever the bot can afford a city, settlement, or development card, it builds/buys FIRST.
 * - Proposes a player trade at most ~1 time in 10 turns (gated by `context.allowProposeTradeThisTurn`).
 * - Samples valid discards and occasional counters from descriptors.
 */
export function pickRandomBotAction(
  state: GameState,
  seat: number,
  botSeed: number,
  context: BotTurnContext = {},
): { action: GameAction | null; nextSeed: number } {
  const legal = legalActions(state, seat);
  let seed = botSeed;

  // 1. Mandatory discard descriptor.
  if (legal.mustDiscard !== undefined) {
    const disc = sampleRandomDiscard(
      state.players[seat]!.resources,
      legal.mustDiscard,
      seed,
    );
    return {
      action: {
        type: 'DISCARD',
        seat,
        cards: disc.cards,
        stepId: state.stepId,
      },
      nextSeed: disc.nextSeed,
    };
  }

  const nonFlagActions = legal.actions.filter(
    (a) => a.type !== 'FLAG_SPECIAL_BUILD' && a.type !== 'UNFLAG_SPECIAL_BUILD',
  );

  // 2. Trade responder in main phase.
  if (state.phase === 'main' && seat !== state.activeSeat) {
    const respActions = nonFlagActions.filter((a) => a.type === 'RESPOND_TRADE');
    const roll = nextFloat(seed);
    seed = roll.nextSeed;

    if (legal.canCounterOfferId && roll.value < 0.15) {
      const counter = sampleSmallCounter(
        state,
        seat,
        legal.canCounterOfferId,
        seed,
      );
      if (counter.action) return counter;
    }

    if (respActions.length > 0) {
      const accept = respActions.find(
        (a) => a.type === 'RESPOND_TRADE' && a.response === 'accept',
      );
      const decline = respActions.find(
        (a) => a.type === 'RESPOND_TRADE' && a.response === 'decline',
      );
      const r2 = nextFloat(seed);
      seed = r2.nextSeed;
      if (accept && r2.value < 0.35) {
        return { action: accept, nextSeed: seed };
      }
      if (decline) {
        return { action: decline, nextSeed: seed };
      }
    }
    return { action: null, nextSeed: seed };
  }

  if (nonFlagActions.length === 0) {
    return { action: null, nextSeed: seed };
  }

  // 3. Mandatory single-step phases.
  if (
    state.phase === 'lobby' ||
    state.phase === 'setupSettlement' ||
    state.phase === 'setupRoad' ||
    state.phase === 'moveRobber' ||
    state.phase === 'steal' ||
    state.phase === 'freeRoads'
  ) {
    const p = pickOne(nonFlagActions, seed);
    return { action: p.item, nextSeed: p.nextSeed };
  }

  if (state.phase === 'beforeRoll') {
    const devPlays = nonFlagActions.filter((a) => a.type !== 'ROLL_DICE');
    if (devPlays.length > 0) {
      const r = nextFloat(seed);
      seed = r.nextSeed;
      if (r.value < 0.5) {
        const p = pickOne(devPlays, seed);
        return { action: p.item, nextSeed: p.nextSeed };
      }
    }
    const rollAction = nonFlagActions.find((a) => a.type === 'ROLL_DICE')!;
    return { action: rollAction, nextSeed: seed };
  }

  // 4. main / pairedAction / specialBuild:
  // ALWAYS build city, settlement, or buy dev card BEFORE anything else!
  const cities = nonFlagActions.filter((a) => a.type === 'UPGRADE_CITY');
  if (cities.length > 0) {
    const p = pickOne(cities, seed);
    return { action: p.item, nextSeed: p.nextSeed };
  }

  const settlements = nonFlagActions.filter((a) => a.type === 'PLACE_SETTLEMENT');
  if (settlements.length > 0) {
    const p = pickOne(settlements, seed);
    return { action: p.item, nextSeed: p.nextSeed };
  }

  const devBuys = nonFlagActions.filter((a) => a.type === 'BUY_DEV_CARD');
  if (devBuys.length > 0) {
    return { action: devBuys[0]!, nextSeed: seed };
  }

  const confirmTrades = nonFlagActions.filter((a) => a.type === 'CONFIRM_TRADE');
  if (confirmTrades.length > 0) {
    const p = pickOne(confirmTrades, seed);
    return { action: p.item, nextSeed: p.nextSeed };
  }

  const devPlays = nonFlagActions.filter(
    (a) =>
      a.type === 'PLAY_KNIGHT' ||
      a.type === 'PLAY_ROAD_BUILDING' ||
      a.type === 'PLAY_YEAR_OF_PLENTY' ||
      a.type === 'PLAY_MONOPOLY',
  );
  if (devPlays.length > 0) {
    const p = pickOne(devPlays, seed);
    return { action: p.item, nextSeed: p.nextSeed };
  }

  const roads = nonFlagActions.filter((a) => a.type === 'PLACE_ROAD');
  if (roads.length > 0) {
    const r = nextFloat(seed);
    seed = r.nextSeed;
    if (r.value < 0.75) {
      const p = pickOne(roads, seed);
      return { action: p.item, nextSeed: p.nextSeed };
    }
  }

  const bankTrades = nonFlagActions.filter((a) => a.type === 'BANK_TRADE');
  if (bankTrades.length > 0) {
    return pickSmartBankTrade(state, seat, bankTrades, seed);
  }

  // Propose a player trade at most ~1 time in 10 turns.
  if (
    state.phase === 'main' &&
    legal.canProposeTrade &&
    state.currentTrade === null &&
    context.allowProposeTradeThisTurn
  ) {
    const proposed = sampleSmallTrade(state, seat, seed);
    if (proposed.action) return proposed;
    seed = proposed.nextSeed;
  }

  const endAction = nonFlagActions.find(
    (a) =>
      a.type === 'END_TURN' ||
      a.type === 'END_PAIRED_ACTION' ||
      a.type === 'END_SPECIAL_BUILD',
  );
  if (endAction) {
    return { action: endAction, nextSeed: seed };
  }

  const fallback = pickOne(nonFlagActions, seed);
  return { action: fallback.item, nextSeed: fallback.nextSeed };
}

function canAffordAnyBuild(state: GameState, seat: number): boolean {
  const p = state.players[seat]!;
  return (
    (p.piecesLeft.cities > 0 && hasResources(p.resources, BUILD_COSTS.city)) ||
    (p.piecesLeft.settlements > 0 &&
      hasResources(p.resources, BUILD_COSTS.settlement)) ||
    (state.devDeck.length > 0 &&
      hasResources(p.resources, BUILD_COSTS.devCard)) ||
    (p.piecesLeft.roads > 0 && hasResources(p.resources, BUILD_COSTS.road))
  );
}

export interface SimulateGameOptions extends CreateGameOptions {
  readonly maxTurns?: number;
  readonly botSeed?: number;
  readonly throwOnTurnCap?: boolean;
  readonly onStep?: (
    state: GameState,
    action: GameAction,
    stepIndex: number,
  ) => void;
}

export interface SimulateGameResult {
  readonly state: GameState;
  readonly actionsApplied: number;
  readonly turns: number;
  readonly hitTurnCap: boolean;
}

export function simulateGame(options: SimulateGameOptions): SimulateGameResult {
  const maxTurns = options.maxTurns ?? 2000;
  const throwOnTurnCap = options.throwOnTurnCap ?? false;
  let state = createGame(options);
  let botSeed = options.botSeed ?? ((options.seed ^ 0x51f15e) | 0);
  let actionsApplied = 0;
  let actionsThisTurn = 0;
  let lastTurnNumber = state.turnNumber;
  let proposedTradeThisTurn = false;
  let wantTradeThisTurn = false;

  while (state.phase !== 'gameOver') {
    if (state.turnNumber > maxTurns) {
      if (throwOnTurnCap) {
        throw new Error(
          `Game (seed=${options.seed}, seats=${options.seats}, rule=${state.config.fiveSixRule}) exceeded ${maxTurns} turns`,
        );
      }
      return {
        state,
        actionsApplied,
        turns: maxTurns,
        hitTurnCap: true,
      };
    }

    if (state.turnNumber !== lastTurnNumber) {
      lastTurnNumber = state.turnNumber;
      actionsThisTurn = 0;
      proposedTradeThisTurn = false;
      // Only propose a player trade 1 time in 10 turns.
      const tradeRoll = nextFloat(botSeed);
      botSeed = tradeRoll.nextSeed;
      wantTradeThisTurn = tradeRoll.value < 0.1;
    }

    let chosenAction: GameAction | null = null;

    if (state.phase === 'discard') {
      const pendingSeats = Object.keys(state.pendingDiscards)
        .map(Number)
        .sort((a, b) => a - b);
      const seat = pendingSeats[0]!;
      const pick = pickRandomBotAction(state, seat, botSeed);
      botSeed = pick.nextSeed;
      chosenAction = pick.action;
    } else if (state.phase === 'main' && state.currentTrade) {
      const pendingResponder = state.currentTrade.toSeats.find(
        (s) => state.currentTrade!.responses[s] === 'pending',
      );
      if (pendingResponder !== undefined) {
        const pick = pickRandomBotAction(state, pendingResponder, botSeed);
        botSeed = pick.nextSeed;
        chosenAction = pick.action;
      } else {
        const active = state.activeSeat;
        const legal = legalActions(state, active);
        const confirms = legal.actions.filter((a) => a.type === 'CONFIRM_TRADE');
        if (confirms.length > 0 && actionsThisTurn < 15) {
          const p = pickOne(confirms, botSeed);
          botSeed = p.nextSeed;
          chosenAction = p.item;
        } else {
          chosenAction = {
            type: 'CANCEL_TRADE',
            seat: active,
            offerId: state.currentTrade.id,
            stepId: state.stepId,
          };
        }
      }
    } else {
      if (
        state.phase === 'main' &&
        state.config.seats >= 5 &&
        state.config.fiveSixRule === 'specialBuild' &&
        actionsThisTurn === 0
      ) {
        for (let s = 0; s < state.config.seats; s++) {
          if (s === state.currentPlayer) continue;
          if (!state.players[s]!.specialBuildFlag && canAffordAnyBuild(state, s)) {
            const flagAction: GameAction = { type: 'FLAG_SPECIAL_BUILD', seat: s };
            const res = applyAction(state, flagAction);
            if (!res.ok) throw new Error(`Flag failed: ${res.error}`);
            state = res.state;
            actionsApplied++;
            options.onStep?.(state, flagAction, actionsApplied);
          }
        }
      }

      const seat = state.activeSeat;
      if (actionsThisTurn >= 20) {
        if (state.phase === 'main') {
          chosenAction = { type: 'END_TURN', seat, stepId: state.stepId };
        } else if (state.phase === 'pairedAction') {
          chosenAction = {
            type: 'END_PAIRED_ACTION',
            seat,
            stepId: state.stepId,
          };
        } else if (state.phase === 'specialBuild') {
          chosenAction = {
            type: 'END_SPECIAL_BUILD',
            seat,
            stepId: state.stepId,
          };
        }
      }

      if (!chosenAction) {
        const pick = pickRandomBotAction(state, seat, botSeed, {
          allowProposeTradeThisTurn: wantTradeThisTurn && !proposedTradeThisTurn,
        });
        botSeed = pick.nextSeed;
        chosenAction = pick.action;
        if (chosenAction?.type === 'PROPOSE_TRADE') {
          proposedTradeThisTurn = true;
        }
      }
    }

    if (!chosenAction) {
      throw new Error(
        `Bot found no legal action in phase=${state.phase} seat=${state.activeSeat}`,
      );
    }

    const res = applyAction(state, chosenAction);
    if (!res.ok) {
      throw new Error(
        `Bot produced illegal action ${JSON.stringify(chosenAction)}: ${res.error}`,
      );
    }
    state = res.state;
    actionsApplied++;
    actionsThisTurn++;
    options.onStep?.(state, chosenAction, actionsApplied);
  }

  return {
    state,
    actionsApplied,
    turns: state.turnNumber,
    hitTurnCap: false,
  };
}
