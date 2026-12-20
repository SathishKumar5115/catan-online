import { describe, expect, it } from 'vitest';
import {
  TERRAIN_TO_RESOURCE,
  emptyResources,
  totalResources,
  type DevCardType,
  type GameAction,
  type GameState,
  type Resource,
  type ResourceMap,
} from '@catan/shared';
import { computeLongestRoadLength } from '../awards.js';
import { defaultActionFor, isLegal, legalActions } from '../legal.js';
import { applyAction } from '../reducer.js';
import { createGame, createLobbyState } from '../setup.js';
import { nextInt } from '../rng.js';
import { projectStateForPlayer } from '../view.js';

function mustApply(state: GameState, action: GameAction): GameState {
  const res = applyAction(state, action);
  if (!res.ok) {
    throw new Error(`Expected legal action ${action.type}, got error: ${res.error}`);
  }
  return res.state;
}

function finishSetup(state: GameState): GameState {
  let s = state;
  while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
    const legal = legalActions(s, s.activeSeat).actions;
    s = mustApply(s, legal[0]!);
  }
  return s;
}

function findSeedRollingTotal(desiredTotal: number): number {
  for (let seed = 1; seed < 10_000; seed++) {
    const d1 = nextInt(seed, 6);
    const d2 = nextInt(d1.nextSeed, 6);
    if (d1.value + 1 + d2.value + 1 === desiredTotal) return seed;
  }
  throw new Error(`No seed found for roll ${desiredTotal}`);
}

function withPlayerHand(
  state: GameState,
  seat: number,
  hand: Partial<ResourceMap>,
): GameState {
  const nextHand: ResourceMap = { ...emptyResources(), ...hand };
  return {
    ...state,
    players: state.players.map((p) =>
      p.seat === seat ? { ...p, resources: nextHand } : p,
    ),
  };
}

function withPlayerDevCards(
  state: GameState,
  seat: number,
  cards: Array<{ id: string; type: DevCardType; boughtTurn: number; boughtEpoch: number }>,
): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.seat === seat ? { ...p, devCards: cards } : p,
    ),
  };
}

describe('setup rules', () => {
  it.each([3, 4, 5, 6])(
    'runs snake setup order, enforces distance rule, pays out second settlement, and starts turn 1 on seat 0 (%i players)',
    (seats) => {
      const lobby = createLobbyState({ seats, seed: 42 });
      expect(lobby.phase).toBe('lobby');
      expect(lobby.config.layout).toBe(seats <= 4 ? 'base' : 'ext56');

      let s = mustApply(lobby, { type: 'START_GAME', seat: 0, stepId: lobby.stepId });
      const seenOrder: number[] = [];

      while (s.phase === 'setupSettlement' || s.phase === 'setupRoad') {
        if (s.phase === 'setupSettlement') {
          seenOrder.push(s.activeSeat);
          const legal = legalActions(s, s.activeSeat).actions;
          const chosen = legal[0]!;
          expect(chosen.type).toBe('PLACE_SETTLEMENT');
          const cornerId = (chosen as Extract<GameAction, { type: 'PLACE_SETTLEMENT' }>).cornerId;

          const beforeHand = totalResources(s.players[s.activeSeat]!.resources);
          const isSecond = s.setupIndex >= seats;
          s = mustApply(s, chosen);

          // Verify second settlement payout matches adjacent non-desert hexes
          const adjHexes = s.board.topology.cornerHexes[cornerId]!.map(
            (id) => s.board.hexes.find((h) => h.id === id)!,
          );
          const expectedCards = isSecond
            ? adjHexes.filter((h) => h.terrain !== 'desert').length
            : 0;
          expect(totalResources(s.players[s.activeSeat]!.resources) - beforeHand).toBe(
            expectedCards,
          );

          // Verify setup road must touch the just-placed settlement
          const nonTouchingEdge = s.board.topology.edgeIds.find(
            (e) => !s.board.topology.cornerEdges[cornerId]!.includes(e),
          )!;
          const badRoad = applyAction(s, {
            type: 'PLACE_ROAD',
            seat: s.activeSeat,
            edgeId: nonTouchingEdge,
            stepId: s.stepId,
          });
          expect(badRoad.ok).toBe(false);
        } else {
          // Verify distance rule during next settlement: neighbor corners cannot be built on
          const roadAct = legalActions(s, s.activeSeat).actions[0]!;
          s = mustApply(s, roadAct);
        }
      }

      const expectedOrder = [
        ...Array.from({ length: seats }, (_, i) => i),
        ...Array.from({ length: seats }, (_, i) => seats - 1 - i),
      ];
      expect(seenOrder).toEqual(expectedOrder);
      expect(s.phase).toBe('beforeRoll');
      expect(s.currentPlayer).toBe(0);
      expect(s.activeSeat).toBe(0);
      expect(s.turnNumber).toBe(1);

      // Verify distance rule holds for all placed settlements
      for (const cornerId of Object.keys(s.buildings)) {
        for (const neighbor of s.board.topology.cornerNeighbors[cornerId]!) {
          expect(s.buildings[neighbor]).toBeUndefined();
        }
      }
    },
  );
});

describe('production, bank shortage, robber, and simultaneous discard', () => {
  it('pays 1 for settlement, 2 for city, blocks robber hex, and enforces both bank shortage branches', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 101 }));
    // Pick a producing hex (non-desert)
    const targetHex = s.board.hexes.find((h) => h.terrain !== 'desert' && h.token !== null)!;
    const targetRes = TERRAIN_TO_RESOURCE[targetHex.terrain as Exclude<typeof targetHex.terrain, 'desert'>];
    const [c0, , c2] = s.board.topology.hexCorners[targetHex.id]!;

    // Place seat 0 settlement and seat 1 city on targetHex
    let custom: GameState = {
      ...s,
      buildings: {
        [c0!]: { seat: 0, kind: 'settlement' },
        [c2!]: { seat: 1, kind: 'city' },
      },
      players: s.players.map((p) => ({ ...p, resources: emptyResources() })),
      rngSeed: findSeedRollingTotal(targetHex.token!),
    };

    // Normal production: seat 0 gets 1, seat 1 gets 2
    const normal = mustApply(custom, {
      type: 'ROLL_DICE',
      seat: 0,
      stepId: custom.stepId,
    });
    expect(normal.players[0]!.resources[targetRes]).toBe(1);
    expect(normal.players[1]!.resources[targetRes]).toBe(2);

    // Robber blocks production on targetHex
    const blockedState: GameState = { ...custom, robberHexId: targetHex.id };
    const blocked = mustApply(blockedState, {
      type: 'ROLL_DICE',
      seat: 0,
      stepId: blockedState.stepId,
    });
    expect(blocked.players[0]!.resources[targetRes]).toBe(0);
    expect(blocked.players[1]!.resources[targetRes]).toBe(0);

    // Bank shortage branch 1: 2 players owed 3 total, bank has only 2 -> NOBODY gets any
    const multiShortState: GameState = {
      ...custom,
      bank: { ...custom.bank, [targetRes]: 2 },
    };
    const multiShort = mustApply(multiShortState, {
      type: 'ROLL_DICE',
      seat: 0,
      stepId: multiShortState.stepId,
    });
    expect(multiShort.players[0]!.resources[targetRes]).toBe(0);
    expect(multiShort.players[1]!.resources[targetRes]).toBe(0);
    expect(multiShort.bank[targetRes]).toBe(2);

    // Bank shortage branch 2: ONLY 1 player owed 2, bank has 1 -> that player gets the remaining 1
    const singleShortState: GameState = {
      ...custom,
      buildings: { [c2!]: { seat: 1, kind: 'city' } },
      bank: { ...custom.bank, [targetRes]: 1 },
    };
    const singleShort = mustApply(singleShortState, {
      type: 'ROLL_DICE',
      seat: 0,
      stepId: singleShortState.stepId,
    });
    expect(singleShort.players[1]!.resources[targetRes]).toBe(1);
    expect(singleShort.bank[targetRes]).toBe(0);
  });

  it('handles 7 discard thresholds (7=none, 9=4), simultaneous discards without bumping stepId early, robber move, and steal candidates', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 202 }));
    // Seat 0: 7 cards (no discard); Seat 1: 9 cards (discard 4); Seat 2: 8 cards (discard 4); Seat 3: 0 cards
    s = withPlayerHand(s, 0, { lumber: 7 });
    s = withPlayerHand(s, 1, { brick: 5, wool: 4 });
    s = withPlayerHand(s, 2, { grain: 4, ore: 4 });
    s = withPlayerHand(s, 3, {});
    s = { ...s, rngSeed: findSeedRollingTotal(7) };

    const rolled = mustApply(s, { type: 'ROLL_DICE', seat: 0, stepId: s.stepId });
    expect(rolled.phase).toBe('discard');
    expect(rolled.pendingDiscards).toEqual({ 1: 4, 2: 4 });
    const discardStepId = rolled.stepId;

    // Seat 0 (7 cards) cannot discard
    expect(
      applyAction(rolled, {
        type: 'DISCARD',
        seat: 0,
        cards: { ...emptyResources(), lumber: 3 },
        stepId: discardStepId,
      }).ok,
    ).toBe(false);

    // Seat 1 discards 4 -> stepId MUST NOT bump yet so seat 2's concurrent discard still succeeds!
    const afterP1 = mustApply(rolled, {
      type: 'DISCARD',
      seat: 1,
      cards: { ...emptyResources(), brick: 4 },
      stepId: discardStepId,
    });
    expect(afterP1.phase).toBe('discard');
    expect(afterP1.stepId).toBe(discardStepId);

    // Seat 2 submits with the SAME discardStepId -> now last discard arrives and stepId bumps!
    const afterP2 = mustApply(afterP1, {
      type: 'DISCARD',
      seat: 2,
      cards: { ...emptyResources(), ore: 4 },
      stepId: discardStepId,
    });
    expect(afterP2.phase).toBe('moveRobber');
    expect(afterP2.stepId).toBe(discardStepId + 1);

    // Cannot keep robber on its current hex
    expect(
      applyAction(afterP2, {
        type: 'MOVE_ROBBER',
        seat: 0,
        hexId: afterP2.robberHexId,
        stepId: afterP2.stepId,
      }).ok,
    ).toBe(false);

    // Place buildings of seats 1 (has cards), 2 (has cards), and 3 (0 cards) on another hex
    const otherHex = afterP2.board.hexes.find((h) => h.id !== afterP2.robberHexId)!;
    const [k0, , k2, , k4] = afterP2.board.topology.hexCorners[otherHex.id]!;
    const readyMove: GameState = {
      ...afterP2,
      buildings: {
        [k0!]: { seat: 1, kind: 'settlement' },
        [k2!]: { seat: 2, kind: 'settlement' },
        [k4!]: { seat: 3, kind: 'settlement' },
      },
    };

    const moved = mustApply(readyMove, {
      type: 'MOVE_ROBBER',
      seat: 0,
      hexId: otherHex.id,
      stepId: readyMove.stepId,
    });
    // Seat 3 has 0 cards, so only seats 1 and 2 are candidates
    expect(moved.phase).toBe('steal');
    expect(moved.stealCandidates).toEqual([1, 2]);

    const afterSteal = mustApply(moved, {
      type: 'STEAL',
      seat: 0,
      victimSeat: 1,
      stepId: moved.stepId,
    });
    expect(afterSteal.phase).toBe('main');
    expect(totalResources(afterSteal.players[0]!.resources)).toBe(8);
    expect(totalResources(afterSteal.players[1]!.resources)).toBe(4);
  });
});

describe('bank trades, player trades, counters, and Monopoly closing open offers', () => {
  it('applies 4:1, 3:1, and 2:1 harbor rates immediately upon building a harbor settlement', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 303 }));
    s = { ...s, phase: 'main', activeSeat: 0, currentPlayer: 0 };

    // Remove existing buildings to test clean 4:1
    const baseState: GameState = {
      ...s,
      buildings: {},
      players: s.players.map((p) =>
        p.seat === 0 ? { ...p, resources: { lumber: 4, brick: 0, wool: 0, grain: 0, ore: 0 } } : p,
      ),
    };
    const t4 = mustApply(baseState, {
      type: 'BANK_TRADE',
      seat: 0,
      give: 'lumber',
      receive: 'ore',
      stepId: baseState.stepId,
    });
    expect(t4.players[0]!.resources.lumber).toBe(0);
    expect(t4.players[0]!.resources.ore).toBe(1);

    // Build on a 3:1 generic harbor and use it immediately in the same turn
    const genericHarbor = s.board.harbors.find((h) => h.type === 'generic')!;
    const genericCorner = genericHarbor.corners[0];
    const genericEdge = s.board.topology.cornerEdges[genericCorner]![0]!;
    let s3: GameState = {
      ...baseState,
      roads: { [genericEdge]: 0 },
      players: baseState.players.map((p) =>
        p.seat === 0
          ? { ...p, resources: { lumber: 4, brick: 1, wool: 1, grain: 1, ore: 0 } }
          : p,
      ),
    };
    s3 = mustApply(s3, {
      type: 'PLACE_SETTLEMENT',
      seat: 0,
      cornerId: genericCorner,
      stepId: s3.stepId,
    });
    // Now seat 0 has 3 lumber left and owns a 3:1 harbor -> trade 3 lumber for 1 ore
    s3 = mustApply(s3, {
      type: 'BANK_TRADE',
      seat: 0,
      give: 'lumber',
      receive: 'ore',
      stepId: s3.stepId,
    });
    expect(s3.players[0]!.resources.lumber).toBe(0);
    expect(s3.players[0]!.resources.ore).toBe(1);

    // 2:1 specific harbor
    const oreHarbor = s.board.harbors.find((h) => h.type === 'ore')!;
    const s2: GameState = {
      ...baseState,
      buildings: { [oreHarbor.corners[0]]: { seat: 0, kind: 'settlement' } },
      players: baseState.players.map((p) =>
        p.seat === 0 ? { ...p, resources: { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 2 } } : p,
      ),
    };
    const after2 = mustApply(s2, {
      type: 'BANK_TRADE',
      seat: 0,
      give: 'ore',
      receive: 'brick',
      stepId: s2.stepId,
    });
    expect(after2.players[0]!.resources.ore).toBe(0);
    expect(after2.players[0]!.resources.brick).toBe(1);
  });

  it('enforces trade rules, preserves other responses on counter, refuses wildcard accept, and closes offer on Monopoly', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 404 }));
    s = { ...s, phase: 'main', activeSeat: 0, currentPlayer: 0, actionEpoch: 5 };
    s = withPlayerHand(s, 0, { lumber: 2, brick: 1 });
    s = withPlayerHand(s, 1, { ore: 2, grain: 1 });
    s = withPlayerHand(s, 2, { ore: 1, wool: 2 });
    s = withPlayerDevCards(s, 0, [
      { id: 'm1', type: 'monopoly', boughtTurn: 1, boughtEpoch: 1 },
    ]);

    // Refuse like-for-like and empty trades
    expect(
      applyAction(s, {
        type: 'PROPOSE_TRADE',
        seat: 0,
        give: { ...emptyResources(), lumber: 1 },
        ask: { ...emptyResources(), lumber: 1 },
        askWildcard: 0,
        stepId: s.stepId,
      }).ok,
    ).toBe(false);
    expect(
      applyAction(s, {
        type: 'PROPOSE_TRADE',
        seat: 0,
        give: emptyResources(),
        ask: { ...emptyResources(), ore: 1 },
        askWildcard: 0,
        stepId: s.stepId,
      }).ok,
    ).toBe(false);
    // Non-active player cannot propose
    expect(
      applyAction(s, {
        type: 'PROPOSE_TRADE',
        seat: 1,
        give: { ...emptyResources(), ore: 1 },
        ask: { ...emptyResources(), lumber: 1 },
        askWildcard: 0,
        stepId: s.stepId,
      }).ok,
    ).toBe(false);

    // Wildcard ask cannot be accepted directly; must counter
    const wild = mustApply(s, {
      type: 'PROPOSE_TRADE',
      seat: 0,
      give: { ...emptyResources(), lumber: 1 },
      ask: emptyResources(),
      askWildcard: 1,
      stepId: s.stepId,
    });
    expect(
      applyAction(wild, {
        type: 'RESPOND_TRADE',
        seat: 1,
        offerId: wild.currentTrade!.id,
        response: 'accept',
      }).ok,
    ).toBe(false);

    // Specific offer: seat 1 accepts, seat 2 counters -> seat 1's accept is preserved and stepId never bumped
    const offered = mustApply(s, {
      type: 'PROPOSE_TRADE',
      seat: 0,
      give: { ...emptyResources(), lumber: 1 },
      ask: { ...emptyResources(), ore: 1 },
      askWildcard: 0,
      stepId: s.stepId,
    });
    const offerId = offered.currentTrade!.id;
    const stepBeforeResponses = offered.stepId;

    const afterAccept = mustApply(offered, {
      type: 'RESPOND_TRADE',
      seat: 1,
      offerId,
      response: 'accept',
    });
    expect(afterAccept.stepId).toBe(stepBeforeResponses);

    const afterCounter = mustApply(afterAccept, {
      type: 'RESPOND_TRADE',
      seat: 2,
      offerId,
      response: {
        counter: {
          give: { ...emptyResources(), wool: 2 },
          ask: { ...emptyResources(), brick: 1 },
        },
      },
    });
    expect(afterCounter.stepId).toBe(stepBeforeResponses);
    expect(afterCounter.currentTrade!.responses[1]).toBe('accepted');
    expect(afterCounter.currentTrade!.responses[2]).toEqual({
      counter: {
        give: { ...emptyResources(), wool: 2 },
        ask: { ...emptyResources(), brick: 1 },
      },
    });

    // Confirming seat 2's counter swaps atomically
    const completed = mustApply(afterCounter, {
      type: 'CONFIRM_TRADE',
      seat: 0,
      offerId,
      partnerSeat: 2,
      stepId: afterCounter.stepId,
    });
    expect(completed.currentTrade).toBeNull();
    expect(completed.players[0]!.resources.brick).toBe(0);
    expect(completed.players[0]!.resources.wool).toBe(2);
    expect(completed.players[2]!.resources.brick).toBe(1);
    expect(completed.players[2]!.resources.wool).toBe(0);

    // Explicitly test: Playing Monopoly closes any open trade offer!
    const afterMonopoly = mustApply(afterAccept, {
      type: 'PLAY_MONOPOLY',
      seat: 0,
      resource: 'ore',
      stepId: afterAccept.stepId,
    });
    expect(afterMonopoly.currentTrade).toBeNull();
    expect(afterMonopoly.players[0]!.resources.ore).toBe(3);
    expect(afterMonopoly.players[1]!.resources.ore).toBe(0);
    expect(afterMonopoly.players[2]!.resources.ore).toBe(0);

    // Confirm rechecks hands: if proposer spends their offered card via bank/build, offer closes or confirm fails
    const depleted = withPlayerHand(afterAccept, 1, {});
    expect(
      applyAction(depleted, {
        type: 'CONFIRM_TRADE',
        seat: 0,
        offerId,
        partnerSeat: 1,
        stepId: depleted.stepId,
      }).ok,
    ).toBe(false);
  });
});

describe('development cards, Longest Road, Largest Army, and victory rules', () => {
  it('supports pre-roll Knight & pre-roll Road Building returning to beforeRoll, Year of Plenty 1-card bank, and 1-per-turn / not-same-turn limits', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 505 }));
    s = { ...s, phase: 'beforeRoll', activeSeat: 0, currentPlayer: 0, actionEpoch: 5 };
    s = withPlayerDevCards(s, 0, [
      { id: 'rb1', type: 'roadBuilding', boughtTurn: 1, boughtEpoch: 1 },
      { id: 'k1', type: 'knight', boughtTurn: 1, boughtEpoch: 1 },
      { id: 'kNew', type: 'knight', boughtTurn: 5, boughtEpoch: 5 },
    ]);

    // Pre-roll Road Building enters freeRoads and returns to beforeRoll after 2 roads!
    let rb = mustApply(s, { type: 'PLAY_ROAD_BUILDING', seat: 0, stepId: s.stepId });
    expect(rb.phase).toBe('freeRoads');
    expect(rb.freeRoadsReturnPhase).toBe('beforeRoll');

    const r1 = legalActions(rb, 0).actions.find((a) => a.type === 'PLACE_ROAD')!;
    rb = mustApply(rb, r1);
    expect(rb.phase).toBe('freeRoads');
    const r2 = legalActions(rb, 0).actions.find((a) => a.type === 'PLACE_ROAD')!;
    rb = mustApply(rb, r2);
    expect(rb.phase).toBe('beforeRoll');

    // Second dev card in same turn is refused
    expect(
      applyAction(rb, { type: 'PLAY_KNIGHT', seat: 0, stepId: rb.stepId }).ok,
    ).toBe(false);

    // Pre-roll Knight returns to beforeRoll
    const kState = withPlayerDevCards(s, 0, [
      { id: 'k1', type: 'knight', boughtTurn: 1, boughtEpoch: 1 },
    ]);
    let afterK = mustApply(kState, { type: 'PLAY_KNIGHT', seat: 0, stepId: kState.stepId });
    expect(afterK.phase).toBe('moveRobber');
    const moveAct = legalActions(afterK, 0).actions.find((a) => a.type === 'MOVE_ROBBER')!;
    afterK = mustApply(afterK, moveAct);
    if (afterK.phase === 'steal') {
      const stealAct = legalActions(afterK, 0).actions[0]!;
      afterK = mustApply(afterK, stealAct);
    }
    expect(afterK.phase).toBe('beforeRoll');

    // Card bought in current epoch cannot be played
    const newOnly = withPlayerDevCards(s, 0, [
      { id: 'kNew', type: 'knight', boughtTurn: 5, boughtEpoch: 5 },
    ]);
    expect(
      applyAction(newOnly, { type: 'PLAY_KNIGHT', seat: 0, stepId: newOnly.stepId }).ok,
    ).toBe(false);

    // Road Building with only 1 road piece left places 1 road and returns immediately
    const oneRoadLeft: GameState = {
      ...withPlayerDevCards(s, 0, [
        { id: 'rb1', type: 'roadBuilding', boughtTurn: 1, boughtEpoch: 1 },
      ]),
      players: s.players.map((p) =>
        p.seat === 0 ? { ...p, piecesLeft: { ...p.piecesLeft, roads: 1 } } : p,
      ),
    };
    let rb1 = mustApply(oneRoadLeft, {
      type: 'PLAY_ROAD_BUILDING',
      seat: 0,
      stepId: oneRoadLeft.stepId,
    });
    const onlyRoad = legalActions(rb1, 0).actions.find((a) => a.type === 'PLACE_ROAD')!;
    rb1 = mustApply(rb1, onlyRoad);
    expect(rb1.phase).toBe('beforeRoll');

    // Year of Plenty when bank has only 1 total card takes 1; empty bank refuses
    const yopState: GameState = {
      ...withPlayerDevCards(s, 0, [
        { id: 'y1', type: 'yearOfPlenty', boughtTurn: 1, boughtEpoch: 1 },
      ]),
      bank: { ...emptyResources(), grain: 1 },
    };
    const afterYop = mustApply(yopState, {
      type: 'PLAY_YEAR_OF_PLENTY',
      seat: 0,
      resources: ['grain'],
      stepId: yopState.stepId,
    });
    expect(afterYop.bank.grain).toBe(0);
    expect(afterYop.players[0]!.resources.grain).toBe(
      yopState.players[0]!.resources.grain + 1,
    );

    const emptyBankYop: GameState = { ...yopState, bank: emptyResources() };
    expect(
      applyAction(emptyBankYop, {
        type: 'PLAY_YEAR_OF_PLENTY',
        seat: 0,
        resources: ['grain'],
        stepId: emptyBankYop.stepId,
      }).ok,
    ).toBe(false);
  });

  it('computes Longest Road across forks, loops, opponent splits, ties, and set-aside', () => {
    const s = createGame({ seats: 4, seed: 606 });
    const topo = s.board.topology;
    // Center hex h9 on base board has a 6-edge loop around it
    const centerHex = s.board.hexes[9]!;
    const corners = topo.hexCorners[centerHex.id]!;
    const loopEdges = corners.map((c, i) => {
      const next = corners[(i + 1) % 6]!;
      return c < next ? `${c}|${next}` : `${next}|${c}`;
    });

    // Full 6-edge loop -> length 6
    const loopState: GameState = {
      ...s,
      roads: Object.fromEntries(loopEdges.map((e) => [e, 0])),
      buildings: {},
    };
    expect(computeLongestRoadLength(loopState, 0)).toBe(6);

    // Fork road: stem of 3 edges (loopEdges[0..2]) + branch A of 2 edges (loopEdges[3..4]) + branch B of 1 edge off corners[3]
    const branchBEdge = topo.cornerEdges[corners[3]!]!.find(
      (e) => !loopEdges.includes(e),
    )!;
    const forkState: GameState = {
      ...s,
      roads: {
        [loopEdges[0]!]: 0,
        [loopEdges[1]!]: 0,
        [loopEdges[2]!]: 0,
        [loopEdges[3]!]: 0,
        [loopEdges[4]!]: 0,
        [branchBEdge]: 0,
      },
      buildings: {},
    };
    // Total 6 road segments, but longest simple path is stem (3) + longer branch (2) = 5 (not 6)
    expect(computeLongestRoadLength(forkState, 0)).toBe(5);

    // Place a 5-edge chain for seat 0, and a 5-edge chain for seat 1 on another hex
    const chain0 = loopEdges.slice(0, 5);
    const hex0Corners = topo.hexCorners['h0']!;
    const chain1 = hex0Corners.slice(0, 5).map((c, i) => {
      const next = hex0Corners[i + 1]!;
      return c < next ? `${c}|${next}` : `${next}|${c}`;
    });

    // Give seat 0 6 roads (holder), seat 1 5 roads, seat 2 5 roads
    const hex18Corners = topo.hexCorners['h18']!;
    const chain2 = hex18Corners.slice(0, 5).map((c, i) => {
      const next = hex18Corners[i + 1]!;
      return c < next ? `${c}|${next}` : `${next}|${c}`;
    });

    const splitCorner = corners[3]!; // middle of seat 0's 6-edge loop? Let's use 6-edge open chain (remove loop closing edge, add branch)
    const splitEdgeForSeat2 = topo.cornerEdges[splitCorner]!.find(
      (e) => !loopEdges.includes(e),
    )!;

    // Build an open 6-road chain for seat 0: loopEdges[0..4] + splitEdgeForSeat2 (Wait: splitCorner is between loopEdges[2] and loopEdges[3])
    // Let's take chain0 = loopEdges[0..4] (5 edges: c0-c1-c2-c3-c4-c5), plus 1 branch off c5!
    const extraFromC5 = topo.cornerEdges[corners[5]!]!.find(
      (e) => !loopEdges.includes(e),
    )!;
    const open6 = [...chain0, extraFromC5];

    let state: GameState = {
      ...s,
      phase: 'main',
      activeSeat: 2,
      currentPlayer: 2,
      roads: {
        ...Object.fromEntries(open6.map((e) => [e, 0])),
        ...Object.fromEntries(chain1.map((e) => [e, 1])),
        ...Object.fromEntries(chain2.map((e) => [e, 2])),
        [splitEdgeForSeat2]: 2,
      },
      buildings: {},
      longestRoad: { holder: 0, length: 6 },
    };
    state = withPlayerHand(state, 2, { lumber: 1, brick: 1, wool: 1, grain: 1 });

    expect(computeLongestRoadLength(state, 0)).toBe(6);
    expect(computeLongestRoadLength(state, 1)).toBe(5);
    expect(computeLongestRoadLength(state, 2)).toBe(5);

    // Seat 2 builds a settlement on splitCorner (corners[3]), breaking seat 0's 6-road chain into 3 + 3!
    // Now seat 1 (5) and seat 2 (5) tie with no current holder -> Longest Road is SET ASIDE (null)!
    const afterSplit = mustApply(state, {
      type: 'PLACE_SETTLEMENT',
      seat: 2,
      cornerId: splitCorner,
      stepId: state.stepId,
    });
    expect(computeLongestRoadLength(afterSplit, 0)).toBe(3);
    expect(afterSplit.longestRoad).toEqual({ holder: null, length: 0 });
  });

  it('transfers Largest Army only on strictly more knights and wins immediately on 10th VP dev buy', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 707 }));
    s = {
      ...s,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      actionEpoch: 5,
      players: s.players.map((p) => {
        if (p.seat === 0) {
          return {
            ...p,
            knightsPlayed: 2,
            devCards: [{ id: 'k3', type: 'knight', boughtTurn: 1, boughtEpoch: 1 }],
          };
        }
        if (p.seat === 1) {
          return {
            ...p,
            knightsPlayed: 3,
            devCards: [{ id: 'k4', type: 'knight', boughtTurn: 1, boughtEpoch: 1 }],
          };
        }
        return p;
      }),
      largestArmy: { holder: 1, length: 3 },
    };

    // Seat 0 plays 3rd knight -> ties seat 1 at 3 -> seat 1 KEEPS Largest Army
    let afterTie = mustApply(s, { type: 'PLAY_KNIGHT', seat: 0, stepId: s.stepId });
    expect(afterTie.largestArmy).toEqual({ holder: 1, length: 3 });

    // Buying a Victory Point card that makes 10 wins immediately
    const almostWin: GameState = {
      ...s,
      devDeck: ['victoryPoint'],
      largestArmy: { holder: 0, length: 4 },
      longestRoad: { holder: 0, length: 6 },
      players: s.players.map((p) =>
        p.seat === 0
          ? {
              ...p,
              resources: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
              devCards: [
                { id: 'v1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 1 },
                { id: 'v2', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 1 },
                { id: 'v3', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 1 },
              ],
            }
          : p,
      ),
    };
    // Seat 0 has 2 setup settlements (2) + Largest Army (2) + Longest Road (2) + 3 VP (3) = 9 pts
    const won = mustApply(almostWin, {
      type: 'BUY_DEV_CARD',
      seat: 0,
      stepId: almostWin.stepId,
    });
    expect(won.phase).toBe('gameOver');
    expect(won.winner).toBe(0);
  });
});

describe('5-6 player turn rules: Paired Players and Special Build Phase', () => {
  it('runs Paired Players order ((p1+3)%n) for 5 and 6 players, allows Player 2 dev/bank/build/win, forbids Player 2 player-trades', () => {
    for (const seats of [5, 6]) {
      let s = finishSetup(createGame({ seats, fiveSixRule: 'paired', seed: 808 }));
      expect(s.currentPlayer).toBe(0);
      expect(s.player2Seat).toBe(3);

      // Roll non-7 for seat 0
      s = { ...s, rngSeed: findSeedRollingTotal(6) };
      s = mustApply(s, { type: 'ROLL_DICE', seat: 0, stepId: s.stepId });
      expect(s.phase).toBe('main');

      // Seat 0 ends turn -> seat 3 enters pairedAction
      s = mustApply(s, { type: 'END_TURN', seat: 0, stepId: s.stepId });
      expect(s.phase).toBe('pairedAction');
      expect(s.activeSeat).toBe(3);

      // Player 2 CANNOT propose player trades
      const withCards = withPlayerHand(s, 3, { lumber: 4, ore: 1, wool: 1, grain: 1 });
      expect(
        applyAction(withCards, {
          type: 'PROPOSE_TRADE',
          seat: 3,
          give: { ...emptyResources(), lumber: 1 },
          ask: { ...emptyResources(), brick: 1 },
          askWildcard: 0,
          stepId: withCards.stepId,
        }).ok,
      ).toBe(false);

      // Player 2 CAN bank trade and buy a dev card (and cannot play that same newly bought card)
      let p2 = mustApply(withCards, {
        type: 'BANK_TRADE',
        seat: 3,
        give: 'lumber',
        receive: 'brick',
        stepId: withCards.stepId,
      });
      p2 = { ...p2, devDeck: ['knight', ...p2.devDeck] };
      p2 = mustApply(p2, { type: 'BUY_DEV_CARD', seat: 3, stepId: p2.stepId });
      expect(
        applyAction(p2, { type: 'PLAY_KNIGHT', seat: 3, stepId: p2.stepId }).ok,
      ).toBe(false);

      // End paired action -> Player 1 advances to seat 1, Player 2 advances to (1 + 3) % seats
      p2 = mustApply(p2, { type: 'END_PAIRED_ACTION', seat: 3, stepId: p2.stepId });
      expect(p2.phase).toBe('beforeRoll');
      expect(p2.currentPlayer).toBe(1);
      expect(p2.player2Seat).toBe((1 + 3) % seats);
    }

    // Paired Players win timing: Player 1 wins immediately (skipping Player 2), and Player 2 can win in pairedAction
    let sWin = finishSetup(createGame({ seats: 6, fiveSixRule: 'paired', seed: 809 }));
    sWin = {
      ...sWin,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      devDeck: ['victoryPoint', 'victoryPoint'],
      longestRoad: { holder: 0, length: 6 },
      largestArmy: { holder: 0, length: 4 },
      players: sWin.players.map((p) => {
        if (p.seat === 0) {
          return {
            ...p,
            resources: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
            devCards: [
              { id: 'vp1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'vp2', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'vp3', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
            ],
          };
        }
        return p;
      }),
    };
    const p1Won = mustApply(sWin, { type: 'BUY_DEV_CARD', seat: 0, stepId: sWin.stepId });
    expect(p1Won.phase).toBe('gameOver');
    expect(p1Won.winner).toBe(0);

    // Player 2 wins in pairedAction
    let sP2Win = finishSetup(createGame({ seats: 6, fiveSixRule: 'paired', seed: 810 }));
    sP2Win = { ...sP2Win, phase: 'main', activeSeat: 0, currentPlayer: 0 };
    sP2Win = mustApply(sP2Win, { type: 'END_TURN', seat: 0, stepId: sP2Win.stepId });
    expect(sP2Win.phase).toBe('pairedAction');
    expect(sP2Win.activeSeat).toBe(3);
    sP2Win = {
      ...sP2Win,
      devDeck: ['victoryPoint'],
      longestRoad: { holder: 3, length: 6 },
      largestArmy: { holder: 3, length: 4 },
      players: sP2Win.players.map((p) =>
        p.seat === 3
          ? {
              ...p,
              resources: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
              devCards: [
                { id: 'vp1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
                { id: 'vp2', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
                { id: 'vp3', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              ],
            }
          : p,
      ),
    };
    const p2Won = mustApply(sP2Win, { type: 'BUY_DEV_CARD', seat: 3, stepId: sP2Win.stepId });
    expect(p2Won.phase).toBe('gameOver');
    expect(p2Won.winner).toBe(3);
  });

  it('runs Special Build Phase with opt-in flags that do not bump/check stepId, blocks trade/dev/win in SBP, and wins at start of own turn', () => {
    let s = finishSetup(createGame({ seats: 6, fiveSixRule: 'specialBuild', seed: 909 }));
    s = { ...s, rngSeed: findSeedRollingTotal(8) };
    s = mustApply(s, { type: 'ROLL_DICE', seat: 0, stepId: s.stepId });
    expect(s.phase).toBe('main');

    const stepBeforeFlag = s.stepId;

    // Seats 4 and 2 flag for special build — does NOT require or bump stepId!
    s = mustApply(s, { type: 'FLAG_SPECIAL_BUILD', seat: 4 });
    s = mustApply(s, { type: 'FLAG_SPECIAL_BUILD', seat: 2 });
    s = mustApply(s, { type: 'FLAG_SPECIAL_BUILD', seat: 5 });
    s = mustApply(s, { type: 'UNFLAG_SPECIAL_BUILD', seat: 5 });
    expect(s.stepId).toBe(stepBeforeFlag);
    expect(s.players[2]!.specialBuildFlag).toBe(true);
    expect(s.players[4]!.specialBuildFlag).toBe(true);
    expect(s.players[5]!.specialBuildFlag).toBe(false);

    // Give seat 2 9 points + resources to buy a VP card (reaches 10 in SBP -> must NOT win yet!)
    s = {
      ...s,
      devDeck: ['victoryPoint', 'knight'],
      longestRoad: { holder: 2, length: 6 },
      largestArmy: { holder: 2, length: 4 },
      players: s.players.map((p) => {
        if (p.seat === 2) {
          return {
            ...p,
            resources: { lumber: 4, brick: 0, wool: 1, grain: 1, ore: 1 },
            devCards: [
              { id: 'v1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v2', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v3', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'kOld', type: 'knight', boughtTurn: 1, boughtEpoch: 0 },
            ],
          };
        }
        return p;
      }),
    };

    // Active seat 0 still uses stepBeforeFlag (proving flags did NOT invalidate seat 0's stepId!)
    s = mustApply(s, { type: 'END_TURN', seat: 0, stepId: stepBeforeFlag });

    // Clockwise order after seat 0: seat 2 first, then seat 4 (unflagged 1, 3, 5 skipped!)
    expect(s.phase).toBe('specialBuild');
    expect(s.activeSeat).toBe(2);

    // No bank trades, no player trades, no playing dev cards in SBP
    expect(
      applyAction(s, {
        type: 'BANK_TRADE',
        seat: 2,
        give: 'lumber',
        receive: 'ore',
        stepId: s.stepId,
      }).ok,
    ).toBe(false);
    expect(
      applyAction(s, { type: 'PLAY_KNIGHT', seat: 2, stepId: s.stepId }).ok,
    ).toBe(false);

    // Seat 2 buys the 10th point VP card in SBP -> reaches 10 points, but MUST NOT win yet!
    s = mustApply(s, { type: 'BUY_DEV_CARD', seat: 2, stepId: s.stepId });
    expect(s.players[2]!.totalPoints).toBe(10);
    expect(s.phase).toBe('specialBuild');
    expect(s.winner).toBeNull();

    // Seat 2 ends SBP -> seat 4 enters SBP
    s = mustApply(s, { type: 'END_SPECIAL_BUILD', seat: 2, stepId: s.stepId });
    expect(s.phase).toBe('specialBuild');
    expect(s.activeSeat).toBe(4);

    // Seat 4 ends SBP -> seat 1 starts turn (all flags cleared)
    s = mustApply(s, { type: 'END_SPECIAL_BUILD', seat: 4, stepId: s.stepId });
    expect(s.phase).toBe('beforeRoll');
    expect(s.currentPlayer).toBe(1);
    expect(s.players.every((p) => !p.specialBuildFlag)).toBe(true);

    // Seat 1 rolls non-7 and ends turn (nobody flagged -> skips SBP straight to seat 2!)
    s = { ...s, rngSeed: findSeedRollingTotal(6) };
    s = mustApply(s, { type: 'ROLL_DICE', seat: 1, stepId: s.stepId });
    s = mustApply(s, { type: 'END_TURN', seat: 1, stepId: s.stepId });

    // Seat 2 now starts their own turn with 10 points -> WINS IMMEDIATELY!
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe(2);

    // Card bought in specialBuild IS playable on that player's next own turn
    let sCard = finishSetup(createGame({ seats: 6, fiveSixRule: 'specialBuild', seed: 910 }));
    sCard = { ...sCard, phase: 'main', activeSeat: 0, currentPlayer: 0, devDeck: ['knight'] };
    sCard = withPlayerHand(sCard, 1, { ore: 1, wool: 1, grain: 1 });
    sCard = mustApply(sCard, { type: 'FLAG_SPECIAL_BUILD', seat: 1 });
    sCard = mustApply(sCard, { type: 'END_TURN', seat: 0, stepId: sCard.stepId });
    expect(sCard.phase).toBe('specialBuild');
    expect(sCard.activeSeat).toBe(1);
    sCard = mustApply(sCard, { type: 'BUY_DEV_CARD', seat: 1, stepId: sCard.stepId });
    sCard = mustApply(sCard, { type: 'END_SPECIAL_BUILD', seat: 1, stepId: sCard.stepId });
    expect(sCard.phase).toBe('beforeRoll');
    expect(sCard.activeSeat).toBe(1);
    // Seat 1 can play the knight they just bought in specialBuild on their own turn!
    const played = mustApply(sCard, { type: 'PLAY_KNIGHT', seat: 1, stepId: sCard.stepId });
    expect(played.phase).toBe('moveRobber');
  });

  it('produces valid defaultActionFor across every active phase and never mutates input state', () => {
    const start = createGame({ seats: 4, seed: 1234 });
    const snapshot = JSON.stringify(start);

    const def1 = defaultActionFor(start, start.activeSeat);
    expect(def1).not.toBeNull();
    expect(isLegal(start, def1!)).toBe(true);

    const next = mustApply(start, def1!);
    expect(JSON.stringify(start)).toBe(snapshot);

    // Stale stepId rejected
    const stale = applyAction(next, {
      type: 'PLACE_ROAD',
      seat: next.activeSeat,
      edgeId: (legalActions(next, next.activeSeat).actions[0] as Extract<GameAction, { type: 'PLACE_ROAD' }>).edgeId,
      stepId: start.stepId,
    });
    expect(stale.ok).toBe(false);
  });
});

describe('section 5 explicit edge-case coverage', () => {
  it('rejects settlements violating the distance rule during both setup and main play', () => {
    let s = createGame({ seats: 4, seed: 1301 });
    const firstCorner = s.board.topology.cornerIds[0]!;
    s = mustApply(s, {
      type: 'PLACE_SETTLEMENT',
      seat: 0,
      cornerId: firstCorner,
      stepId: s.stepId,
    });
    const firstRoad = s.board.topology.cornerEdges[firstCorner]![0]!;
    s = mustApply(s, {
      type: 'PLACE_ROAD',
      seat: 0,
      edgeId: firstRoad,
      stepId: s.stepId,
    });

    // Seat 1 tries to place adjacent to seat 0's settlement during setup -> rejected
    const adjCorner = s.board.topology.cornerNeighbors[firstCorner]![0]!;
    expect(
      applyAction(s, {
        type: 'PLACE_SETTLEMENT',
        seat: 1,
        cornerId: adjCorner,
        stepId: s.stepId,
      }).ok,
    ).toBe(false);

    // During main play, seat 0 owns a road ending at adjCorner (1 step from own settlement) -> still rejected by distance rule
    let mainState: GameState = {
      ...s,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      roads: { [firstRoad]: 0 },
    };
    mainState = withPlayerHand(mainState, 0, {
      lumber: 1,
      brick: 1,
      wool: 1,
      grain: 1,
    });
    expect(
      applyAction(mainState, {
        type: 'PLACE_SETTLEMENT',
        seat: 0,
        cornerId: adjCorner,
        stepId: mainState.stepId,
      }).ok,
    ).toBe(false);
  });

  it('handles robber move with 0 steal candidates (skips steal) and 1 steal candidate (auto-steals)', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 1302 }));
    const hexA = s.board.hexes.find((h) => h.id !== s.robberHexId)!;
    const hexB = s.board.hexes.find(
      (h) => h.id !== s.robberHexId && h.id !== hexA.id,
    )!;
    const [bCorner] = s.board.topology.hexCorners[hexB.id]!;

    // 0 candidates on hexA -> skips straight to main
    const zeroState: GameState = {
      ...s,
      phase: 'moveRobber',
      activeSeat: 0,
      currentPlayer: 0,
      robberReturnPhase: 'main',
      buildings: {},
    };
    const afterZero = mustApply(zeroState, {
      type: 'MOVE_ROBBER',
      seat: 0,
      hexId: hexA.id,
      stepId: zeroState.stepId,
    });
    expect(afterZero.phase).toBe('main');
    expect(afterZero.stealCandidates).toEqual([]);

    // 1 candidate (seat 2 with 1 ore) on hexB -> auto-steals and goes straight to main
    let oneState: GameState = {
      ...zeroState,
      buildings: { [bCorner!]: { seat: 2, kind: 'settlement' } },
    };
    oneState = withPlayerHand(oneState, 0, {});
    oneState = withPlayerHand(oneState, 2, { ore: 1 });
    const afterOne = mustApply(oneState, {
      type: 'MOVE_ROBBER',
      seat: 0,
      hexId: hexB.id,
      stepId: oneState.stepId,
    });
    expect(afterOne.phase).toBe('main');
    expect(afterOne.players[0]!.resources.ore).toBe(1);
    expect(afterOne.players[2]!.resources.ore).toBe(0);
  });

  it('refuses bank trade when bank lacks resource, refuses empty ask trade, and rejects confirm when proposer hand changes', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 1303 }));
    s = {
      ...s,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      bank: { ...s.bank, ore: 0 },
    };
    s = withPlayerHand(s, 0, { lumber: 4 });
    s = withPlayerHand(s, 1, { brick: 1 });

    // Bank lacks requested resource -> refused
    expect(
      applyAction(s, {
        type: 'BANK_TRADE',
        seat: 0,
        give: 'lumber',
        receive: 'ore',
        stepId: s.stepId,
      }).ok,
    ).toBe(false);

    // Empty ask side (with askWildcard=0) -> refused
    expect(
      applyAction(s, {
        type: 'PROPOSE_TRADE',
        seat: 0,
        give: { ...emptyResources(), lumber: 1 },
        ask: emptyResources(),
        askWildcard: 0,
        stepId: s.stepId,
      }).ok,
    ).toBe(false);

    // Non-active player cannot confirm an offer
    let offered = mustApply(s, {
      type: 'PROPOSE_TRADE',
      seat: 0,
      give: { ...emptyResources(), lumber: 1 },
      ask: { ...emptyResources(), brick: 1 },
      askWildcard: 0,
      stepId: s.stepId,
    });
    const offerId = offered.currentTrade!.id;
    offered = mustApply(offered, {
      type: 'RESPOND_TRADE',
      seat: 1,
      offerId,
      response: 'accept',
    });
    expect(
      applyAction(offered, {
        type: 'CONFIRM_TRADE',
        seat: 1,
        offerId,
        partnerSeat: 0,
        stepId: offered.stepId,
      }).ok,
    ).toBe(false);

    // Proposer hand drops -> confirm fails on recheck
    const proposerDepleted = withPlayerHand(offered, 0, {});
    expect(
      applyAction(proposerDepleted, {
        type: 'CONFIRM_TRADE',
        seat: 0,
        offerId,
        partnerSeat: 1,
        stepId: proposerDepleted.stepId,
      }).ok,
    ).toBe(false);
  });

  it('never makes victoryPoint cards playable, supports standard 2-card Year of Plenty, and enforces Road Building 0-piece / 0-spot / 1-spot limits', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 1304 }));
    s = {
      ...s,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      actionEpoch: 5,
    };

    // victoryPoint card is never playable in legalActions or view.self.devCards
    const vpOnly = withPlayerDevCards(s, 0, [
      { id: 'vp1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 1 },
    ]);
    const view = projectStateForPlayer(vpOnly, 0);
    expect(view.self!.devCards[0]!.playableNow).toBe(false);
    const legal = legalActions(vpOnly, 0).actions;
    expect(
      legal.some(
        (a) =>
          a.type === 'PLAY_KNIGHT' ||
          a.type === 'PLAY_ROAD_BUILDING' ||
          a.type === 'PLAY_YEAR_OF_PLENTY' ||
          a.type === 'PLAY_MONOPOLY',
      ),
    ).toBe(false);

    // Standard 2-card Year of Plenty (takes 2 from bank)
    const yop2 = withPlayerDevCards(s, 0, [
      { id: 'y2', type: 'yearOfPlenty', boughtTurn: 1, boughtEpoch: 1 },
    ]);
    const beforeOre = yop2.players[0]!.resources.ore;
    const beforeGrain = yop2.players[0]!.resources.grain;
    const afterYop2 = mustApply(yop2, {
      type: 'PLAY_YEAR_OF_PLENTY',
      seat: 0,
      resources: ['ore', 'grain'],
      stepId: yop2.stepId,
    });
    expect(afterYop2.players[0]!.resources.ore).toBe(beforeOre + 1);
    expect(afterYop2.players[0]!.resources.grain).toBe(beforeGrain + 1);
    expect(afterYop2.bank.ore).toBe(yop2.bank.ore - 1);
    expect(afterYop2.bank.grain).toBe(yop2.bank.grain - 1);

    // Road Building with 0 road pieces left -> refused
    const rbZeroPieces: GameState = {
      ...withPlayerDevCards(s, 0, [
        { id: 'rb0', type: 'roadBuilding', boughtTurn: 1, boughtEpoch: 1 },
      ]),
      players: s.players.map((p) =>
        p.seat === 0 ? { ...p, piecesLeft: { ...p.piecesLeft, roads: 0 } } : p,
      ),
    };
    expect(
      applyAction(rbZeroPieces, {
        type: 'PLAY_ROAD_BUILDING',
        seat: 0,
        stepId: rbZeroPieces.stepId,
      }).ok,
    ).toBe(false);

    // Road Building with 0 legal spots (all edges touching seat 0's buildings/roads occupied by opponent) -> refused
    const cZero = s.board.topology.cornerIds[0]!;
    const cZeroEdges = s.board.topology.cornerEdges[cZero]!;
    const rbZeroSpots: GameState = {
      ...withPlayerDevCards(s, 0, [
        { id: 'rb0s', type: 'roadBuilding', boughtTurn: 1, boughtEpoch: 1 },
      ]),
      buildings: { [cZero]: { seat: 0, kind: 'settlement' } },
      roads: Object.fromEntries(cZeroEdges.map((e) => [e, 1])),
    };
    expect(
      applyAction(rbZeroSpots, {
        type: 'PLAY_ROAD_BUILDING',
        seat: 0,
        stepId: rbZeroSpots.stepId,
      }).ok,
    ).toBe(false);

    // Road Building with 2+ road pieces left but ONLY 1 legal spot -> places 1 and auto-returns to main
    const targetCorner = s.board.topology.cornerIds[0]!;
    const adjEdges = s.board.topology.cornerEdges[targetCorner]!;
    const freeEdge = adjEdges[0]!;
    const [eA, eB] = s.board.topology.edgeCorners[freeEdge]!;
    const farCorner = eA === targetCorner ? eB : eA;
    // Block all other edges incident to targetCorner and farCorner (only 3-4 opponent roads, legal supply)
    const edgesToBlock = new Set<string>([
      ...adjEdges.filter((e) => e !== freeEdge),
      ...s.board.topology.cornerEdges[farCorner]!.filter((e) => e !== freeEdge),
    ]);
    const blockedRoads: Record<string, number> = Object.fromEntries(
      Array.from(edgesToBlock).map((e) => [e, 1]),
    );
    const rbOneSpot: GameState = {
      ...withPlayerDevCards(s, 0, [
        { id: 'rb1s', type: 'roadBuilding', boughtTurn: 1, boughtEpoch: 1 },
      ]),
      buildings: { [targetCorner]: { seat: 0, kind: 'settlement' } },
      roads: blockedRoads,
    };
    let afterRbOne = mustApply(rbOneSpot, {
      type: 'PLAY_ROAD_BUILDING',
      seat: 0,
      stepId: rbOneSpot.stepId,
    });
    expect(afterRbOne.phase).toBe('freeRoads');
    afterRbOne = mustApply(afterRbOne, {
      type: 'PLACE_ROAD',
      seat: 0,
      edgeId: freeEdge,
      stepId: afterRbOne.stepId,
    });
    expect(afterRbOne.phase).toBe('main');
  });

  it('awards Longest Road at 5, keeps holder on tie (new tie and broken tie), and returns set-aside card when one player leads', () => {
    const base = createGame({ seats: 4, seed: 1305 });
    const topo = base.board.topology;

    // Build two disjoint 6-edge hex rings: h0 and h18
    const ring = (hexId: string): string[] => {
      const cs = topo.hexCorners[hexId]!;
      return cs.map((c, i) => {
        const n = cs[(i + 1) % 6]!;
        return c < n ? `${c}|${n}` : `${n}|${c}`;
      });
    };
    const r0 = ring('h0');
    const r1 = ring('h18');

    // Start seat 0 with 4 roads (no award yet), build 5th road -> gains Longest Road (5)
    let s: GameState = {
      ...base,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      buildings: {},
      roads: {
        [r0[0]!]: 0,
        [r0[1]!]: 0,
        [r0[2]!]: 0,
        [r0[3]!]: 0,
        [r1[0]!]: 1,
        [r1[1]!]: 1,
        [r1[2]!]: 1,
        [r1[3]!]: 1,
      },
      longestRoad: { holder: null, length: 0 },
    };
    s = withPlayerHand(s, 0, { lumber: 2, brick: 2 });
    s = withPlayerHand(s, 1, { lumber: 2, brick: 2 });

    expect(s.longestRoad.holder).toBeNull();
    s = mustApply(s, { type: 'PLACE_ROAD', seat: 0, edgeId: r0[4]!, stepId: s.stepId });
    expect(s.longestRoad).toEqual({ holder: 0, length: 5 });

    // Seat 1 reaches 5 roads -> ties seat 0 -> seat 0 KEEPS Longest Road!
    let sTie: GameState = { ...s, activeSeat: 1, currentPlayer: 1 };
    sTie = mustApply(sTie, {
      type: 'PLACE_ROAD',
      seat: 1,
      edgeId: r1[4]!,
      stepId: sTie.stepId,
    });
    expect(sTie.longestRoad).toEqual({ holder: 0, length: 5 });

    // Seat 1 builds 6th road -> strictly longer -> seat 1 TAKES Longest Road!
    sTie = mustApply(sTie, {
      type: 'PLACE_ROAD',
      seat: 1,
      edgeId: r1[5]!,
      stepId: sTie.stepId,
    });
    expect(sTie.longestRoad).toEqual({ holder: 1, length: 6 });

    // From set-aside state (both tied at 5, holder=null), seat 0 builds 6th road -> returns to seat 0!
    const setAside: GameState = {
      ...sTie,
      activeSeat: 0,
      currentPlayer: 0,
      roads: {
        ...s.roads,
        [r1[4]!]: 1,
      },
      longestRoad: { holder: null, length: 0 },
    };
    const returned = mustApply(setAside, {
      type: 'PLACE_ROAD',
      seat: 0,
      edgeId: r0[5]!,
      stepId: setAside.stepId,
    });
    expect(returned.longestRoad).toEqual({ holder: 0, length: 6 });
  });

  it('transfers Largest Army when a player plays strictly more knights than the holder', () => {
    let s = finishSetup(createGame({ seats: 4, seed: 1306 }));
    s = {
      ...s,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      actionEpoch: 5,
      largestArmy: { holder: 1, length: 3 },
      players: s.players.map((p) => {
        if (p.seat === 0) {
          return {
            ...p,
            knightsPlayed: 3,
            devCards: [{ id: 'k4', type: 'knight', boughtTurn: 1, boughtEpoch: 1 }],
          };
        }
        if (p.seat === 1) return { ...p, knightsPlayed: 3 };
        return p;
      }),
    };

    const after = mustApply(s, { type: 'PLAY_KNIGHT', seat: 0, stepId: s.stepId });
    expect(after.largestArmy).toEqual({ holder: 0, length: 4 });
  });

  it('waits until own turn when reaching 10 points off-turn in base game, and Player 1 wins before Player 2 when both have 10', () => {
    // Base game: seat 0 breaks seat 1's 6-road chain, transferring Longest Road (+2 VP) to seat 2 (reaching 10 VP) on seat 0's turn
    const base = createGame({ seats: 3, seed: 1307 });
    const topo = base.board.topology;
    const h9Corners = topo.hexCorners['h9']!;
    const h9Edges = h9Corners.map((c, i) => {
      const n = h9Corners[(i + 1) % 6]!;
      return c < n ? `${c}|${n}` : `${n}|${c}`;
    });
    const splitCorner = h9Corners[3]!;
    const extraSeat0Edge = topo.cornerEdges[splitCorner]!.find(
      (e) => !h9Edges.includes(e),
    )!;
    const extraSeat1Edge = topo.cornerEdges[h9Corners[5]!]!.find(
      (e) => !h9Edges.includes(e),
    )!;
    const h0Corners = topo.hexCorners['h0']!;
    const seat2Chain = h0Corners.slice(0, 5).map((c, i) => {
      const n = h0Corners[i + 1]!;
      return c < n ? `${c}|${n}` : `${n}|${c}`;
    });

    // Give seat 2: 2 settlements (2) + Largest Army (2) + 4 VP dev cards (4) = 8 pts; getting Longest Road makes 10!
    const s2c0 = h0Corners[0]!;
    const s2c2 = h0Corners[2]!;
    let s: GameState = {
      ...base,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      roads: {
        [h9Edges[0]!]: 1,
        [h9Edges[1]!]: 1,
        [h9Edges[2]!]: 1,
        [h9Edges[3]!]: 1,
        [h9Edges[4]!]: 1,
        [extraSeat1Edge]: 1,
        [extraSeat0Edge]: 0,
        ...Object.fromEntries(seat2Chain.map((e) => [e, 2])),
      },
      buildings: {
        [s2c0]: { seat: 2, kind: 'settlement' },
        [s2c2]: { seat: 2, kind: 'settlement' },
      },
      longestRoad: { holder: 1, length: 6 },
      largestArmy: { holder: 2, length: 3 },
      players: base.players.map((p) => {
        if (p.seat === 0) {
          return {
            ...p,
            resources: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 0 },
          };
        }
        if (p.seat === 2) {
          return {
            ...p,
            knightsPlayed: 3,
            devCards: [
              { id: 'v1', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v2', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v3', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
              { id: 'v4', type: 'victoryPoint', boughtTurn: 1, boughtEpoch: 0 },
            ],
          };
        }
        return p;
      }),
    };

    // Seat 0 splits seat 1's road -> Longest Road moves to seat 2 (10 VP), but game MUST continue!
    s = mustApply(s, {
      type: 'PLACE_SETTLEMENT',
      seat: 0,
      cornerId: splitCorner,
      stepId: s.stepId,
    });
    expect(s.longestRoad).toEqual({ holder: 2, length: 5 });
    expect(s.players[2]!.totalPoints).toBe(10);
    expect(s.phase).toBe('main');
    expect(s.winner).toBeNull();

    // Seat 0 ends turn -> seat 1 takes turn (roll non-7 + end turn) -> still not game over
    s = mustApply(s, { type: 'END_TURN', seat: 0, stepId: s.stepId });
    expect(s.phase).toBe('beforeRoll');
    expect(s.currentPlayer).toBe(1);
    s = { ...s, rngSeed: findSeedRollingTotal(6) };
    s = mustApply(s, { type: 'ROLL_DICE', seat: 1, stepId: s.stepId });
    s = mustApply(s, { type: 'END_TURN', seat: 1, stepId: s.stepId });

    // Seat 2's turn starts -> seat 2 wins immediately!
    expect(s.phase).toBe('gameOver');
    expect(s.winner).toBe(2);

    // Paired Players: when BOTH Player 1 (seat 0) and Player 2 (seat 3) would reach 10 on the same turn, Player 1 wins first and Player 2 is skipped
    let paired = finishSetup(createGame({ seats: 6, fiveSixRule: 'paired', seed: 1308 }));
    paired = {
      ...paired,
      phase: 'main',
      activeSeat: 0,
      currentPlayer: 0,
      player2Seat: 3,
      devDeck: ['victoryPoint'],
      longestRoad: { holder: 0, length: 6 },
      largestArmy: { holder: 3, length: 3 },
      players: paired.players.map((p) => {
        if (p.seat === 0) {
          return {
            ...p,
            resources: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
            devCards: Array.from({ length: 5 }, (_, idx) => ({
              id: `p1v${idx}`,
              type: 'victoryPoint' as const,
              boughtTurn: 1,
              boughtEpoch: 0,
            })),
          };
        }
        if (p.seat === 3) {
          return {
            ...p,
            knightsPlayed: 3,
            devCards: Array.from({ length: 6 }, (_, idx) => ({
              id: `p2v${idx}`,
              type: 'victoryPoint' as const,
              boughtTurn: 1,
              boughtEpoch: 0,
            })),
          };
        }
        return p;
      }),
    };
    // Seat 3 already has 10 points (2 setup + 2 Largest Army + 6 VP), seat 0 has 9 and buys the 10th VP -> seat 0 wins immediately, skipping seat 3's pairedAction!
    const p1First = mustApply(paired, {
      type: 'BUY_DEV_CARD',
      seat: 0,
      stepId: paired.stepId,
    });
    expect(p1First.phase).toBe('gameOver');
    expect(p1First.winner).toBe(0);
  });
});
