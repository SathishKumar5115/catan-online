import {
  BOARD_SPECS,
  PLAYER_PIECE_SUPPLY,
  RESOURCES,
  TERRAIN_TO_RESOURCE,
  addResources,
  emptyResources,
  subResources,
  type BoardLayout,
  type DevCardType,
  type FiveSixRule,
  type GameConfig,
  type GameEventPayload,
  type GameState,
  type PlayerMatchStats,
  type PlayerState,
  type ResourceMap,
} from '@catan/shared';
import { generateBoard } from './board.js';
import {
  appendLogEvents,
  canBuildSettlementAt,
  createEmptyDiceHistogram,
  createEmptyPlayerStats,
  recordPieceBuilt,
  recordResourcesGained,
  updatePlayer,
} from './helpers.js';
import { shuffle } from './rng.js';
import { syncAllPlayerPoints } from './victory.js';

export interface CreateGameOptions {
  readonly seats: number;
  readonly fiveSixRule?: FiveSixRule;
  readonly seed: number;
}

function buildDevDeck(
  counts: Readonly<Record<DevCardType, number>>,
): DevCardType[] {
  const deck: DevCardType[] = [];
  const order: readonly DevCardType[] = [
    'knight',
    'victoryPoint',
    'roadBuilding',
    'yearOfPlenty',
    'monopoly',
  ];
  for (const type of order) {
    for (let i = 0; i < counts[type]; i++) {
      deck.push(type);
    }
  }
  return deck;
}

export function createLobbyState(options: CreateGameOptions): GameState {
  const { seats, seed } = options;
  if (!Number.isInteger(seats) || seats < 3 || seats > 6) {
    throw new Error(`seats must be an integer between 3 and 6, got ${seats}`);
  }
  const layout: BoardLayout = seats <= 4 ? 'base' : 'ext56';
  const fiveSixRule: FiveSixRule = options.fiveSixRule ?? 'paired';
  const config: GameConfig = { seats, layout, fiveSixRule, seed };

  const spec = BOARD_SPECS[layout];
  const { board, robberHexId, nextSeed: seedAfterBoard } = generateBoard(
    layout,
    seed,
  );
  const deckRes = shuffle(buildDevDeck(spec.devDeckCounts), seedAfterBoard);

  const bank: ResourceMap = {
    lumber: spec.bankPerResource,
    brick: spec.bankPerResource,
    wool: spec.bankPerResource,
    grain: spec.bankPerResource,
    ore: spec.bankPerResource,
  };

  const players: PlayerState[] = [];
  const playerStats: Record<number, PlayerMatchStats> = {};
  for (let seat = 0; seat < seats; seat++) {
    players.push({
      seat,
      resources: emptyResources(),
      devCards: [],
      knightsPlayed: 0,
      piecesLeft: { ...PLAYER_PIECE_SUPPLY },
      publicPoints: 0,
      totalPoints: 0,
      specialBuildFlag: false,
    });
    playerStats[seat] = createEmptyPlayerStats();
  }

  const setupOrder: number[] = [];
  for (let s = 0; s < seats; s++) setupOrder.push(s);
  for (let s = seats - 1; s >= 0; s--) setupOrder.push(s);

  return {
    config,
    board,
    roads: {},
    buildings: {},
    robberHexId,
    bank,
    devDeck: deckRes.items,
    players,
    phase: 'lobby',
    turnNumber: 0,
    actionEpoch: 0,
    currentPlayer: 0,
    activeSeat: 0,
    player2Seat: seats >= 5 && fiveSixRule === 'paired' ? (0 + 3) % seats : null,
    setupOrder,
    setupIndex: 0,
    lastSetupCornerId: null,
    lastRoll: null,
    devCardPlayedThisEpoch: false,
    pendingDiscards: {},
    stealCandidates: [],
    robberReturnPhase: null,
    freeRoadsRemaining: 0,
    freeRoadsReturnPhase: null,
    specialBuildQueue: [],
    currentTrade: null,
    nextOfferSeq: 1,
    nextDevCardSeq: 1,
    longestRoad: { holder: null, length: 0 },
    largestArmy: { holder: null, length: 0 },
    winner: null,
    log: [],
    stats: {
      diceHistogram: createEmptyDiceHistogram(),
      players: playerStats,
    },
    rngSeed: deckRes.nextSeed,
    stepId: 0,
  };
}

export function handleStartGame(
  state: GameState,
): { state: GameState; events: GameEventPayload[] } {
  const events: GameEventPayload[] = [
    {
      type: 'gameStarted',
      layout: state.config.layout,
      seats: state.config.seats,
    },
  ];
  const nextBase: GameState = {
    ...state,
    phase: 'setupSettlement',
    setupIndex: 0,
    activeSeat: state.setupOrder[0]!,
    currentPlayer: 0,
    stepId: state.stepId + 1,
  };
  const logged = appendLogEvents(nextBase, events);
  return { state: logged.state, events };
}

export function createGame(options: CreateGameOptions): GameState {
  const lobby = createLobbyState(options);
  return handleStartGame(lobby).state;
}

export function validateSetupSettlement(
  state: GameState,
  seat: number,
  cornerId: string,
): string | null {
  if (state.phase !== 'setupSettlement') {
    return 'Not in setupSettlement phase';
  }
  if (seat !== state.activeSeat) {
    return 'Not your turn to place a setup settlement';
  }
  if (state.players[seat]!.piecesLeft.settlements < 1) {
    return 'No settlements left';
  }
  if (!canBuildSettlementAt(state, seat, cornerId, false)) {
    return 'Illegal settlement placement';
  }
  return null;
}

export function handleSetupSettlement(
  state: GameState,
  seat: number,
  cornerId: string,
): { state: GameState; events: GameEventPayload[] } {
  const isSecondRound = state.setupIndex >= state.config.seats;
  const granted = emptyResources();
  const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));

  let nextBank = state.bank;
  if (isSecondRound) {
    const adjHexIds = state.board.topology.cornerHexes[cornerId]!;
    for (const hexId of adjHexIds) {
      const hex = hexById.get(hexId)!;
      if (hex.terrain === 'desert') continue;
      const res = TERRAIN_TO_RESOURCE[hex.terrain];
      if (nextBank[res] > 0) {
        granted[res] += 1;
        nextBank = { ...nextBank, [res]: nextBank[res] - 1 };
      }
    }
  }

  let nextState: GameState = {
    ...state,
    bank: nextBank,
    buildings: {
      ...state.buildings,
      [cornerId]: { seat, kind: 'settlement' },
    },
    phase: 'setupRoad',
    lastSetupCornerId: cornerId,
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: addResources(p.resources, granted),
    piecesLeft: {
      ...p.piecesLeft,
      settlements: p.piecesLeft.settlements - 1,
    },
  }));

  nextState = recordPieceBuilt(nextState, seat, 'settlements');
  if (RESOURCES.some((r) => granted[r] > 0)) {
    nextState = recordResourcesGained(nextState, seat, 'setup', granted);
  }
  nextState = syncAllPlayerPoints(nextState);

  const events: GameEventPayload[] = [
    { type: 'setupSettlement', seat, cornerId, resources: granted },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validateSetupRoad(
  state: GameState,
  seat: number,
  edgeId: string,
): string | null {
  if (state.phase !== 'setupRoad') {
    return 'Not in setupRoad phase';
  }
  if (seat !== state.activeSeat) {
    return 'Not your turn to place a setup road';
  }
  if (state.players[seat]!.piecesLeft.roads < 1) {
    return 'No roads left';
  }
  if (state.lastSetupCornerId === null) {
    return 'Missing setup settlement anchor';
  }
  const incident = state.board.topology.cornerEdges[state.lastSetupCornerId];
  if (!incident || !incident.includes(edgeId)) {
    return 'Setup road must touch your just-placed settlement';
  }
  if (state.roads[edgeId] !== undefined) {
    return 'Edge already has a road';
  }
  return null;
}

export function handleSetupRoad(
  state: GameState,
  seat: number,
  edgeId: string,
): { state: GameState; events: GameEventPayload[] } {
  const nextSetupIndex = state.setupIndex + 1;
  const setupFinished = nextSetupIndex >= state.setupOrder.length;

  let nextState: GameState = {
    ...state,
    roads: { ...state.roads, [edgeId]: seat },
    lastSetupCornerId: null,
    setupIndex: nextSetupIndex,
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    piecesLeft: {
      ...p.piecesLeft,
      roads: p.piecesLeft.roads - 1,
    },
  }));
  nextState = recordPieceBuilt(nextState, seat, 'roads');

  if (setupFinished) {
    // The last player to place in reverse order is seat 0, who takes the first turn.
    const firstPlayer = 0;
    const player2Seat =
      nextState.config.seats >= 5 && nextState.config.fiveSixRule === 'paired'
        ? (firstPlayer + 3) % nextState.config.seats
        : null;
    nextState = {
      ...nextState,
      phase: 'beforeRoll',
      turnNumber: 1,
      actionEpoch: 1,
      currentPlayer: firstPlayer,
      activeSeat: firstPlayer,
      player2Seat,
      devCardPlayedThisEpoch: false,
      lastRoll: null,
    };
  } else {
    nextState = {
      ...nextState,
      phase: 'setupSettlement',
      activeSeat: state.setupOrder[nextSetupIndex]!,
    };
  }

  const events: GameEventPayload[] = [{ type: 'setupRoad', seat, edgeId }];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export { subResources };
