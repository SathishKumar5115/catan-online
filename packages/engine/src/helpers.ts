import {
  RESOURCES,
  addResources,
  emptyResources,
  hasResources,
  type GameEventPayload,
  type GameLogEntry,
  type GameState,
  type PlayerMatchStats,
  type PlayerState,
  type Resource,
  type ResourceMap,
  type TradeResponse,
} from '@catan/shared';

export type ResourceGainSource = keyof PlayerMatchStats['gainedBySource'];

export function createEmptyPlayerStats(): PlayerMatchStats {
  return {
    gainedBySource: {
      setup: emptyResources(),
      production: emptyResources(),
      bankTrade: emptyResources(),
      playerTrade: emptyResources(),
      steal: emptyResources(),
      monopoly: emptyResources(),
      yearOfPlenty: emptyResources(),
    },
    lostToDiscard: emptyResources(),
    lostToSteal: emptyResources(),
    piecesBuilt: {
      roads: 0,
      settlements: 0,
      cities: 0,
    },
    devCardsBought: 0,
  };
}

export function createEmptyDiceHistogram(): Record<number, number> {
  const hist: Record<number, number> = {};
  for (let t = 2; t <= 12; t++) {
    hist[t] = 0;
  }
  return hist;
}

export function updatePlayer(
  state: GameState,
  seat: number,
  updater: (p: PlayerState) => PlayerState,
): GameState {
  const nextPlayers = state.players.map((p) =>
    p.seat === seat ? updater(p) : p,
  );
  return { ...state, players: nextPlayers };
}

export function updatePlayerStats(
  state: GameState,
  seat: number,
  updater: (s: PlayerMatchStats) => PlayerMatchStats,
): GameState {
  const prev = state.stats.players[seat]!;
  return {
    ...state,
    stats: {
      ...state.stats,
      players: {
        ...state.stats.players,
        [seat]: updater(prev),
      },
    },
  };
}

export function recordResourcesGained(
  state: GameState,
  seat: number,
  source: ResourceGainSource,
  delta: Readonly<ResourceMap>,
): GameState {
  return updatePlayerStats(state, seat, (s) => ({
    ...s,
    gainedBySource: {
      ...s.gainedBySource,
      [source]: addResources(s.gainedBySource[source], delta),
    },
  }));
}

export function recordResourcesLost(
  state: GameState,
  seat: number,
  kind: 'lostToDiscard' | 'lostToSteal',
  delta: Readonly<ResourceMap>,
): GameState {
  return updatePlayerStats(state, seat, (s) => ({
    ...s,
    [kind]: addResources(s[kind], delta),
  }));
}

export function recordPieceBuilt(
  state: GameState,
  seat: number,
  piece: 'roads' | 'settlements' | 'cities',
): GameState {
  return updatePlayerStats(state, seat, (s) => ({
    ...s,
    piecesBuilt: {
      ...s.piecesBuilt,
      [piece]: s.piecesBuilt[piece] + 1,
    },
  }));
}

export function recordDevCardBought(state: GameState, seat: number): GameState {
  return updatePlayerStats(state, seat, (s) => ({
    ...s,
    devCardsBought: s.devCardsBought + 1,
  }));
}

export function singleResourceMap(resource: Resource, count = 1): ResourceMap {
  const map = emptyResources();
  map[resource] = count;
  return map;
}

export function appendLogEvents(
  state: GameState,
  events: readonly GameEventPayload[],
): { state: GameState; entries: GameLogEntry[] } {
  if (events.length === 0) return { state, entries: [] };
  let nextId = state.log.length;
  const entries: GameLogEntry[] = events.map((payload) => {
    const entry: GameLogEntry = {
      id: nextId++,
      turn: state.turnNumber,
      audience: 'all',
      payload,
    };
    return entry;
  });
  return {
    state: { ...state, log: [...state.log, ...entries] },
    entries,
  };
}

export function getPlayerBestBankRate(
  state: GameState,
  seat: number,
  resource: Resource,
): number {
  let rate = 4;
  for (const [cornerId, building] of Object.entries(state.buildings)) {
    if (building.seat !== seat) continue;
    const harbor = state.board.cornerHarbors[cornerId];
    if (!harbor) continue;
    if (harbor === resource) return 2;
    if (harbor === 'generic' && rate > 3) rate = 3;
  }
  return rate;
}

/**
 * Checks if `seat` can legally build a road on `edgeId` during normal play
 * (main, pairedAction, specialBuild, freeRoads).
 */
export function canBuildRoadAt(
  state: GameState,
  seat: number,
  edgeId: string,
): boolean {
  const corners = state.board.topology.edgeCorners[edgeId];
  if (!corners) return false;
  if (state.roads[edgeId] !== undefined) return false;

  for (const cornerId of corners) {
    const building = state.buildings[cornerId];
    if (building) {
      // Connects directly to own building; opponent building blocks passing through.
      if (building.seat === seat) return true;
      continue;
    }
    // Unoccupied corner: check if any adjacent edge belongs to `seat`.
    const adjEdges = state.board.topology.cornerEdges[cornerId]!;
    for (const adjEdgeId of adjEdges) {
      if (adjEdgeId !== edgeId && state.roads[adjEdgeId] === seat) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Checks if `seat` can legally place a settlement on `cornerId`.
 * Distance rule always applies. If `requireConnectedRoad` is true (post-setup),
 * at least one incident edge must be owned by `seat`.
 */
export function canBuildSettlementAt(
  state: GameState,
  seat: number,
  cornerId: string,
  requireConnectedRoad: boolean,
): boolean {
  const neighbors = state.board.topology.cornerNeighbors[cornerId];
  if (!neighbors) return false;
  if (state.buildings[cornerId] !== undefined) return false;

  for (const n of neighbors) {
    if (state.buildings[n] !== undefined) return false;
  }

  if (!requireConnectedRoad) return true;

  const edges = state.board.topology.cornerEdges[cornerId]!;
  return edges.some((e) => state.roads[e] === seat);
}

export function canUpgradeCityAt(
  state: GameState,
  seat: number,
  cornerId: string,
): boolean {
  const building = state.buildings[cornerId];
  return (
    building !== undefined &&
    building.seat === seat &&
    building.kind === 'settlement'
  );
}

export function getLegalRoadEdges(state: GameState, seat: number): string[] {
  const out: string[] = [];
  for (const edgeId of state.board.topology.edgeIds) {
    if (canBuildRoadAt(state, seat, edgeId)) {
      out.push(edgeId);
    }
  }
  return out;
}

export function getLegalSettlementCorners(
  state: GameState,
  seat: number,
  requireConnectedRoad: boolean,
): string[] {
  const out: string[] = [];
  for (const cornerId of state.board.topology.cornerIds) {
    if (canBuildSettlementAt(state, seat, cornerId, requireConnectedRoad)) {
      out.push(cornerId);
    }
  }
  return out;
}

export function getLegalCityCorners(state: GameState, seat: number): string[] {
  const out: string[] = [];
  for (const cornerId of state.board.topology.cornerIds) {
    if (canUpgradeCityAt(state, seat, cornerId)) {
      out.push(cornerId);
    }
  }
  return out;
}

export function getPlayableDevCards(
  state: GameState,
  seat: number,
): readonly GameState['players'][number]['devCards'][number][] {
  if (state.devCardPlayedThisEpoch) return [];
  const player = state.players[seat]!;
  return player.devCards.filter(
    (c) => c.type !== 'victoryPoint' && c.boughtEpoch < state.actionEpoch,
  );
}

export function hasNonZeroResources(map: Readonly<ResourceMap>): boolean {
  for (const res of RESOURCES) {
    if (map[res] > 0) return true;
  }
  return false;
}

export function hasOverlapResources(
  a: Readonly<ResourceMap>,
  b: Readonly<ResourceMap>,
): boolean {
  for (const res of RESOURCES) {
    if (a[res] > 0 && b[res] > 0) return true;
  }
  return false;
}

/**
 * After any hand changes while an offer is open, clear any acceptor or counter
 * whose owner can no longer cover their side, and close the offer if the active
 * proposer can no longer cover `give`.
 */
export function revalidateCurrentTrade(state: GameState): GameState {
  const offer = state.currentTrade;
  if (!offer) return state;

  const proposer = state.players[offer.fromSeat]!;
  if (!hasResources(proposer.resources, offer.give)) {
    return { ...state, currentTrade: null };
  }

  let changed = false;
  const nextResponses: Record<number, TradeResponse> = { ...offer.responses };
  for (const seat of offer.toSeats) {
    const resp = nextResponses[seat];
    const responder = state.players[seat]!;
    if (resp === 'accepted') {
      if (!hasResources(responder.resources, offer.ask)) {
        nextResponses[seat] = 'pending';
        changed = true;
      }
    } else if (typeof resp === 'object' && resp !== null && 'counter' in resp) {
      if (!hasResources(responder.resources, resp.counter.give)) {
        nextResponses[seat] = 'pending';
        changed = true;
      }
    }
  }

  if (!changed) return state;
  return {
    ...state,
    currentTrade: {
      ...offer,
      responses: nextResponses,
    },
  };
}
