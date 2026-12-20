import {
  BOARD_SPECS,
  PLAYER_PIECE_SUPPLY,
  RESOURCES,
  type GameState,
} from '@catan/shared';
import { computePlayerPoints } from './victory.js';
import { projectStateForPlayer } from './view.js';

/**
 * Fast, plain-JS invariant checker safe to run after EVERY action in long simulations.
 * Throws a descriptive Error on any violation.
 */
export function assertGameInvariants(state: GameState): void {
  const spec = BOARD_SPECS[state.config.layout];

  // 1. Resource conservation & non-negativity
  for (const res of RESOURCES) {
    const bankAmt = state.bank[res];
    if (bankAmt < 0) {
      throw new Error(`Negative bank resource ${res}: ${bankAmt}`);
    }
    let total = bankAmt;
    for (const p of state.players) {
      const amt = p.resources[res];
      if (amt < 0) {
        throw new Error(`Negative player ${p.seat} resource ${res}: ${amt}`);
      }
      total += amt;
    }
    if (!state.sandboxBankBypassed && total !== spec.bankPerResource) {
      throw new Error(
        `Resource conservation violated for ${res}: total=${total}, expected=${spec.bankPerResource}`,
      );
    }
  }

  // 2. Development card conservation: deck + held + played = 25 or 34
  const expectedDevTotal =
    spec.devDeckCounts.knight +
    spec.devDeckCounts.victoryPoint +
    spec.devDeckCounts.roadBuilding +
    spec.devDeckCounts.yearOfPlenty +
    spec.devDeckCounts.monopoly;

  let heldDev = 0;
  for (const p of state.players) {
    heldDev += p.devCards.length;
  }
  let playedDev = 0;
  for (const entry of state.log) {
    const t = entry.payload.type;
    if (
      t === 'playedKnight' ||
      t === 'playedRoadBuilding' ||
      t === 'playedYearOfPlenty' ||
      t === 'playedMonopoly'
    ) {
      playedDev++;
    }
  }
  const actualDevTotal = state.devDeck.length + heldDev + playedDev;
  if (!state.sandboxBankBypassed && actualDevTotal !== expectedDevTotal) {
    throw new Error(
      `Dev card conservation violated: deck=${state.devDeck.length} + held=${heldDev} + played=${playedDev} != ${expectedDevTotal}`,
    );
  }

  // 3. Piece supply & point consistency
  const settlementsOnBoard = new Array<number>(state.config.seats).fill(0);
  const citiesOnBoard = new Array<number>(state.config.seats).fill(0);
  const roadsOnBoard = new Array<number>(state.config.seats).fill(0);

  for (const b of Object.values(state.buildings)) {
    if (b.kind === 'settlement') settlementsOnBoard[b.seat]!++;
    else citiesOnBoard[b.seat]!++;
  }
  for (const owner of Object.values(state.roads)) {
    roadsOnBoard[owner]!++;
  }

  for (const p of state.players) {
    if (
      p.piecesLeft.settlements < 0 ||
      p.piecesLeft.cities < 0 ||
      p.piecesLeft.roads < 0
    ) {
      throw new Error(`Negative piece supply for seat ${p.seat}`);
    }
    if (
      p.piecesLeft.settlements + settlementsOnBoard[p.seat]! !==
      PLAYER_PIECE_SUPPLY.settlements
    ) {
      throw new Error(`Settlement supply mismatch for seat ${p.seat}`);
    }
    if (
      p.piecesLeft.cities + citiesOnBoard[p.seat]! !==
      PLAYER_PIECE_SUPPLY.cities
    ) {
      throw new Error(`City supply mismatch for seat ${p.seat}`);
    }
    if (
      p.piecesLeft.roads + roadsOnBoard[p.seat]! !==
      PLAYER_PIECE_SUPPLY.roads
    ) {
      throw new Error(`Road supply mismatch for seat ${p.seat}`);
    }

    const recomputed = computePlayerPoints(state, p.seat);
    if (
      p.publicPoints !== recomputed.publicPoints ||
      p.totalPoints !== recomputed.totalPoints
    ) {
      throw new Error(
        `Point mismatch for seat ${p.seat}: stored=(${p.publicPoints},${p.totalPoints}) recomputed=(${recomputed.publicPoints},${recomputed.totalPoints})`,
      );
    }
  }
}

/**
 * Fast structural zero-leak assertion for a seat or spectator projection.
 */
export function assertViewZeroLeak(
  state: GameState,
  viewer: number | 'spectator',
): void {
  const view = projectStateForPlayer(state, viewer);
  const raw = view as unknown as Record<string, unknown>;

  if ('rngSeed' in raw) throw new Error('Leaked rngSeed in projection');
  if ('devDeck' in raw) throw new Error('Leaked devDeck in projection');
  if ('forcedNextRoll' in raw) throw new Error('Leaked forcedNextRoll in projection');
  if ('sandboxBankBypassed' in raw) {
    throw new Error('Leaked sandboxBankBypassed in projection');
  }
  const cfg = view.config as unknown as Record<string, unknown>;
  if ('seed' in cfg) throw new Error('Leaked config.seed in projection');

  if (state.phase !== 'gameOver' && view.finalStats !== null) {
    throw new Error('Leaked finalStats before gameOver');
  }

  for (const player of view.players) {
    const p = player as unknown as Record<string, unknown>;
    if ('resources' in p) {
      throw new Error(`Leaked resources breakdown on player ${player.seat}`);
    }
    if ('devCards' in p) {
      throw new Error(`Leaked devCards types on player ${player.seat}`);
    }
    if (state.phase !== 'gameOver') {
      if ('totalPoints' in p || 'victoryPointCards' in p) {
        throw new Error(`Leaked hidden VP on player ${player.seat}`);
      }
    }
  }

  for (const entry of view.log) {
    if (entry.payload.type === 'steal') {
      const { thief, victim, resource } = entry.payload;
      if (viewer === 'spectator' || (viewer !== thief && viewer !== victim)) {
        if (resource !== null) {
          throw new Error('Leaked stolen resource to non-participant');
        }
      } else if (typeof resource !== 'string') {
        throw new Error('Missing stolen resource for thief/victim');
      }
    }
  }
}
