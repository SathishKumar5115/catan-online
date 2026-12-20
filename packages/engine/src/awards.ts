import {
  LARGEST_ARMY_MIN,
  LONGEST_ROAD_MIN,
  type GameEventPayload,
  type GameState,
} from '@catan/shared';

/**
 * Computes the longest simple path (each edge used at most once) through a player's
 * roads without passing through any corner occupied by an opponent's building.
 * A path may start or end at an opponent's building, just not traverse through it.
 */
export function computeLongestRoadLength(
  state: GameState,
  seat: number,
): number {
  const { edgeCorners } = state.board.topology;
  const playerEdges: string[] = [];
  const cornerToPlayerEdges = new Map<string, string[]>();

  for (const [edgeId, owner] of Object.entries(state.roads)) {
    if (owner !== seat) continue;
    playerEdges.push(edgeId);
    const [c1, c2] = edgeCorners[edgeId]!;
    let list1 = cornerToPlayerEdges.get(c1);
    if (!list1) {
      list1 = [];
      cornerToPlayerEdges.set(c1, list1);
    }
    list1.push(edgeId);

    let list2 = cornerToPlayerEdges.get(c2);
    if (!list2) {
      list2 = [];
      cornerToPlayerEdges.set(c2, list2);
    }
    list2.push(edgeId);
  }

  if (playerEdges.length === 0) return 0;

  let best = 0;
  const visited = new Set<string>();

  function dfs(currentCorner: string, depth: number): void {
    if (depth > best) best = depth;

    // Cannot pass through a corner holding an opponent's building.
    const building = state.buildings[currentCorner];
    if (building && building.seat !== seat) {
      return;
    }

    const incident = cornerToPlayerEdges.get(currentCorner);
    if (!incident) return;

    for (const edgeId of incident) {
      if (visited.has(edgeId)) continue;
      visited.add(edgeId);
      const [c1, c2] = edgeCorners[edgeId]!;
      const nextCorner = c1 === currentCorner ? c2 : c1;
      dfs(nextCorner, depth + 1);
      visited.delete(edgeId);
    }
  }

  for (const startEdge of playerEdges) {
    const [c1, c2] = edgeCorners[startEdge]!;
    visited.add(startEdge);
    dfs(c2, 1);
    dfs(c1, 1);
    visited.delete(startEdge);
  }

  return best;
}

export function recomputeLongestRoad(state: GameState): {
  state: GameState;
  events: GameEventPayload[];
} {
  const lengths: number[] = state.players.map((p) =>
    computeLongestRoadLength(state, p.seat),
  );

  let maxLen = 0;
  for (const len of lengths) {
    if (len > maxLen) maxLen = len;
  }

  const prevHolder = state.longestRoad.holder;
  let newHolder: number | null = null;
  let newLength = 0;

  if (maxLen >= LONGEST_ROAD_MIN) {
    const leaders: number[] = [];
    for (let seat = 0; seat < lengths.length; seat++) {
      if (lengths[seat] === maxLen) {
        leaders.push(seat);
      }
    }

    if (leaders.length === 1) {
      newHolder = leaders[0]!;
      newLength = maxLen;
    } else if (prevHolder !== null && leaders.includes(prevHolder)) {
      // Holder keeps the card if still tied for longest.
      newHolder = prevHolder;
      newLength = maxLen;
    } else {
      // Tie with no current holder (or previous holder no longer tied for longest) -> set aside.
      newHolder = null;
      newLength = 0;
    }
  }

  if (
    newHolder === state.longestRoad.holder &&
    newLength === state.longestRoad.length
  ) {
    return { state, events: [] };
  }

  const nextState: GameState = {
    ...state,
    longestRoad: { holder: newHolder, length: newLength },
  };

  const events: GameEventPayload[] = [];
  if (newHolder !== state.longestRoad.holder) {
    events.push({
      type: 'longestRoadChanged',
      holder: newHolder,
      length: newLength,
    });
  }

  return { state: nextState, events };
}

export function updateLargestArmy(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  const knights = state.players[seat]!.knightsPlayed;
  if (knights < LARGEST_ARMY_MIN) {
    return { state, events: [] };
  }

  const prev = state.largestArmy;
  if (prev.holder === seat) {
    if (knights === prev.length) return { state, events: [] };
    return {
      state: { ...state, largestArmy: { holder: seat, length: knights } },
      events: [],
    };
  }

  // Strictly more knights required to take Largest Army from another player.
  if (prev.holder === null || knights > prev.length) {
    const nextState: GameState = {
      ...state,
      largestArmy: { holder: seat, length: knights },
    };
    return {
      state: nextState,
      events: [
        {
          type: 'largestArmyChanged',
          holder: seat,
          length: knights,
        },
      ],
    };
  }

  return { state, events: [] };
}
