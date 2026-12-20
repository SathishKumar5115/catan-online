import { describe, expect, it } from 'vitest';
import type { FiveSixRule, GameState } from '@catan/shared';
import { simulateGame } from '../bots/random.js';
import { assertGameInvariants, assertViewZeroLeak } from '../invariants.js';
import { createGame } from '../setup.js';
import { projectStateForPlayer } from '../view.js';

interface SimConfig {
  readonly label: string;
  readonly seats: number;
  readonly fiveSixRule: FiveSixRule;
}

const SIM_CONFIGS: readonly SimConfig[] = [
  { label: '3p base', seats: 3, fiveSixRule: 'paired' },
  { label: '4p base', seats: 4, fiveSixRule: 'paired' },
  { label: '5p paired', seats: 5, fiveSixRule: 'paired' },
  { label: '6p paired', seats: 6, fiveSixRule: 'paired' },
  { label: '6p specialBuild', seats: 6, fiveSixRule: 'specialBuild' },
];

describe('quick random-bot simulator, invariants, and leak checks (20 games per config = 100 total)', () => {
  it.each(SIM_CONFIGS)(
    'runs 20 seeded games checking invariants every action and zero-leak every 10th action ($label)',
    ({ seats, fiveSixRule }) => {
      const numGames = 20;
      let wins = 0;
      let capped = 0;
      let maxTurns = 0;

      for (let i = 0; i < numGames; i++) {
        const seed =
          (i + 1) * 10007 +
          seats * 97 +
          (fiveSixRule === 'specialBuild' ? 500 : 0);

        const result = simulateGame({
          seats,
          fiveSixRule,
          seed,
          maxTurns: 2000,
          onStep: (state, _action, stepIndex) => {
            assertGameInvariants(state);
            if (stepIndex % 10 === 0) {
              for (let seat = 0; seat < seats; seat++) {
                assertViewZeroLeak(state, seat);
              }
              assertViewZeroLeak(state, 'spectator');
            }
          },
        });

        assertGameInvariants(result.state);
        for (let seat = 0; seat < seats; seat++) {
          assertViewZeroLeak(result.state, seat);
        }
        assertViewZeroLeak(result.state, 'spectator');

        if (result.hitTurnCap) {
          capped++;
        } else {
          wins++;
        }
        if (result.turns > maxTurns) maxTurns = result.turns;
      }

      expect(capped).toBe(0);
      expect(wins).toBe(numGames);
      expect(maxTurns).toBeLessThanOrEqual(2000);
    },
  );
});

describe('hidden-information differential zero-leak test', () => {
  it('passes differential zero-leak equivalence when hidden opponent data, deck order, steal resource, and seeds differ', () => {
    const base = createGame({ seats: 4, seed: 77777777 });

    const stateA: GameState = {
      ...base,
      config: { ...base.config, seed: 111111111 },
      rngSeed: 222222222,
      devDeck: ['knight', 'monopoly', 'victoryPoint', 'roadBuilding'],
      players: base.players.map((p) => {
        if (p.seat === 1) {
          return {
            ...p,
            resources: { lumber: 3, brick: 0, wool: 0, grain: 0, ore: 0 },
            devCards: [
              { id: 'x1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 1 },
              { id: 'x2', type: 'monopoly', boughtTurn: 2, boughtEpoch: 2 },
            ],
            totalPoints: p.publicPoints + 1,
          };
        }
        return p;
      }),
      log: [
        {
          id: 0,
          turn: 3,
          audience: 'all',
          payload: { type: 'steal', thief: 1, victim: 2, resource: 'ore' },
        },
      ],
    };

    const stateB: GameState = {
      ...base,
      config: { ...base.config, seed: 999999999 },
      rngSeed: 888888888,
      devDeck: ['yearOfPlenty', 'knight', 'knight', 'monopoly'],
      players: base.players.map((p) => {
        if (p.seat === 1) {
          return {
            ...p,
            resources: { lumber: 0, brick: 1, wool: 1, grain: 1, ore: 0 },
            devCards: [
              { id: 'y1', type: 'knight', boughtTurn: 1, boughtEpoch: 1 },
              { id: 'y2', type: 'yearOfPlenty', boughtTurn: 2, boughtEpoch: 2 },
            ],
            totalPoints: p.publicPoints,
          };
        }
        return p;
      }),
      log: [
        {
          id: 0,
          turn: 3,
          audience: 'all',
          payload: { type: 'steal', thief: 1, victim: 2, resource: 'lumber' },
        },
      ],
    };

    expect(projectStateForPlayer(stateA, 0)).toEqual(
      projectStateForPlayer(stateB, 0),
    );
    expect(projectStateForPlayer(stateA, 3)).toEqual(
      projectStateForPlayer(stateB, 3),
    );
    expect(projectStateForPlayer(stateA, 'spectator')).toEqual(
      projectStateForPlayer(stateB, 'spectator'),
    );

    const thiefViewA = projectStateForPlayer(stateA, 1);
    const victimViewA = projectStateForPlayer(stateA, 2);
    const otherViewA = projectStateForPlayer(stateA, 0);
    expect(thiefViewA.log[0]!.payload).toEqual({
      type: 'steal',
      thief: 1,
      victim: 2,
      resource: 'ore',
    });
    expect(victimViewA.log[0]!.payload).toEqual({
      type: 'steal',
      thief: 1,
      victim: 2,
      resource: 'ore',
    });
    expect(otherViewA.log[0]!.payload).toEqual({
      type: 'steal',
      thief: 1,
      victim: 2,
      resource: null,
    });
  });
});
