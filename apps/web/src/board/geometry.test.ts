import { describe, expect, it } from 'vitest';
import type { BoardLayout, BoardState, HarborSlot, HexTile } from '@catan/shared';
import {
  buildCoastlinePolygon,
  computeBoardBounds,
  computeHarborGeometry,
  cornerToPixel,
  edgeToPixels,
  gridToPixel,
  HEX_CORNER_OFFSETS,
  hexPolygonPoints,
  tokenPips,
} from './geometry.js';

function makeTestBoard(layout: BoardLayout): BoardState {
  const rows = layout === 'base' ? [3, 4, 5, 4, 3] : [3, 4, 5, 6, 5, 4, 3];
  const mid = Math.floor(rows.length / 2);
  const hexes: HexTile[] = [];
  const hexCorners: Record<string, string[]> = {};
  const cornerHexes: Record<string, string[]> = {};
  const edgeCorners: Record<string, [string, string]> = {};
  const edgeHexes: Record<string, string[]> = {};
  const cornerNeighbors: Record<string, Set<string>> = {};
  const cornerEdges: Record<string, Set<string>> = {};

  let idx = 0;
  for (let r = 0; r < rows.length; r++) {
    const n = rows[r]!;
    const y = 3 * (r - mid);
    for (let i = 0; i < n; i++) {
      const x = -(n - 1) + 2 * i;
      const id = `h${idx++}`;
      hexes.push({ id, x, y, terrain: idx === 1 ? 'desert' : 'forest', token: idx === 1 ? null : 6 });
      const cids = HEX_CORNER_OFFSETS.map(([dx, dy]) => `${x + dx},${y + dy}`);
      hexCorners[id] = cids;
      for (const c of cids) {
        (cornerHexes[c] ??= []).push(id);
        cornerNeighbors[c] ??= new Set();
        cornerEdges[c] ??= new Set();
      }
      for (let k = 0; k < 6; k++) {
        const a = cids[k]!;
        const b = cids[(k + 1) % 6]!;
        const pair: [string, string] = a < b ? [a, b] : [b, a];
        const eid = `${pair[0]}|${pair[1]}`;
        edgeCorners[eid] = pair;
        (edgeHexes[eid] ??= []).push(id);
        cornerNeighbors[a]!.add(b);
        cornerNeighbors[b]!.add(a);
        cornerEdges[a]!.add(eid);
        cornerEdges[b]!.add(eid);
      }
    }
  }

  // Walk coastal edges in order
  const coastalSet = new Set(
    Object.entries(edgeHexes)
      .filter(([, hs]) => hs.length === 1)
      .map(([eid]) => eid),
  );
  const coastalEdges: string[] = [];
  const firstEdge = Array.from(coastalSet)[0]!;
  coastalEdges.push(firstEdge);
  const visited = new Set([firstEdge]);
  let curCorner = edgeCorners[firstEdge]![1];
  while (coastalEdges.length < coastalSet.size) {
    const nextEdge = Array.from(cornerEdges[curCorner]!).find(
      (eid) => coastalSet.has(eid) && !visited.has(eid),
    );
    if (!nextEdge) break;
    visited.add(nextEdge);
    coastalEdges.push(nextEdge);
    const pair = edgeCorners[nextEdge]!;
    curCorner = pair[0] === curCorner ? pair[1] : pair[0];
  }

  const harborCount = layout === 'base' ? 9 : 11;
  const harbors: HarborSlot[] = [];
  const cornerHarbors: Record<string, 'generic'> = {};
  for (let i = 0; i < harborCount; i++) {
    const eid = coastalEdges[Math.round((i * coastalEdges.length) / harborCount) % coastalEdges.length]!;
    const corners = edgeCorners[eid]!;
    harbors.push({ edgeId: eid, corners, type: 'generic' });
    cornerHarbors[corners[0]] = 'generic';
    cornerHarbors[corners[1]] = 'generic';
  }

  return {
    layout,
    hexes,
    harbors,
    cornerHarbors,
    topology: {
      layout,
      hexIds: hexes.map((h) => h.id),
      cornerIds: Object.keys(cornerHexes),
      edgeIds: Object.keys(edgeCorners),
      hexCorners,
      hexNeighbors: {},
      cornerHexes,
      cornerNeighbors: Object.fromEntries(
        Object.entries(cornerNeighbors).map(([k, v]) => [k, Array.from(v)]),
      ),
      cornerEdges: Object.fromEntries(
        Object.entries(cornerEdges).map(([k, v]) => [k, Array.from(v)]),
      ),
      edgeCorners,
      edgeHexes,
      coastalEdges,
    },
  };
}

describe('board SVG geometry', () => {
  it('maps grid coordinates accurately to pointy-top hex pixels', () => {
    const s = 60;
    expect(gridToPixel(0, 0, s)).toEqual({ x: 0, y: 0 });
    const topCorner = gridToPixel(0, -2, s);
    expect(topCorner.x).toBeCloseTo(0, 6);
    expect(topCorner.y).toBeCloseTo(-s, 6);

    const poly = hexPolygonPoints({ x: 0, y: 0 }, s);
    expect(poly).toHaveLength(6);
    for (const pt of poly) {
      expect(Math.hypot(pt.x, pt.y)).toBeCloseTo(s, 5);
    }
    // Each edge of a hex has length s
    for (let i = 0; i < 6; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % 6]!;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(s, 5);
    }
  });

  it('produces valid coastline, harbor positions, and bounds for both base (19) and ext56 (30) layouts', () => {
    for (const [layout, expectedHexes, expectedCoast, expectedHarbors] of [
      ['base', 19, 30, 9],
      ['ext56', 30, 38, 11],
    ] as const) {
      const board = makeTestBoard(layout);
      expect(board.hexes).toHaveLength(expectedHexes);

      const coast = buildCoastlinePolygon(board, 50);
      expect(coast).toHaveLength(expectedCoast);
      // Every consecutive coastal segment has length == hexSize (50)
      for (let i = 0; i < coast.length; i++) {
        const a = coast[i]!;
        const b = coast[(i + 1) % coast.length]!;
        expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(50, 4);
      }

      const harbors = computeHarborGeometry(board, 50);
      expect(harbors).toHaveLength(expectedHarbors);
      for (const h of harbors) {
        // Badge sits in the sea outside the edge midpoint
        const edge = edgeToPixels(h.slot.edgeId, 50);
        const distFromMid = Math.hypot(
          h.badgeCenter.x - edge.mid.x,
          h.badgeCenter.y - edge.mid.y,
        );
        expect(distFromMid).toBeGreaterThan(20);
        expect(h.cornerA).toEqual(cornerToPixel(h.slot.corners[0], 50));
      }

      const bounds = computeBoardBounds(board, 50);
      expect(bounds.width).toBeGreaterThan(0);
      expect(bounds.height).toBeGreaterThan(0);
      for (const h of harbors) {
        expect(h.badgeCenter.x).toBeGreaterThan(bounds.minX);
        expect(h.badgeCenter.x).toBeLessThan(bounds.maxX);
        expect(h.badgeCenter.y).toBeGreaterThan(bounds.minY);
        expect(h.badgeCenter.y).toBeLessThan(bounds.maxY);
      }
    }
  });

  it('computes probability pips accurately for tokens 2..12', () => {
    expect(tokenPips(2)).toBe(1);
    expect(tokenPips(6)).toBe(5);
    expect(tokenPips(8)).toBe(5);
    expect(tokenPips(12)).toBe(1);
  });
});
