import {
  BOARD_SPECS,
  type BoardLayout,
  type BoardState,
  type BoardTopology,
  type HarborSlot,
  type HarborType,
  type HexTile,
  type Terrain,
} from '@catan/shared';
import { shuffle } from './rng.js';

const MAX_TOKEN_SHUFFLE_TRIES = 10_000;

const topologyCache = new Map<BoardLayout, BoardTopology>();

export function makeEdgeId(c1: string, c2: string): string {
  return c1 < c2 ? `${c1}|${c2}` : `${c2}|${c1}`;
}

function hexCornerCoords(x: number, y: number): readonly [number, number][] {
  return [
    [x, y - 2],
    [x + 1, y - 1],
    [x + 1, y + 1],
    [x, y + 2],
    [x - 1, y + 1],
    [x - 1, y - 1],
  ];
}

function freezeRecordOfArrays<T>(
  obj: Record<string, readonly T[]>,
): Readonly<Record<string, readonly T[]>> {
  for (const key of Object.keys(obj)) {
    Object.freeze(obj[key]);
  }
  return Object.freeze(obj);
}

/**
 * Build and cache the frozen topological lookup tables for a Catan board layout.
 * Uses the exact pointy-top integer grid:
 *   row r of length n: hex centres x = -(n - 1) + 2i, y = 3 * (r - mid)
 *   corners: (x, y-2), (x+1, y-1), (x+1, y+1), (x, y+2), (x-1, y+1), (x-1, y-1)
 */
export function buildTopology(layout: BoardLayout): BoardTopology {
  const cached = topologyCache.get(layout);
  if (cached) return cached;

  const spec = BOARD_SPECS[layout];
  const rows = spec.rows;
  const mid = Math.floor(rows.length / 2);

  const hexIds: string[] = [];
  const hexCorners: Record<string, string[]> = {};
  const cornerHexes: Record<string, string[]> = {};
  const cornerNeighborsSet: Record<string, Set<string>> = {};
  const cornerEdgesSet: Record<string, Set<string>> = {};
  const edgeCorners: Record<string, [string, string]> = {};
  const edgeHexes: Record<string, string[]> = {};

  let hexIndex = 0;
  let firstHexTopRightEdge: string | null = null;

  for (let r = 0; r < rows.length; r++) {
    const n = rows[r]!;
    const y = 3 * (r - mid);
    for (let i = 0; i < n; i++) {
      const x = -(n - 1) + 2 * i;
      const hexId = `h${hexIndex}`;
      hexIds.push(hexId);

      const corners = hexCornerCoords(x, y).map(([cx, cy]) => `${cx},${cy}`);
      hexCorners[hexId] = corners;

      for (let k = 0; k < 6; k++) {
        const c1 = corners[k]!;
        const c2 = corners[(k + 1) % 6]!;

        if (!cornerHexes[c1]) cornerHexes[c1] = [];
        cornerHexes[c1]!.push(hexId);

        if (!cornerNeighborsSet[c1]) cornerNeighborsSet[c1] = new Set();
        if (!cornerNeighborsSet[c2]) cornerNeighborsSet[c2] = new Set();
        cornerNeighborsSet[c1]!.add(c2);
        cornerNeighborsSet[c2]!.add(c1);

        const edgeId = makeEdgeId(c1, c2);
        if (!edgeCorners[edgeId]) {
          edgeCorners[edgeId] = c1 < c2 ? [c1, c2] : [c2, c1];
        }
        if (!edgeHexes[edgeId]) edgeHexes[edgeId] = [];
        edgeHexes[edgeId]!.push(hexId);

        if (!cornerEdgesSet[c1]) cornerEdgesSet[c1] = new Set();
        if (!cornerEdgesSet[c2]) cornerEdgesSet[c2] = new Set();
        cornerEdgesSet[c1]!.add(edgeId);
        cornerEdgesSet[c2]!.add(edgeId);

        if (hexIndex === 0 && k === 0) {
          firstHexTopRightEdge = edgeId;
        }
      }

      hexIndex++;
    }
  }

  const cornerIds = Object.keys(cornerHexes).sort();
  const edgeIds = Object.keys(edgeCorners).sort();

  const cornerNeighbors: Record<string, string[]> = {};
  const cornerEdges: Record<string, string[]> = {};
  for (const c of cornerIds) {
    cornerNeighbors[c] = Array.from(cornerNeighborsSet[c]!).sort();
    cornerEdges[c] = Array.from(cornerEdgesSet[c]!).sort();
  }

  const hexNeighborsSet: Record<string, Set<string>> = {};
  for (const h of hexIds) {
    hexNeighborsSet[h] = new Set();
  }
  for (const edgeId of edgeIds) {
    const hs = edgeHexes[edgeId]!;
    if (hs.length === 2) {
      const hA = hs[0]!;
      const hB = hs[1]!;
      hexNeighborsSet[hA]!.add(hB);
      hexNeighborsSet[hB]!.add(hA);
    }
  }
  const hexNeighbors: Record<string, string[]> = {};
  for (const h of hexIds) {
    hexNeighbors[h] = Array.from(hexNeighborsSet[h]!).sort();
  }

  // Walk coastal edges in order around the coast via shared coastal corners.
  const coastalEdgeSet = new Set<string>();
  const coastalCornerEdges: Record<string, string[]> = {};
  for (const edgeId of edgeIds) {
    if (edgeHexes[edgeId]!.length === 1) {
      coastalEdgeSet.add(edgeId);
      const [c1, c2] = edgeCorners[edgeId]!;
      if (!coastalCornerEdges[c1]) coastalCornerEdges[c1] = [];
      if (!coastalCornerEdges[c2]) coastalCornerEdges[c2] = [];
      coastalCornerEdges[c1]!.push(edgeId);
      coastalCornerEdges[c2]!.push(edgeId);
    }
  }

  for (const [corner, edges] of Object.entries(coastalCornerEdges)) {
    if (edges.length !== 2) {
      throw new Error(
        `Expected coastal corner ${corner} to touch 2 coastal edges, got ${edges.length}`,
      );
    }
  }

  // Start on h0's top-right coastal edge (from corner 0 to corner 1) so walk proceeds clockwise.
  const h0Corners = hexCorners['h0']!;
  const startCorner = h0Corners[0]!;
  const nextCornerInitial = h0Corners[1]!;
  const startEdge = firstHexTopRightEdge!;
  if (!coastalEdgeSet.has(startEdge)) {
    throw new Error(`Expected initial edge ${startEdge} to be coastal`);
  }

  const coastalEdges: string[] = [startEdge];
  let prevEdge = startEdge;
  let currCorner = nextCornerInitial;

  while (coastalEdges.length < coastalEdgeSet.size) {
    const incident = coastalCornerEdges[currCorner]!;
    const nextEdge = incident[0] === prevEdge ? incident[1]! : incident[0]!;
    if (nextEdge === startEdge) break;
    coastalEdges.push(nextEdge);
    const [eA, eB] = edgeCorners[nextEdge]!;
    currCorner = eA === currCorner ? eB : eA;
    prevEdge = nextEdge;
  }

  if (coastalEdges.length !== coastalEdgeSet.size || currCorner !== startCorner) {
    throw new Error(
      `Coastal walk failed: walked ${coastalEdges.length} of ${coastalEdgeSet.size} edges`,
    );
  }

  const topology: BoardTopology = Object.freeze({
    layout,
    hexIds: Object.freeze(hexIds),
    cornerIds: Object.freeze(cornerIds),
    edgeIds: Object.freeze(edgeIds),
    hexCorners: freezeRecordOfArrays(hexCorners),
    hexNeighbors: freezeRecordOfArrays(hexNeighbors),
    cornerHexes: freezeRecordOfArrays(cornerHexes),
    cornerNeighbors: freezeRecordOfArrays(cornerNeighbors),
    cornerEdges: freezeRecordOfArrays(cornerEdges),
    edgeCorners: Object.freeze(
      Object.fromEntries(
        Object.entries(edgeCorners).map(([k, v]) => [k, Object.freeze(v)]),
      ),
    ),
    edgeHexes: freezeRecordOfArrays(edgeHexes),
    coastalEdges: Object.freeze(coastalEdges),
  });

  topologyCache.set(layout, topology);
  return topology;
}

function expandTerrains(terrains: Readonly<Record<Terrain, number>>): Terrain[] {
  const list: Terrain[] = [];
  const order: readonly Terrain[] = [
    'forest',
    'pasture',
    'fields',
    'hills',
    'mountains',
    'desert',
  ];
  for (const t of order) {
    for (let i = 0; i < terrains[t]; i++) {
      list.push(t);
    }
  }
  return list;
}

function hasAdjacentRedTokens(
  hexIds: readonly string[],
  tokensByHex: Readonly<Record<string, number | null>>,
  hexNeighbors: Readonly<Record<string, readonly string[]>>,
): boolean {
  for (const hexId of hexIds) {
    const token = tokensByHex[hexId];
    if (token !== 6 && token !== 8) continue;
    const neighbors = hexNeighbors[hexId]!;
    for (const neighborId of neighbors) {
      const nToken = tokensByHex[neighborId];
      if (nToken === 6 || nToken === 8) {
        return true;
      }
    }
  }
  return false;
}

export interface GeneratedBoardResult {
  readonly board: BoardState;
  readonly robberHexId: string;
  readonly nextSeed: number;
}

export function generateBoard(
  layout: BoardLayout,
  seed: number,
): GeneratedBoardResult {
  const spec = BOARD_SPECS[layout];
  const topology = buildTopology(layout);
  let currentSeed = seed;

  // Build hex centre coordinates in row order matching buildTopology.
  const rows = spec.rows;
  const mid = Math.floor(rows.length / 2);
  const coords: Array<{ x: number; y: number }> = [];
  for (let r = 0; r < rows.length; r++) {
    const n = rows[r]!;
    const y = 3 * (r - mid);
    for (let i = 0; i < n; i++) {
      coords.push({ x: -(n - 1) + 2 * i, y });
    }
  }

  // Shuffle terrain onto hexes.
  const terrainRes = shuffle(expandTerrains(spec.terrains), currentSeed);
  currentSeed = terrainRes.nextSeed;
  const terrains = terrainRes.items;

  const nonDesertHexIds: string[] = [];
  let firstDesertHexId: string | null = null;
  for (let i = 0; i < topology.hexIds.length; i++) {
    const hexId = topology.hexIds[i]!;
    if (terrains[i] === 'desert') {
      if (firstDesertHexId === null) firstDesertHexId = hexId;
    } else {
      nonDesertHexIds.push(hexId);
    }
  }

  if (firstDesertHexId === null) {
    throw new Error('Board must contain at least one desert hex');
  }

  // Shuffle number tokens onto non-desert hexes until no 6 or 8 touches another 6 or 8.
  let tokensByHex: Record<string, number | null> | null = null;
  for (let attempt = 0; attempt < MAX_TOKEN_SHUFFLE_TRIES; attempt++) {
    const tokRes = shuffle(spec.tokens, currentSeed);
    currentSeed = tokRes.nextSeed;
    const candidate: Record<string, number | null> = {};
    for (const hexId of topology.hexIds) {
      candidate[hexId] = null;
    }
    for (let i = 0; i < nonDesertHexIds.length; i++) {
      candidate[nonDesertHexIds[i]!] = tokRes.items[i]!;
    }
    if (!hasAdjacentRedTokens(topology.hexIds, candidate, topology.hexNeighbors)) {
      tokensByHex = candidate;
      break;
    }
  }

  if (tokensByHex === null) {
    throw new Error(
      `Failed to assign number tokens without adjacent 6/8 within ${MAX_TOKEN_SHUFFLE_TRIES} tries`,
    );
  }

  const hexes: HexTile[] = topology.hexIds.map((id, i) => ({
    id,
    x: coords[i]!.x,
    y: coords[i]!.y,
    terrain: terrains[i]!,
    token: tokensByHex[id]!,
  }));

  // Harbor slots: evenly spaced along coastalEdges.
  const k = spec.harbors.length;
  const coastLen = topology.coastalEdges.length;
  const harborTypeRes = shuffle(spec.harbors, currentSeed);
  currentSeed = harborTypeRes.nextSeed;

  const harbors: HarborSlot[] = [];
  const cornerHarbors: Record<string, HarborType> = {};

  for (let i = 0; i < k; i++) {
    const coastIdx = Math.round((i * coastLen) / k) % coastLen;
    const edgeId = topology.coastalEdges[coastIdx]!;
    const corners = topology.edgeCorners[edgeId]!;
    const type = harborTypeRes.items[i]!;
    harbors.push({ edgeId, corners, type });
    cornerHarbors[corners[0]] = type;
    cornerHarbors[corners[1]] = type;
  }

  const board: BoardState = {
    layout,
    hexes,
    harbors,
    cornerHarbors,
    topology,
  };

  return {
    board,
    robberHexId: firstDesertHexId,
    nextSeed: currentSeed,
  };
}
