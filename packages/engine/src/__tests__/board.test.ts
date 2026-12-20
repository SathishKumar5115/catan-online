import { describe, expect, it } from 'vitest';
import { BOARD_SPECS, type BoardLayout, type DevCardType, type HarborType, type Terrain } from '@catan/shared';
import { buildTopology, generateBoard } from '../board.js';
import { createLobbyState } from '../setup.js';

describe('board topology and generation', () => {
  it('builds exact required counts for base and ext56 layouts', () => {
    const base = buildTopology('base');
    expect(base.hexIds).toHaveLength(19);
    expect(base.cornerIds).toHaveLength(54);
    expect(base.edgeIds).toHaveLength(72);
    expect(base.coastalEdges).toHaveLength(30);

    const ext56 = buildTopology('ext56');
    expect(ext56.hexIds).toHaveLength(30);
    expect(ext56.cornerIds).toHaveLength(80);
    expect(ext56.edgeIds).toHaveLength(109);
    expect(ext56.coastalEdges).toHaveLength(38);
  });

  it.each<BoardLayout>(['base', 'ext56'])(
    'enforces adjacency symmetry and valid coastal perimeter walk (%s)',
    (layout) => {
      const topo = buildTopology(layout);

      // cornerNeighbors symmetry
      for (const c of topo.cornerIds) {
        const neighbors = topo.cornerNeighbors[c]!;
        expect(neighbors.length).toBeGreaterThanOrEqual(2);
        expect(neighbors.length).toBeLessThanOrEqual(3);
        for (const n of neighbors) {
          expect(topo.cornerNeighbors[n]).toContain(c);
        }
      }

      // hexNeighbors symmetry
      for (const h of topo.hexIds) {
        for (const nh of topo.hexNeighbors[h]!) {
          expect(topo.hexNeighbors[nh]).toContain(h);
        }
      }

      // edgeCorners <-> cornerEdges consistency
      for (const e of topo.edgeIds) {
        const [c1, c2] = topo.edgeCorners[e]!;
        expect(topo.cornerEdges[c1]).toContain(e);
        expect(topo.cornerEdges[c2]).toContain(e);
        expect(topo.cornerNeighbors[c1]).toContain(c2);
      }

      // coastalEdges form a single closed perimeter cycle with each consecutive pair sharing 1 corner
      const coast = topo.coastalEdges;
      expect(new Set(coast).size).toBe(coast.length);
      for (let i = 0; i < coast.length; i++) {
        const e1 = coast[i]!;
        const e2 = coast[(i + 1) % coast.length]!;
        expect(topo.edgeHexes[e1]).toHaveLength(1);
        const [a1, b1] = topo.edgeCorners[e1]!;
        const [a2, b2] = topo.edgeCorners[e2]!;
        const shared = [a1, b1].filter((c) => c === a2 || c === b2);
        expect(shared).toHaveLength(1);
      }
    },
  );

  it.each<BoardLayout>(['base', 'ext56'])(
    'generates deterministic boards with valid contents and non-overlapping harbor slots (%s)',
    (layout) => {
      const a = generateBoard(layout, 123456);
      const b = generateBoard(layout, 123456);
      expect(a.robberHexId).toBe(b.robberHexId);
      expect(a.board.hexes).toEqual(b.board.hexes);
      expect(a.board.harbors).toEqual(b.board.harbors);
      expect(a.nextSeed).toBe(b.nextSeed);

      // No two harbor edges share a corner
      const harborCornerSet = new Set<string>();
      for (const slot of a.board.harbors) {
        expect(harborCornerSet.has(slot.corners[0])).toBe(false);
        expect(harborCornerSet.has(slot.corners[1])).toBe(false);
        harborCornerSet.add(slot.corners[0]);
        harborCornerSet.add(slot.corners[1]);
      }
      expect(harborCornerSet.size).toBe(a.board.harbors.length * 2);

      // Terrain counts match spec
      const spec = BOARD_SPECS[layout];
      const terrainCounts: Record<Terrain, number> = {
        forest: 0,
        pasture: 0,
        fields: 0,
        hills: 0,
        mountains: 0,
        desert: 0,
      };
      const tokens: number[] = [];
      let firstDesertId: string | null = null;
      for (const hex of a.board.hexes) {
        terrainCounts[hex.terrain]++;
        if (hex.terrain === 'desert') {
          expect(hex.token).toBeNull();
          if (firstDesertId === null) firstDesertId = hex.id;
        } else {
          expect(hex.token).not.toBeNull();
          tokens.push(hex.token!);
        }
      }
      expect(terrainCounts).toEqual(spec.terrains);
      expect(tokens.sort((x, y) => x - y)).toEqual(
        [...spec.tokens].sort((x, y) => x - y),
      );
      expect(a.robberHexId).toBe(firstDesertId);

      // Harbor counts match spec
      const harborCounts: Record<HarborType, number> = {
        generic: 0,
        lumber: 0,
        brick: 0,
        wool: 0,
        grain: 0,
        ore: 0,
      };
      for (const slot of a.board.harbors) {
        harborCounts[slot.type]++;
      }
      const expectedHarbors: Record<HarborType, number> = {
        generic: 0,
        lumber: 0,
        brick: 0,
        wool: 0,
        grain: 0,
        ore: 0,
      };
      for (const h of spec.harbors) expectedHarbors[h]++;
      expect(harborCounts).toEqual(expectedHarbors);

      // Bank and dev deck counts in createLobbyState match spec
      const seats = layout === 'base' ? 4 : 6;
      const lobby = createLobbyState({ seats, seed: 123456 });
      expect(lobby.bank).toEqual({
        lumber: spec.bankPerResource,
        brick: spec.bankPerResource,
        wool: spec.bankPerResource,
        grain: spec.bankPerResource,
        ore: spec.bankPerResource,
      });
      const devCounts: Record<DevCardType, number> = {
        knight: 0,
        victoryPoint: 0,
        roadBuilding: 0,
        yearOfPlenty: 0,
        monopoly: 0,
      };
      for (const c of lobby.devDeck) devCounts[c]++;
      expect(devCounts).toEqual(spec.devDeckCounts);
    },
  );

  it.each<BoardLayout>(['base', 'ext56'])(
    'never places adjacent 6 or 8 tokens across 1,000 seeds (%s)',
    (layout) => {
      const topo = buildTopology(layout);
      for (let seed = 1; seed <= 1000; seed++) {
        const { board } = generateBoard(layout, seed * 7919);
        const tokenByHex = new Map(board.hexes.map((h) => [h.id, h.token]));
        for (const hex of board.hexes) {
          if (hex.token === 6 || hex.token === 8) {
            for (const neighbor of topo.hexNeighbors[hex.id]!) {
              const nt = tokenByHex.get(neighbor);
              expect(nt === 6 || nt === 8).toBe(false);
            }
          }
        }
      }
    },
  );
});
