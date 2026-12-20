import {
  addResources,
  cloneResources,
  subResources,
  type DevCardInstance,
  type DevCardType,
  type GameState,
  type Resource,
  type SandboxSeatSecrets,
  type SandboxStateSnapshot,
  type ViewerDevCard,
} from '@catan/shared';
import {
  revalidateCurrentTrade,
  singleResourceMap,
  updatePlayer,
} from './helpers.js';
import { syncAllPlayerPoints } from './victory.js';

export type SandboxHelperResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly error: string };

/**
 * Pure sandbox helper: add or remove resource cards for a seat.
 * Preserves bank+hands resource conservation unless `bypassBank` is true
 * (in which case `sandboxBankBypassed: true` is recorded on state).
 */
export function sandboxGrant(
  state: GameState,
  seat: number,
  resource: Resource,
  delta: number,
  bypassBank = false,
): SandboxHelperResult {
  if (state.phase === 'lobby' || state.phase === 'gameOver') {
    return { ok: false, error: 'Cannot modify cards outside an active game.' };
  }
  if (!Number.isInteger(delta) || delta === 0) {
    return { ok: false, error: 'Delta must be a non-zero integer.' };
  }
  const player = state.players[seat];
  if (!player) {
    return { ok: false, error: `Invalid seat ${seat}.` };
  }

  let nextBank = cloneResources(state.bank);
  let nextBypassed = Boolean(state.sandboxBankBypassed);

  if (delta > 0) {
    if (!bypassBank && nextBank[resource] < delta) {
      return {
        ok: false,
        error: `Bank only has ${nextBank[resource]} ${resource} remaining (enable Bypass bank to grant more).`,
      };
    }
    const takenFromBank = Math.min(nextBank[resource], delta);
    nextBank[resource] -= takenFromBank;
    if (delta > takenFromBank) {
      nextBypassed = true;
    }

    const change = singleResourceMap(resource, delta);
    let nextState: GameState = {
      ...state,
      bank: nextBank,
      stepId: state.stepId + 1,
      ...(nextBypassed ? { sandboxBankBypassed: true } : {}),
    };
    nextState = updatePlayer(nextState, seat, (p) => ({
      ...p,
      resources: addResources(p.resources, change),
    }));
    return { ok: true, state: nextState };
  }

  // delta < 0: remove cards from seat and return them to the bank
  const wanted = -delta;
  const removable = Math.min(wanted, player.resources[resource]);
  if (removable <= 0) {
    return { ok: false, error: `Seat ${seat + 1} has no ${resource} to remove.` };
  }

  const change = singleResourceMap(resource, removable);
  nextBank[resource] += removable;

  let nextState: GameState = {
    ...state,
    bank: nextBank,
    stepId: state.stepId + 1,
  };
  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: subResources(p.resources, change),
  }));
  nextState = revalidateCurrentTrade(nextState);
  return { ok: true, state: nextState };
}

/**
 * Pure sandbox helper: give a specific development card type to a seat.
 * Draws the matching card from `devDeck` when present (preserving deck+held+played
 * conservation); if none remains, requires `bypassBank = true` and marks state.
 * The granted card is stamped with an earlier epoch so it is playable right away.
 */
export function sandboxGiveDevCard(
  state: GameState,
  seat: number,
  cardType: DevCardType,
  bypassBank = false,
): SandboxHelperResult {
  if (state.phase === 'lobby' || state.phase === 'gameOver') {
    return {
      ok: false,
      error: 'Cannot give development cards outside an active game.',
    };
  }
  const player = state.players[seat];
  if (!player) {
    return { ok: false, error: `Invalid seat ${seat}.` };
  }

  const deckIdx = state.devDeck.indexOf(cardType);
  let nextDeck = state.devDeck;
  let nextBypassed = Boolean(state.sandboxBankBypassed);

  if (deckIdx >= 0) {
    nextDeck = [
      ...state.devDeck.slice(0, deckIdx),
      ...state.devDeck.slice(deckIdx + 1),
    ];
  } else {
    if (!bypassBank) {
      return {
        ok: false,
        error: `No ${cardType} card left in the development deck (enable Bypass bank to grant anyway).`,
      };
    }
    nextBypassed = true;
  }

  const card: DevCardInstance = {
    id: `dev-${state.nextDevCardSeq}`,
    type: cardType,
    boughtTurn: Math.max(0, state.turnNumber - 1),
    boughtEpoch: state.actionEpoch - 1,
  };

  let nextState: GameState = {
    ...state,
    devDeck: nextDeck,
    nextDevCardSeq: state.nextDevCardSeq + 1,
    stepId: state.stepId + 1,
    ...(nextBypassed ? { sandboxBankBypassed: true } : {}),
  };
  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    devCards: [...p.devCards, card],
  }));
  nextState = syncAllPlayerPoints(nextState);
  return { ok: true, state: nextState };
}

/**
 * Pure sandbox helper: force the next ROLL_DICE from any seat to roll `dice` once,
 * or clear the forced roll when `dice` is null.
 */
export function sandboxForceNextRoll(
  state: GameState,
  dice: readonly [number, number] | null,
): SandboxHelperResult {
  if (state.phase === 'lobby' || state.phase === 'gameOver') {
    return { ok: false, error: 'Cannot set next roll outside an active game.' };
  }
  if (dice === null) {
    const nextState: GameState = {
      ...state,
      forcedNextRoll: null,
      stepId: state.stepId + 1,
    };
    return { ok: true, state: nextState };
  }
  const [d1, d2] = dice;
  if (
    !Number.isInteger(d1) ||
    !Number.isInteger(d2) ||
    d1 < 1 ||
    d1 > 6 ||
    d2 < 1 ||
    d2 > 6
  ) {
    return { ok: false, error: 'Each die must be an integer between 1 and 6.' };
  }
  const nextState: GameState = {
    ...state,
    forcedNextRoll: [d1, d2],
    stepId: state.stepId + 1,
  };
  return { ok: true, state: nextState };
}

/**
 * Pure sandbox helper: move the robber to any valid hex on the board.
 */
export function sandboxMoveRobber(
  state: GameState,
  hexId: string,
): SandboxHelperResult {
  if (state.phase === 'lobby' || state.phase === 'gameOver') {
    return { ok: false, error: 'Cannot move robber outside an active game.' };
  }
  const exists = state.board.hexes.some((h) => h.id === hexId);
  if (!exists) {
    return { ok: false, error: `Unknown hex ${hexId}.` };
  }
  const nextState: GameState = {
    ...state,
    robberHexId: hexId,
    stepId: state.stepId + 1,
  };
  return { ok: true, state: nextState };
}

/**
 * Pure projection for sandbox owner "See all hands" mode ONLY.
 * Never send to non-owners or in normal rooms.
 */
export function projectSandboxState(state: GameState): SandboxStateSnapshot {
  const isDevPlayPhase =
    state.phase === 'beforeRoll' ||
    state.phase === 'main' ||
    state.phase === 'pairedAction';

  const seats: SandboxSeatSecrets[] = state.players.map((p) => {
    const canPlayDevNow =
      isDevPlayPhase &&
      state.activeSeat === p.seat &&
      !state.devCardPlayedThisEpoch;
    const devCards: ViewerDevCard[] = p.devCards.map((c) => ({
      id: c.id,
      type: c.type,
      boughtTurn: c.boughtTurn,
      playableNow:
        canPlayDevNow &&
        c.type !== 'victoryPoint' &&
        c.boughtEpoch < state.actionEpoch,
    }));
    const victoryPointCards = p.devCards.filter(
      (c) => c.type === 'victoryPoint',
    ).length;
    return {
      seat: p.seat,
      resources: cloneResources(p.resources),
      devCards,
      publicPoints: p.publicPoints,
      totalPoints: p.totalPoints,
      victoryPointCards,
    };
  });

  return {
    seats,
    devDeck: [...state.devDeck],
    robberHexId: state.robberHexId,
    forcedNextRoll: state.forcedNextRoll ? [...state.forcedNextRoll] : null,
    bankBypassed: Boolean(state.sandboxBankBypassed),
  };
}
