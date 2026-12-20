import {
  cloneResources,
  totalResources,
  type GameLogEntry,
  type GameState,
  type PlayerView,
  type PublicGameEventPayload,
  type PublicLogEntry,
  type PublicPlayerView,
  type ViewerDevCard,
  type ViewerHand,
} from '@catan/shared';
import { computeLongestRoadLength } from './awards.js';

const roadLengthsCache = new WeakMap<
  object,
  WeakMap<object, readonly number[]>
>();

function getCachedRoadLengths(state: GameState): readonly number[] {
  let byBuildings = roadLengthsCache.get(state.roads);
  if (byBuildings) {
    const cached = byBuildings.get(state.buildings);
    if (cached) return cached;
  } else {
    byBuildings = new WeakMap();
    roadLengthsCache.set(state.roads, byBuildings);
  }
  const lengths = state.players.map((p) =>
    computeLongestRoadLength(state, p.seat),
  );
  byBuildings.set(state.buildings, lengths);
  return lengths;
}

function projectLogEntry(
  entry: GameLogEntry,
  viewer: number | 'spectator',
): PublicLogEntry | null {
  if (entry.audience !== 'all') {
    if (viewer === 'spectator' || !entry.audience.includes(viewer)) {
      return null;
    }
  }

  let payload: PublicGameEventPayload;
  if (entry.payload.type === 'steal') {
    const canSeeResource =
      viewer !== 'spectator' &&
      (viewer === entry.payload.thief || viewer === entry.payload.victim);
    payload = {
      type: 'steal',
      thief: entry.payload.thief,
      victim: entry.payload.victim,
      resource: canSeeResource ? entry.payload.resource : null,
    };
  } else {
    payload = entry.payload;
  }

  return {
    id: entry.id,
    turn: entry.turn,
    payload,
  };
}

/**
 * Projects the authoritative GameState for a single seat or spectator.
 * Zero-leak guarantee:
 *  - Never exposes another player's resource breakdown or dev card types
 *  - Never exposes devDeck order or rngSeed / config.seed
 *  - Steal events hide the stolen resource from everyone except thief & victim
 *  - Per-player match stats are only revealed at gameOver
 */
export function projectStateForPlayer(
  state: GameState,
  viewer: number | 'spectator',
): PlayerView {
  const isGameOver = state.phase === 'gameOver';
  const isDevPlayPhase =
    state.phase === 'beforeRoll' ||
    state.phase === 'main' ||
    state.phase === 'pairedAction';

  const roadLengths = getCachedRoadLengths(state);
  const players: PublicPlayerView[] = state.players.map((p) => {
    const base: PublicPlayerView = {
      seat: p.seat,
      resourceCount: totalResources(p.resources),
      devCardCount: p.devCards.length,
      knightsPlayed: p.knightsPlayed,
      piecesLeft: { ...p.piecesLeft },
      publicPoints: p.publicPoints,
      longestRoadLength: roadLengths[p.seat]!,
      specialBuildFlag: p.specialBuildFlag,
    };
    if (isGameOver) {
      const vpCount = p.devCards.filter((c) => c.type === 'victoryPoint').length;
      return {
        ...base,
        totalPoints: p.totalPoints,
        victoryPointCards: vpCount,
      };
    }
    return base;
  });

  let self: ViewerHand | null = null;
  if (viewer !== 'spectator') {
    const me = state.players[viewer];
    if (me) {
      const canPlayDevNow =
        isDevPlayPhase &&
        state.activeSeat === viewer &&
        !state.devCardPlayedThisEpoch;
      const devCards: ViewerDevCard[] = me.devCards.map((c) => ({
        id: c.id,
        type: c.type,
        boughtTurn: c.boughtTurn,
        playableNow:
          canPlayDevNow &&
          c.type !== 'victoryPoint' &&
          c.boughtEpoch < state.actionEpoch,
      }));
      self = {
        seat: me.seat,
        resources: cloneResources(me.resources),
        devCards,
        totalPoints: me.totalPoints,
      };
    }
  }

  const log: PublicLogEntry[] = [];
  for (const entry of state.log) {
    const projected = projectLogEntry(entry, viewer);
    if (projected) log.push(projected);
  }

  return {
    config: {
      seats: state.config.seats,
      layout: state.config.layout,
      fiveSixRule: state.config.fiveSixRule,
    },
    board: state.board,
    roads: { ...state.roads },
    buildings: { ...state.buildings },
    robberHexId: state.robberHexId,
    bank: cloneResources(state.bank),
    devDeckCount: state.devDeck.length,
    players,
    self,
    phase: state.phase,
    turnNumber: state.turnNumber,
    currentPlayer: state.currentPlayer,
    activeSeat: state.activeSeat,
    player2Seat: state.player2Seat,
    lastRoll: state.lastRoll,
    pendingDiscards: { ...state.pendingDiscards },
    stealCandidates: [...state.stealCandidates],
    freeRoadsRemaining: state.freeRoadsRemaining,
    specialBuildQueue: [...state.specialBuildQueue],
    currentTrade: state.currentTrade,
    longestRoad: { ...state.longestRoad },
    largestArmy: { ...state.largestArmy },
    winner: state.winner,
    log,
    diceHistogram: { ...state.stats.diceHistogram },
    finalStats: isGameOver ? state.stats.players : null,
    stepId: state.stepId,
  };
}
