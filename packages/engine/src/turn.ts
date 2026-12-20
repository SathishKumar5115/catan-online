import {
  BUILD_COSTS,
  DISCARD_THRESHOLD,
  RESOURCES,
  TERRAIN_TO_RESOURCE,
  addResources,
  emptyResources,
  hasResources,
  subResources,
  totalResources,
  type GameEventPayload,
  type GameState,
  type Resource,
  type ResourceMap,
  type ReturnPhase,
} from '@catan/shared';
import { recomputeLongestRoad } from './awards.js';
import {
  appendLogEvents,
  canBuildRoadAt,
  canBuildSettlementAt,
  canUpgradeCityAt,
  getLegalRoadEdges,
  recordDevCardBought,
  recordPieceBuilt,
  recordResourcesGained,
  recordResourcesLost,
  revalidateCurrentTrade,
  singleResourceMap,
  updatePlayer,
} from './helpers.js';
import { nextInt } from './rng.js';
import { checkVictoryForSeat, syncAllPlayerPoints } from './victory.js';

export function enterPlayerTurn(
  state: GameState,
  nextSeat: number,
  priorEvents: GameEventPayload[] = [],
): { state: GameState; events: GameEventPayload[] } {
  const player2Seat =
    state.config.seats >= 5 && state.config.fiveSixRule === 'paired'
      ? (nextSeat + 3) % state.config.seats
      : null;

  let nextState: GameState = {
    ...state,
    players: state.players.map((p) =>
      p.specialBuildFlag ? { ...p, specialBuildFlag: false } : p,
    ),
    phase: 'beforeRoll',
    turnNumber: state.turnNumber + 1,
    actionEpoch: state.actionEpoch + 1,
    currentPlayer: nextSeat,
    activeSeat: nextSeat,
    player2Seat,
    lastRoll: null,
    devCardPlayedThisEpoch: false,
    pendingDiscards: {},
    stealCandidates: [],
    robberReturnPhase: null,
    freeRoadsRemaining: 0,
    freeRoadsReturnPhase: null,
    specialBuildQueue: [],
    currentTrade: null,
  };

  const victory = checkVictoryForSeat(nextState, nextSeat);
  nextState = victory.state;
  const events = [...priorEvents, ...victory.events];
  return { state: nextState, events };
}

export function performRandomSteal(
  state: GameState,
  thief: number,
  victim: number,
): { state: GameState; event: GameEventPayload } {
  const victimHand = state.players[victim]!.resources;
  const total = totalResources(victimHand);
  if (total <= 0) {
    throw new Error('Cannot steal from a player with 0 cards');
  }
  const draw = nextInt(state.rngSeed, total);
  let idx = draw.value;
  let stolen: Resource = 'lumber';
  for (const res of RESOURCES) {
    const count = victimHand[res];
    if (idx < count) {
      stolen = res;
      break;
    }
    idx -= count;
  }

  const delta = singleResourceMap(stolen, 1);
  let nextState: GameState = {
    ...state,
    rngSeed: draw.nextSeed,
  };
  nextState = updatePlayer(nextState, victim, (p) => ({
    ...p,
    resources: subResources(p.resources, delta),
  }));
  nextState = updatePlayer(nextState, thief, (p) => ({
    ...p,
    resources: addResources(p.resources, delta),
  }));
  nextState = recordResourcesGained(nextState, thief, 'steal', delta);
  nextState = recordResourcesLost(nextState, victim, 'lostToSteal', delta);

  return {
    state: nextState,
    event: { type: 'steal', thief, victim, resource: stolen },
  };
}

export function handleRollDice(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  let die1: number;
  let die2: number;
  let nextSeed: number;
  if (state.forcedNextRoll) {
    die1 = state.forcedNextRoll[0];
    die2 = state.forcedNextRoll[1];
    nextSeed = state.rngSeed;
  } else {
    const d1 = nextInt(state.rngSeed, 6);
    const d2 = nextInt(d1.nextSeed, 6);
    die1 = d1.value + 1;
    die2 = d2.value + 1;
    nextSeed = d2.nextSeed;
  }
  const total = die1 + die2;

  const prevCount = state.stats.diceHistogram[total] ?? 0;
  let nextState: GameState = {
    ...state,
    rngSeed: nextSeed,
    lastRoll: [die1, die2],
    stepId: state.stepId + 1,
    ...(state.forcedNextRoll ? { forcedNextRoll: null } : {}),
    stats: {
      ...state.stats,
      diceHistogram: {
        ...state.stats.diceHistogram,
        [total]: prevCount + 1,
      },
    },
  };

  const events: GameEventPayload[] = [
    { type: 'diceRolled', seat, die1, die2, total },
  ];

  if (total === 7) {
    const pending: Record<number, number> = {};
    for (const p of nextState.players) {
      const count = totalResources(p.resources);
      if (count >= DISCARD_THRESHOLD) {
        pending[p.seat] = Math.floor(count / 2);
      }
    }

    if (Object.keys(pending).length > 0) {
      nextState = {
        ...nextState,
        phase: 'discard',
        pendingDiscards: pending,
        robberReturnPhase: 'main',
      };
    } else {
      nextState = {
        ...nextState,
        phase: 'moveRobber',
        activeSeat: seat,
        robberReturnPhase: 'main',
      };
    }
    const logged = appendLogEvents(nextState, events);
    return { state: logged.state, events };
  }

  // Resource production with official bank shortage rule.
  const owedByResource: Record<Resource, Record<number, number>> = {
    lumber: {},
    brick: {},
    wool: {},
    grain: {},
    ore: {},
  };

  for (const hex of nextState.board.hexes) {
    if (hex.token !== total) continue;
    if (hex.id === nextState.robberHexId) continue;
    if (hex.terrain === 'desert') continue;
    const res = TERRAIN_TO_RESOURCE[hex.terrain];
    const corners = nextState.board.topology.hexCorners[hex.id]!;
    for (const cornerId of corners) {
      const b = nextState.buildings[cornerId];
      if (!b) continue;
      const amt = b.kind === 'city' ? 2 : 1;
      owedByResource[res][b.seat] = (owedByResource[res][b.seat] ?? 0) + amt;
    }
  }

  const payouts: Record<number, ResourceMap> = {};
  const shortages: Resource[] = [];
  let nextBank = { ...nextState.bank };

  for (const res of RESOURCES) {
    const owedSeats = Object.entries(owedByResource[res])
      .map(([s, amt]) => ({ seat: Number(s), amt }))
      .filter((x) => x.amt > 0);
    if (owedSeats.length === 0) continue;

    const totalOwed = owedSeats.reduce((acc, x) => acc + x.amt, 0);
    const available = nextBank[res];

    if (available >= totalOwed) {
      for (const { seat: s, amt } of owedSeats) {
        if (!payouts[s]) payouts[s] = emptyResources();
        payouts[s]![res] += amt;
      }
      nextBank[res] -= totalOwed;
    } else if (owedSeats.length === 1) {
      // Single-player exception: gets whatever remains in the bank.
      shortages.push(res);
      const only = owedSeats[0]!;
      if (available > 0) {
        if (!payouts[only.seat]) payouts[only.seat] = emptyResources();
        payouts[only.seat]![res] += available;
        nextBank[res] = 0;
      }
    } else {
      // Multiple players owed and bank is short: nobody gets any of this resource.
      shortages.push(res);
    }
  }

  nextState = {
    ...nextState,
    bank: nextBank,
    phase: 'main',
    activeSeat: seat,
  };

  for (const [seatStr, delta] of Object.entries(payouts)) {
    const s = Number(seatStr);
    nextState = updatePlayer(nextState, s, (p) => ({
      ...p,
      resources: addResources(p.resources, delta),
    }));
    nextState = recordResourcesGained(nextState, s, 'production', delta);
  }

  events.push({ type: 'production', payouts, shortages });
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleDiscard(
  state: GameState,
  seat: number,
  cards: ResourceMap,
): { state: GameState; events: GameEventPayload[] } {
  const remaining: Record<number, number> = { ...state.pendingDiscards };
  delete remaining[seat];
  const allDone = Object.keys(remaining).length === 0;

  let nextState: GameState = {
    ...state,
    bank: addResources(state.bank, cards),
    pendingDiscards: remaining,
    phase: allDone ? 'moveRobber' : 'discard',
    activeSeat: allDone ? state.currentPlayer : state.activeSeat,
    // stepId bumps ONLY when the last owed discard arrives.
    stepId: allDone ? state.stepId + 1 : state.stepId,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: subResources(p.resources, cards),
  }));
  nextState = recordResourcesLost(nextState, seat, 'lostToDiscard', cards);

  const events: GameEventPayload[] = [{ type: 'discarded', seat, cards }];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleMoveRobber(
  state: GameState,
  seat: number,
  hexId: string,
): { state: GameState; events: GameEventPayload[] } {
  const returnPhase: ReturnPhase = state.robberReturnPhase ?? 'main';
  let nextState: GameState = {
    ...state,
    robberHexId: hexId,
    stepId: state.stepId + 1,
  };

  const events: GameEventPayload[] = [{ type: 'robberMoved', seat, hexId }];

  const candidateSet = new Set<number>();
  const corners = nextState.board.topology.hexCorners[hexId]!;
  for (const cornerId of corners) {
    const b = nextState.buildings[cornerId];
    if (!b || b.seat === seat) continue;
    if (totalResources(nextState.players[b.seat]!.resources) > 0) {
      candidateSet.add(b.seat);
    }
  }
  const candidates = Array.from(candidateSet).sort((a, b) => a - b);

  if (candidates.length === 0) {
    nextState = {
      ...nextState,
      phase: returnPhase,
      activeSeat: seat,
      stealCandidates: [],
      robberReturnPhase: null,
    };
    const victory = checkVictoryForSeat(nextState, seat);
    nextState = victory.state;
    events.push(...victory.events);
  } else if (candidates.length === 1) {
    const stolen = performRandomSteal(nextState, seat, candidates[0]!);
    nextState = {
      ...stolen.state,
      phase: returnPhase,
      activeSeat: seat,
      stealCandidates: [],
      robberReturnPhase: null,
    };
    events.push(stolen.event);
    const victory = checkVictoryForSeat(nextState, seat);
    nextState = victory.state;
    events.push(...victory.events);
  } else {
    nextState = {
      ...nextState,
      phase: 'steal',
      activeSeat: seat,
      stealCandidates: candidates,
    };
  }

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleSteal(
  state: GameState,
  seat: number,
  victimSeat: number,
): { state: GameState; events: GameEventPayload[] } {
  const returnPhase: ReturnPhase = state.robberReturnPhase ?? 'main';
  const stolen = performRandomSteal(state, seat, victimSeat);
  let nextState: GameState = {
    ...stolen.state,
    phase: returnPhase,
    activeSeat: seat,
    stealCandidates: [],
    robberReturnPhase: null,
    stepId: state.stepId + 1,
  };

  const events: GameEventPayload[] = [stolen.event];
  const victory = checkVictoryForSeat(nextState, seat);
  nextState = victory.state;
  events.push(...victory.events);

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleBuildRoad(
  state: GameState,
  seat: number,
  edgeId: string,
): { state: GameState; events: GameEventPayload[] } {
  const isFree = state.phase === 'freeRoads';
  let nextState: GameState = {
    ...state,
    roads: { ...state.roads, [edgeId]: seat },
    bank: isFree ? state.bank : addResources(state.bank, BUILD_COSTS.road),
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: isFree ? p.resources : subResources(p.resources, BUILD_COSTS.road),
    piecesLeft: {
      ...p.piecesLeft,
      roads: p.piecesLeft.roads - 1,
    },
  }));
  nextState = recordPieceBuilt(nextState, seat, 'roads');

  const events: GameEventPayload[] = [
    { type: 'builtRoad', seat, edgeId, free: isFree },
  ];

  const lr = recomputeLongestRoad(nextState);
  nextState = lr.state;
  events.push(...lr.events);
  nextState = syncAllPlayerPoints(nextState);
  nextState = revalidateCurrentTrade(nextState);

  if (isFree) {
    const remaining = state.freeRoadsRemaining - 1;
    const piecesLeft = nextState.players[seat]!.piecesLeft.roads;
    const moreSpots =
      remaining > 0 &&
      piecesLeft > 0 &&
      getLegalRoadEdges(nextState, seat).length > 0;
    if (moreSpots) {
      nextState = {
        ...nextState,
        freeRoadsRemaining: remaining,
      };
    } else {
      nextState = {
        ...nextState,
        phase: state.freeRoadsReturnPhase ?? 'main',
        freeRoadsRemaining: 0,
        freeRoadsReturnPhase: null,
      };
    }
  }

  if (state.phase !== 'specialBuild') {
    const victory = checkVictoryForSeat(nextState, seat);
    nextState = victory.state;
    events.push(...victory.events);
  }

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleBuildSettlement(
  state: GameState,
  seat: number,
  cornerId: string,
): { state: GameState; events: GameEventPayload[] } {
  let nextState: GameState = {
    ...state,
    buildings: {
      ...state.buildings,
      [cornerId]: { seat, kind: 'settlement' },
    },
    bank: addResources(state.bank, BUILD_COSTS.settlement),
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: subResources(p.resources, BUILD_COSTS.settlement),
    piecesLeft: {
      ...p.piecesLeft,
      settlements: p.piecesLeft.settlements - 1,
    },
  }));
  nextState = recordPieceBuilt(nextState, seat, 'settlements');

  const events: GameEventPayload[] = [
    { type: 'builtSettlement', seat, cornerId },
  ];

  // Building a settlement can split an opponent's Longest Road!
  const lr = recomputeLongestRoad(nextState);
  nextState = lr.state;
  events.push(...lr.events);
  nextState = syncAllPlayerPoints(nextState);
  nextState = revalidateCurrentTrade(nextState);

  if (state.phase !== 'specialBuild') {
    const victory = checkVictoryForSeat(nextState, seat);
    nextState = victory.state;
    events.push(...victory.events);
  }

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleUpgradeCity(
  state: GameState,
  seat: number,
  cornerId: string,
): { state: GameState; events: GameEventPayload[] } {
  let nextState: GameState = {
    ...state,
    buildings: {
      ...state.buildings,
      [cornerId]: { seat, kind: 'city' },
    },
    bank: addResources(state.bank, BUILD_COSTS.city),
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: subResources(p.resources, BUILD_COSTS.city),
    piecesLeft: {
      ...p.piecesLeft,
      settlements: p.piecesLeft.settlements + 1,
      cities: p.piecesLeft.cities - 1,
    },
  }));
  nextState = recordPieceBuilt(nextState, seat, 'cities');
  nextState = syncAllPlayerPoints(nextState);
  nextState = revalidateCurrentTrade(nextState);

  const events: GameEventPayload[] = [{ type: 'upgradedCity', seat, cornerId }];

  if (state.phase !== 'specialBuild') {
    const victory = checkVictoryForSeat(nextState, seat);
    nextState = victory.state;
    events.push(...victory.events);
  }

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleBuyDevCard(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  const cardType = state.devDeck[0]!;
  const restDeck = state.devDeck.slice(1);
  const cardId = `d${state.nextDevCardSeq}`;

  let nextState: GameState = {
    ...state,
    devDeck: restDeck,
    nextDevCardSeq: state.nextDevCardSeq + 1,
    bank: addResources(state.bank, BUILD_COSTS.devCard),
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: subResources(p.resources, BUILD_COSTS.devCard),
    devCards: [
      ...p.devCards,
      {
        id: cardId,
        type: cardType,
        boughtTurn: state.turnNumber,
        boughtEpoch: state.actionEpoch,
      },
    ],
  }));
  nextState = recordDevCardBought(nextState, seat);
  nextState = syncAllPlayerPoints(nextState);
  nextState = revalidateCurrentTrade(nextState);

  const events: GameEventPayload[] = [{ type: 'boughtDevCard', seat }];

  if (state.phase !== 'specialBuild') {
    const victory = checkVictoryForSeat(nextState, seat);
    nextState = victory.state;
    events.push(...victory.events);
  }

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function handleEndTurn(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  let nextState: GameState = {
    ...state,
    currentTrade: null,
    stepId: state.stepId + 1,
  };
  const events: GameEventPayload[] = [{ type: 'turnEnded', seat }];

  const { seats, fiveSixRule } = state.config;
  if (seats >= 5 && fiveSixRule === 'paired') {
    const p2 = (state.currentPlayer + 3) % seats;
    nextState = {
      ...nextState,
      phase: 'pairedAction',
      activeSeat: p2,
      player2Seat: p2,
      actionEpoch: state.actionEpoch + 1,
      devCardPlayedThisEpoch: false,
    };
    events.push({ type: 'pairedActionStarted', seat: p2 });
    const victory = checkVictoryForSeat(nextState, p2);
    nextState = victory.state;
    events.push(...victory.events);
    const logged = appendLogEvents(nextState, events);
    return { state: logged.state, events };
  }

  if (seats >= 5 && fiveSixRule === 'specialBuild') {
    const queue: number[] = [];
    for (let offset = 1; offset < seats; offset++) {
      const s = (state.currentPlayer + offset) % seats;
      if (state.players[s]!.specialBuildFlag) {
        queue.push(s);
      }
    }
    if (queue.length > 0) {
      const firstSbp = queue[0]!;
      nextState = {
        ...nextState,
        phase: 'specialBuild',
        activeSeat: firstSbp,
        specialBuildQueue: queue.slice(1),
        actionEpoch: state.actionEpoch + 1,
        devCardPlayedThisEpoch: false,
      };
      events.push({ type: 'specialBuildStarted', seat: firstSbp });
      const logged = appendLogEvents(nextState, events);
      return { state: logged.state, events };
    }
  }

  const nextSeat = (state.currentPlayer + 1) % seats;
  const entered = enterPlayerTurn(nextState, nextSeat, events);
  const logged = appendLogEvents(entered.state, entered.events);
  return { state: logged.state, events: entered.events };
}

export function handleEndPairedAction(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  const nextBase: GameState = {
    ...state,
    stepId: state.stepId + 1,
  };
  const events: GameEventPayload[] = [{ type: 'pairedActionEnded', seat }];
  const nextSeat = (state.currentPlayer + 1) % state.config.seats;
  const entered = enterPlayerTurn(nextBase, nextSeat, events);
  const logged = appendLogEvents(entered.state, entered.events);
  return { state: logged.state, events: entered.events };
}

export function handleFlagSpecialBuild(
  state: GameState,
  seat: number,
  flagged: boolean,
): { state: GameState; events: GameEventPayload[] } {
  // Does NOT bump stepId, like trade responses.
  const nextState = updatePlayer(state, seat, (p) => ({
    ...p,
    specialBuildFlag: flagged,
  }));
  return { state: nextState, events: [] };
}

export function handleEndSpecialBuild(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  let nextState = updatePlayer(
    {
      ...state,
      stepId: state.stepId + 1,
    },
    seat,
    (p) => ({ ...p, specialBuildFlag: false }),
  );
  const events: GameEventPayload[] = [{ type: 'specialBuildEnded', seat }];

  if (state.specialBuildQueue.length > 0) {
    const nextSbp = state.specialBuildQueue[0]!;
    nextState = {
      ...nextState,
      phase: 'specialBuild',
      activeSeat: nextSbp,
      specialBuildQueue: state.specialBuildQueue.slice(1),
      actionEpoch: state.actionEpoch + 1,
      devCardPlayedThisEpoch: false,
    };
    events.push({ type: 'specialBuildStarted', seat: nextSbp });
    const logged = appendLogEvents(nextState, events);
    return { state: logged.state, events };
  }

  const nextSeat = (state.currentPlayer + 1) % state.config.seats;
  const entered = enterPlayerTurn(nextState, nextSeat, events);
  const logged = appendLogEvents(entered.state, entered.events);
  return { state: logged.state, events: entered.events };
}

export function canBuildRoadAction(
  state: GameState,
  seat: number,
  edgeId: string,
): string | null {
  const isFree = state.phase === 'freeRoads';
  const validPhase =
    state.phase === 'main' ||
    state.phase === 'pairedAction' ||
    state.phase === 'specialBuild' ||
    isFree;
  if (!validPhase) return 'Cannot build a road in this phase';
  if (seat !== state.activeSeat) return 'Not your turn';
  const player = state.players[seat]!;
  if (player.piecesLeft.roads < 1) return 'No roads left in supply';
  if (!isFree && !hasResources(player.resources, BUILD_COSTS.road)) {
    return 'Insufficient resources for road';
  }
  if (!canBuildRoadAt(state, seat, edgeId)) {
    return 'Illegal road placement';
  }
  return null;
}

export function canBuildSettlementAction(
  state: GameState,
  seat: number,
  cornerId: string,
): string | null {
  const validPhase =
    state.phase === 'main' ||
    state.phase === 'pairedAction' ||
    state.phase === 'specialBuild';
  if (!validPhase) return 'Cannot build a settlement in this phase';
  if (seat !== state.activeSeat) return 'Not your turn';
  const player = state.players[seat]!;
  if (player.piecesLeft.settlements < 1) return 'No settlements left in supply';
  if (!hasResources(player.resources, BUILD_COSTS.settlement)) {
    return 'Insufficient resources for settlement';
  }
  if (!canBuildSettlementAt(state, seat, cornerId, true)) {
    return 'Illegal settlement placement';
  }
  return null;
}

export function canUpgradeCityAction(
  state: GameState,
  seat: number,
  cornerId: string,
): string | null {
  const validPhase =
    state.phase === 'main' ||
    state.phase === 'pairedAction' ||
    state.phase === 'specialBuild';
  if (!validPhase) return 'Cannot upgrade a city in this phase';
  if (seat !== state.activeSeat) return 'Not your turn';
  const player = state.players[seat]!;
  if (player.piecesLeft.cities < 1) return 'No cities left in supply';
  if (!hasResources(player.resources, BUILD_COSTS.city)) {
    return 'Insufficient resources for city';
  }
  if (!canUpgradeCityAt(state, seat, cornerId)) {
    return 'No upgradeable settlement at corner';
  }
  return null;
}

export function canBuyDevCardAction(state: GameState, seat: number): string | null {
  const validPhase =
    state.phase === 'main' ||
    state.phase === 'pairedAction' ||
    state.phase === 'specialBuild';
  if (!validPhase) return 'Cannot buy a development card in this phase';
  if (seat !== state.activeSeat) return 'Not your turn';
  if (state.devDeck.length === 0) return 'Development card deck is empty';
  if (!hasResources(state.players[seat]!.resources, BUILD_COSTS.devCard)) {
    return 'Insufficient resources for development card';
  }
  return null;
}
