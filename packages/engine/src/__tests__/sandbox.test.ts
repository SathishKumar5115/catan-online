import { describe, expect, it } from 'vitest';
import {
  applyAction,
  assertGameInvariants,
  assertViewZeroLeak,
  createGame,
  legalActions,
  projectSandboxState,
  projectStateForPlayer,
  sandboxForceNextRoll,
  sandboxGiveDevCard,
  sandboxGrant,
  sandboxMoveRobber,
} from '../index.js';

function advancePastSetup(seed = 42, seats = 4) {
  let state = createGame({ seats, fiveSixRule: 'paired', seed });
  while (state.phase === 'setupSettlement' || state.phase === 'setupRoad') {
    const la = legalActions(state, state.activeSeat);
    const res = applyAction(state, la.actions[0]!);
    if (!res.ok) throw new Error(res.error);
    state = res.state;
  }
  return state;
}

describe('engine sandbox helpers', () => {
  it('sandboxGrant adds/removes cards preserving conservation, refuses bank overflow unless bypassed, and never mutates input', () => {
    const base = advancePastSetup(101, 4);
    const origBankLumber = base.bank.lumber;
    const origHandLumber = base.players[0]!.resources.lumber;

    const granted = sandboxGrant(base, 0, 'lumber', 3, false);
    expect(granted.ok).toBe(true);
    if (!granted.ok) return;

    // Input state is untouched
    expect(base.bank.lumber).toBe(origBankLumber);
    expect(base.players[0]!.resources.lumber).toBe(origHandLumber);

    expect(granted.state.bank.lumber).toBe(origBankLumber - 3);
    expect(granted.state.players[0]!.resources.lumber).toBe(origHandLumber + 3);
    expect(granted.state.sandboxBankBypassed).toBeUndefined();
    assertGameInvariants(granted.state);
    assertViewZeroLeak(granted.state, 0);
    assertViewZeroLeak(granted.state, 1);

    // Removing cards returns them to the bank
    const removed = sandboxGrant(granted.state, 0, 'lumber', -2, false);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.state.bank.lumber).toBe(origBankLumber - 1);
    expect(removed.state.players[0]!.resources.lumber).toBe(origHandLumber + 1);
    assertGameInvariants(removed.state);

    // Exceeding bank fails when bypassBank = false
    const tooMuch = sandboxGrant(
      removed.state,
      0,
      'lumber',
      removed.state.bank.lumber + 5,
      false,
    );
    expect(tooMuch.ok).toBe(false);

    // Exceeding bank succeeds when bypassBank = true and marks sandboxBankBypassed
    const bypassed = sandboxGrant(
      removed.state,
      0,
      'lumber',
      removed.state.bank.lumber + 5,
      true,
    );
    expect(bypassed.ok).toBe(true);
    if (!bypassed.ok) return;
    expect(bypassed.state.bank.lumber).toBe(0);
    expect(bypassed.state.sandboxBankBypassed).toBe(true);
    assertGameInvariants(bypassed.state);
    assertViewZeroLeak(bypassed.state, 0);
  });

  it('sandboxGiveDevCard draws from devDeck, makes card playable, syncs VP, and respects bypassBank', () => {
    const base = advancePastSetup(202, 4);
    const startDeckLen = base.devDeck.length;

    const givenKnight = sandboxGiveDevCard(base, 0, 'knight', false);
    expect(givenKnight.ok).toBe(true);
    if (!givenKnight.ok) return;

    expect(givenKnight.state.devDeck.length).toBe(startDeckLen - 1);
    assertGameInvariants(givenKnight.state);

    // Immediately playable on seat 0's turn
    const view0 = projectStateForPlayer(givenKnight.state, 0);
    expect(view0.self?.devCards.length).toBe(1);
    expect(view0.self?.devCards[0]?.type).toBe('knight');
    expect(view0.self?.devCards[0]?.playableNow).toBe(true);

    // Give a victoryPoint card and verify totalPoints updates while publicPoints stays unchanged
    const beforeTotal = givenKnight.state.players[0]!.totalPoints;
    const beforePublic = givenKnight.state.players[0]!.publicPoints;
    const givenVp = sandboxGiveDevCard(
      givenKnight.state,
      0,
      'victoryPoint',
      false,
    );
    expect(givenVp.ok).toBe(true);
    if (!givenVp.ok) return;
    expect(givenVp.state.players[0]!.totalPoints).toBe(beforeTotal + 1);
    expect(givenVp.state.players[0]!.publicPoints).toBe(beforePublic);
    assertGameInvariants(givenVp.state);

    // Drain all 2 monopoly cards from base deck, then verify 3rd fails unless bypassed
    let s = givenVp.state;
    for (let i = 0; i < 2; i++) {
      const r = sandboxGiveDevCard(s, 1, 'monopoly', false);
      expect(r.ok).toBe(true);
      if (r.ok) s = r.state;
    }
    const failThird = sandboxGiveDevCard(s, 1, 'monopoly', false);
    expect(failThird.ok).toBe(false);

    const bypassThird = sandboxGiveDevCard(s, 1, 'monopoly', true);
    expect(bypassThird.ok).toBe(true);
    if (!bypassThird.ok) return;
    expect(bypassThird.state.sandboxBankBypassed).toBe(true);
    assertGameInvariants(bypassThird.state);
  });

  it('sandboxForceNextRoll is used exactly once and never leaks into PlayerView', () => {
    const base = advancePastSetup(303, 4);
    const forced = sandboxForceNextRoll(base, [3, 4]);
    expect(forced.ok).toBe(true);
    if (!forced.ok) return;

    assertGameInvariants(forced.state);
    assertViewZeroLeak(forced.state, 0);
    assertViewZeroLeak(forced.state, 'spectator');
    expect(forced.state.forcedNextRoll).toEqual([3, 4]);

    // Roll consumes the forced 3+4 = 7 once
    const roll1 = applyAction(forced.state, {
      type: 'ROLL_DICE',
      seat: forced.state.activeSeat,
      stepId: forced.state.stepId,
    });
    expect(roll1.ok).toBe(true);
    if (!roll1.ok) return;
    expect(roll1.state.lastRoll).toEqual([3, 4]);
    expect(roll1.state.forcedNextRoll).toBeNull();
    expect(roll1.state.phase).toBe('moveRobber');
    assertGameInvariants(roll1.state);

    // Move robber, end turn, then next seat rolls normally (not forced to 3+4)
    const moveRes = applyAction(roll1.state, {
      type: 'MOVE_ROBBER',
      seat: roll1.state.activeSeat,
      hexId: roll1.state.board.hexes.find(
        (h) => h.id !== roll1.state.robberHexId,
      )!.id,
      stepId: roll1.state.stepId,
    });
    expect(moveRes.ok).toBe(true);
    if (!moveRes.ok) return;
    let cur = moveRes.state;
    if (cur.phase === 'steal') {
      const la = legalActions(cur, cur.activeSeat);
      const st = applyAction(cur, la.actions[0]!);
      if (!st.ok) throw new Error(st.error);
      cur = st.state;
    }
    const endRes = applyAction(cur, {
      type: 'END_TURN',
      seat: cur.activeSeat,
      stepId: cur.stepId,
    });
    expect(endRes.ok).toBe(true);
    if (!endRes.ok) return;

    const roll2 = applyAction(endRes.state, {
      type: 'ROLL_DICE',
      seat: endRes.state.activeSeat,
      stepId: endRes.state.stepId,
    });
    expect(roll2.ok).toBe(true);
    if (!roll2.ok) return;
    expect(roll2.state.rngSeed).not.toBe(endRes.state.rngSeed);
    assertGameInvariants(roll2.state);
  });

  it('sandboxMoveRobber moves robber to any valid hex and rejects unknown hexes', () => {
    const base = advancePastSetup(404, 4);
    const targetHex = base.board.hexes.find((h) => h.id !== base.robberHexId)!;

    const moved = sandboxMoveRobber(base, targetHex.id);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.state.robberHexId).toBe(targetHex.id);
    assertGameInvariants(moved.state);

    const bad = sandboxMoveRobber(base, 'h999');
    expect(bad.ok).toBe(false);
  });

  it('projectSandboxState exposes full hands and deck while projectStateForPlayer remains zero-leak', () => {
    let s = advancePastSetup(505, 4);
    const g = sandboxGiveDevCard(s, 2, 'victoryPoint', false);
    if (!g.ok) throw new Error(g.error);
    s = g.state;

    const snap = projectSandboxState(s);
    expect(snap.seats).toHaveLength(4);
    expect(snap.seats[2]!.victoryPointCards).toBe(1);
    expect(snap.devDeck.length).toBe(s.devDeck.length);
    expect(snap.robberHexId).toBe(s.robberHexId);

    // Normal player view still leaks nothing
    assertViewZeroLeak(s, 0);
    assertViewZeroLeak(s, 'spectator');
  });
});
