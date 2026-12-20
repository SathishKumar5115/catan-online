import {
  WIN_POINTS,
  type GameEventPayload,
  type GameState,
} from '@catan/shared';

export function computePlayerPoints(
  state: GameState,
  seat: number,
): { publicPoints: number; totalPoints: number } {
  let publicPoints = 0;

  for (const building of Object.values(state.buildings)) {
    if (building.seat !== seat) continue;
    publicPoints += building.kind === 'city' ? 2 : 1;
  }

  if (state.longestRoad.holder === seat) {
    publicPoints += 2;
  }
  if (state.largestArmy.holder === seat) {
    publicPoints += 2;
  }

  const player = state.players[seat]!;
  let vpCards = 0;
  for (const card of player.devCards) {
    if (card.type === 'victoryPoint') vpCards++;
  }

  return {
    publicPoints,
    totalPoints: publicPoints + vpCards,
  };
}

export function syncAllPlayerPoints(state: GameState): GameState {
  let changed = false;
  const nextPlayers = state.players.map((p) => {
    const { publicPoints, totalPoints } = computePlayerPoints(state, p.seat);
    if (p.publicPoints === publicPoints && p.totalPoints === totalPoints) {
      return p;
    }
    changed = true;
    return { ...p, publicPoints, totalPoints };
  });

  return changed ? { ...state, players: nextPlayers } : state;
}

/**
 * Checks if `seat` has reached WIN_POINTS (10) during their own turn or pairedAction phase.
 * Must NEVER be called for off-turn players or during specialBuild.
 */
export function checkVictoryForSeat(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[]; won: boolean } {
  const synced = syncAllPlayerPoints(state);
  const player = synced.players[seat]!;
  if (player.totalPoints < WIN_POINTS) {
    return { state: synced, events: [], won: false };
  }

  const points: Record<number, number> = {};
  for (const p of synced.players) {
    points[p.seat] = p.totalPoints;
  }

  const nextState: GameState = {
    ...synced,
    phase: 'gameOver',
    winner: seat,
    currentTrade: null,
    pendingDiscards: {},
    stealCandidates: [],
    robberReturnPhase: null,
    freeRoadsRemaining: 0,
    freeRoadsReturnPhase: null,
    specialBuildQueue: [],
  };

  return {
    state: nextState,
    events: [{ type: 'gameOver', winner: seat, points }],
    won: true,
  };
}
