import {
  ActionSchema,
  RESOURCES,
  emptyResources,
  hasResources,
  totalResources,
  type GameAction,
  type GameState,
  type LegalActionsResult,
  type Resource,
  type ResourceMap,
} from '@catan/shared';
import {
  validatePlayKnight,
  validatePlayMonopoly,
  validatePlayRoadBuilding,
  validatePlayYearOfPlenty,
} from './devcards.js';
import {
  getLegalCityCorners,
  getLegalRoadEdges,
  getLegalSettlementCorners,
  getPlayerBestBankRate,
} from './helpers.js';
import { nextInt } from './rng.js';
import { validateSetupRoad, validateSetupSettlement } from './setup.js';
import {
  validateBankTrade,
  validateCancelTrade,
  validateConfirmTrade,
  validateProposeTrade,
  validateRespondTrade,
} from './trade.js';
import {
  canBuildRoadAction,
  canBuildSettlementAction,
  canBuyDevCardAction,
  canUpgradeCityAction,
} from './turn.js';

const ACTIVE_TURN_PHASES: ReadonlySet<GameState['phase']> = new Set([
  'beforeRoll',
  'discard',
  'moveRobber',
  'steal',
  'main',
  'freeRoads',
]);

export function canFlagSpecialBuild(state: GameState, seat: number): boolean {
  return (
    state.config.seats >= 5 &&
    state.config.fiveSixRule === 'specialBuild' &&
    ACTIVE_TURN_PHASES.has(state.phase) &&
    seat >= 0 &&
    seat < state.config.seats &&
    seat !== state.currentPlayer
  );
}

/**
 * Validates both Zod schema and full game-rule legality (including stepId rules).
 * Returns null if valid, or a descriptive error string if illegal.
 */
export function validateAction(
  state: GameState,
  rawAction: unknown,
): string | null {
  const parsed = ActionSchema.safeParse(rawAction);
  if (!parsed.success) {
    return `Invalid action payload: ${parsed.error.issues[0]?.message ?? 'schema error'}`;
  }
  const action = parsed.data;

  if (action.seat < 0 || action.seat >= state.config.seats) {
    return `Seat ${action.seat} is out of range`;
  }

  // RESPOND_TRADE, FLAG_SPECIAL_BUILD, and UNFLAG_SPECIAL_BUILD do not check stepId.
  if (
    action.type !== 'RESPOND_TRADE' &&
    action.type !== 'FLAG_SPECIAL_BUILD' &&
    action.type !== 'UNFLAG_SPECIAL_BUILD'
  ) {
    if (action.stepId !== state.stepId) {
      return `Stale stepId: expected ${state.stepId}, got ${action.stepId}`;
    }
  }

  switch (action.type) {
    case 'START_GAME': {
      if (state.phase !== 'lobby') return 'Game has already started';
      return null;
    }

    case 'PLACE_SETTLEMENT': {
      if (state.phase === 'setupSettlement') {
        return validateSetupSettlement(state, action.seat, action.cornerId);
      }
      return canBuildSettlementAction(state, action.seat, action.cornerId);
    }

    case 'PLACE_ROAD': {
      if (state.phase === 'setupRoad') {
        return validateSetupRoad(state, action.seat, action.edgeId);
      }
      return canBuildRoadAction(state, action.seat, action.edgeId);
    }

    case 'UPGRADE_CITY':
      return canUpgradeCityAction(state, action.seat, action.cornerId);

    case 'BUY_DEV_CARD':
      return canBuyDevCardAction(state, action.seat);

    case 'ROLL_DICE': {
      if (state.phase !== 'beforeRoll') return 'Not in beforeRoll phase';
      if (action.seat !== state.activeSeat) return 'Not your turn to roll';
      return null;
    }

    case 'DISCARD': {
      if (state.phase !== 'discard') return 'Not in discard phase';
      const required = state.pendingDiscards[action.seat];
      if (required === undefined) return 'You do not need to discard';
      if (totalResources(action.cards) !== required) {
        return `Must discard exactly ${required} cards`;
      }
      if (!hasResources(state.players[action.seat]!.resources, action.cards)) {
        return 'Cannot discard cards you do not hold';
      }
      return null;
    }

    case 'MOVE_ROBBER': {
      if (state.phase !== 'moveRobber') return 'Not in moveRobber phase';
      if (action.seat !== state.activeSeat) return 'Not your turn to move robber';
      if (!state.board.topology.hexIds.includes(action.hexId)) {
        return 'Unknown hexId';
      }
      if (action.hexId === state.robberHexId) {
        return 'Robber must move to a different hex';
      }
      return null;
    }

    case 'STEAL': {
      if (state.phase !== 'steal') return 'Not in steal phase';
      if (action.seat !== state.activeSeat) return 'Not your turn to steal';
      if (!state.stealCandidates.includes(action.victimSeat)) {
        return 'Selected seat is not a valid steal target';
      }
      return null;
    }

    case 'PLAY_KNIGHT':
      return validatePlayKnight(state, action.seat);

    case 'PLAY_ROAD_BUILDING':
      return validatePlayRoadBuilding(state, action.seat);

    case 'PLAY_YEAR_OF_PLENTY':
      return validatePlayYearOfPlenty(state, action.seat, action.resources);

    case 'PLAY_MONOPOLY':
      return validatePlayMonopoly(state, action.seat);

    case 'BANK_TRADE':
      return validateBankTrade(state, action.seat, action.give, action.receive);

    case 'PROPOSE_TRADE':
      return validateProposeTrade(
        state,
        action.seat,
        action.give,
        action.ask,
        action.askWildcard,
        action.toSeats,
      );

    case 'RESPOND_TRADE':
      return validateRespondTrade(
        state,
        action.seat,
        action.offerId,
        action.response,
      );

    case 'CONFIRM_TRADE':
      return validateConfirmTrade(
        state,
        action.seat,
        action.offerId,
        action.partnerSeat,
      );

    case 'CANCEL_TRADE':
      return validateCancelTrade(state, action.seat, action.offerId);

    case 'END_TURN': {
      if (state.phase !== 'main') return 'Not in main phase';
      if (action.seat !== state.activeSeat) return 'Not your turn';
      return null;
    }

    case 'END_PAIRED_ACTION': {
      if (state.phase !== 'pairedAction') return 'Not in pairedAction phase';
      if (action.seat !== state.activeSeat) return 'Not your paired action phase';
      return null;
    }

    case 'FLAG_SPECIAL_BUILD': {
      if (!canFlagSpecialBuild(state, action.seat)) {
        return 'Cannot flag for special build right now';
      }
      if (state.players[action.seat]!.specialBuildFlag) {
        return 'Already flagged for special build';
      }
      return null;
    }

    case 'UNFLAG_SPECIAL_BUILD': {
      if (!canFlagSpecialBuild(state, action.seat)) {
        return 'Cannot unflag for special build right now';
      }
      if (!state.players[action.seat]!.specialBuildFlag) {
        return 'Not currently flagged for special build';
      }
      return null;
    }

    case 'END_SPECIAL_BUILD': {
      if (state.phase !== 'specialBuild') return 'Not in specialBuild phase';
      if (action.seat !== state.activeSeat) return 'Not your special build phase';
      return null;
    }
  }
}

export function isLegal(state: GameState, action: GameAction): boolean {
  return validateAction(state, action) === null;
}

function addPlayableDevActions(
  state: GameState,
  seat: number,
  actions: GameAction[],
): void {
  const stepId = state.stepId;

  if (validatePlayKnight(state, seat) === null) {
    actions.push({ type: 'PLAY_KNIGHT', seat, stepId });
  }
  if (validatePlayRoadBuilding(state, seat) === null) {
    actions.push({ type: 'PLAY_ROAD_BUILDING', seat, stepId });
  }

  // Year of Plenty: enumerate unordered pairs (or singles when bank total === 1).
  const bankTotal = totalResources(state.bank);
  if (bankTotal >= 2) {
    for (let i = 0; i < RESOURCES.length; i++) {
      for (let j = i; j < RESOURCES.length; j++) {
        const resPair: Resource[] = [RESOURCES[i]!, RESOURCES[j]!];
        if (validatePlayYearOfPlenty(state, seat, resPair) === null) {
          actions.push({
            type: 'PLAY_YEAR_OF_PLENTY',
            seat,
            resources: resPair,
            stepId,
          });
        }
      }
    }
  } else if (bankTotal === 1) {
    for (const res of RESOURCES) {
      if (validatePlayYearOfPlenty(state, seat, [res]) === null) {
        actions.push({
          type: 'PLAY_YEAR_OF_PLENTY',
          seat,
          resources: [res],
          stepId,
        });
      }
    }
  }

  if (validatePlayMonopoly(state, seat) === null) {
    for (const res of RESOURCES) {
      actions.push({ type: 'PLAY_MONOPOLY', seat, resource: res, stepId });
    }
  }
}

function addBuildAndBuyActions(
  state: GameState,
  seat: number,
  actions: GameAction[],
): void {
  const stepId = state.stepId;
  const player = state.players[seat]!;

  if (player.piecesLeft.roads >= 1 && canBuildRoadAction(state, seat, state.board.topology.edgeIds[0]!) !== 'Insufficient resources for road') {
    if (
      player.resources.lumber >= 1 &&
      player.resources.brick >= 1
    ) {
      for (const edgeId of getLegalRoadEdges(state, seat)) {
        actions.push({ type: 'PLACE_ROAD', seat, edgeId, stepId });
      }
    }
  }

  if (
    player.piecesLeft.settlements >= 1 &&
    player.resources.lumber >= 1 &&
    player.resources.brick >= 1 &&
    player.resources.wool >= 1 &&
    player.resources.grain >= 1
  ) {
    for (const cornerId of getLegalSettlementCorners(state, seat, true)) {
      actions.push({ type: 'PLACE_SETTLEMENT', seat, cornerId, stepId });
    }
  }

  if (
    player.piecesLeft.cities >= 1 &&
    player.resources.ore >= 3 &&
    player.resources.grain >= 2
  ) {
    for (const cornerId of getLegalCityCorners(state, seat)) {
      actions.push({ type: 'UPGRADE_CITY', seat, cornerId, stepId });
    }
  }

  if (canBuyDevCardAction(state, seat) === null) {
    actions.push({ type: 'BUY_DEV_CARD', seat, stepId });
  }
}

function addBankTradeActions(
  state: GameState,
  seat: number,
  actions: GameAction[],
): void {
  const stepId = state.stepId;
  const hand = state.players[seat]!.resources;
  for (const give of RESOURCES) {
    const rate = getPlayerBestBankRate(state, seat, give);
    if (hand[give] < rate) continue;
    for (const receive of RESOURCES) {
      if (receive === give) continue;
      if (state.bank[receive] >= 1) {
        actions.push({ type: 'BANK_TRADE', seat, give, receive, stepId });
      }
    }
  }
}

/**
 * Lists every discrete legal action for `seat` right now, plus descriptors for
 * open-ended actions (`mustDiscard`, `canProposeTrade`, `canCounterOfferId`).
 */
export function legalActions(
  state: GameState,
  seat: number,
): LegalActionsResult {
  if (seat < 0 || seat >= state.config.seats || state.phase === 'gameOver') {
    return { actions: [] };
  }

  const actions: GameAction[] = [];
  let mustDiscard: number | undefined;
  let canProposeTrade: boolean | undefined;
  let canCounterOfferId: string | undefined;
  const stepId = state.stepId;

  // Special Build opt-in flag is available during the active player's turn.
  if (canFlagSpecialBuild(state, seat)) {
    if (state.players[seat]!.specialBuildFlag) {
      actions.push({ type: 'UNFLAG_SPECIAL_BUILD', seat });
    } else {
      actions.push({ type: 'FLAG_SPECIAL_BUILD', seat });
    }
  }

  switch (state.phase) {
    case 'lobby': {
      actions.push({ type: 'START_GAME', seat, stepId });
      break;
    }

    case 'setupSettlement': {
      if (seat === state.activeSeat) {
        for (const cornerId of getLegalSettlementCorners(state, seat, false)) {
          actions.push({ type: 'PLACE_SETTLEMENT', seat, cornerId, stepId });
        }
      }
      break;
    }

    case 'setupRoad': {
      if (seat === state.activeSeat && state.lastSetupCornerId !== null) {
        const edges = state.board.topology.cornerEdges[state.lastSetupCornerId]!;
        for (const edgeId of edges) {
          if (state.roads[edgeId] === undefined) {
            actions.push({ type: 'PLACE_ROAD', seat, edgeId, stepId });
          }
        }
      }
      break;
    }

    case 'beforeRoll': {
      if (seat === state.activeSeat) {
        actions.push({ type: 'ROLL_DICE', seat, stepId });
        addPlayableDevActions(state, seat, actions);
      }
      break;
    }

    case 'discard': {
      const req = state.pendingDiscards[seat];
      if (req !== undefined) {
        mustDiscard = req;
      }
      break;
    }

    case 'moveRobber': {
      if (seat === state.activeSeat) {
        for (const hexId of state.board.topology.hexIds) {
          if (hexId !== state.robberHexId) {
            actions.push({ type: 'MOVE_ROBBER', seat, hexId, stepId });
          }
        }
      }
      break;
    }

    case 'steal': {
      if (seat === state.activeSeat) {
        for (const victimSeat of state.stealCandidates) {
          actions.push({ type: 'STEAL', seat, victimSeat, stepId });
        }
      }
      break;
    }

    case 'freeRoads': {
      if (seat === state.activeSeat && state.players[seat]!.piecesLeft.roads >= 1) {
        for (const edgeId of getLegalRoadEdges(state, seat)) {
          actions.push({ type: 'PLACE_ROAD', seat, edgeId, stepId });
        }
      }
      break;
    }

    case 'main': {
      if (seat === state.activeSeat) {
        addBuildAndBuyActions(state, seat, actions);
        addBankTradeActions(state, seat, actions);
        addPlayableDevActions(state, seat, actions);

        if (totalResources(state.players[seat]!.resources) > 0) {
          canProposeTrade = true;
        }

        if (state.currentTrade) {
          const offer = state.currentTrade;
          actions.push({
            type: 'CANCEL_TRADE',
            seat,
            offerId: offer.id,
            stepId,
          });
          for (const partnerSeat of offer.toSeats) {
            if (validateConfirmTrade(state, seat, offer.id, partnerSeat) === null) {
              actions.push({
                type: 'CONFIRM_TRADE',
                seat,
                offerId: offer.id,
                partnerSeat,
                stepId,
              });
            }
          }
        }

        actions.push({ type: 'END_TURN', seat, stepId });
      } else if (
        state.currentTrade &&
        state.currentTrade.toSeats.includes(seat)
      ) {
        const offer = state.currentTrade;
        const currentResp = offer.responses[seat];
        if (
          currentResp !== 'accepted' &&
          validateRespondTrade(state, seat, offer.id, 'accept') === null
        ) {
          actions.push({
            type: 'RESPOND_TRADE',
            seat,
            offerId: offer.id,
            response: 'accept',
          });
        }
        if (currentResp !== 'declined') {
          actions.push({
            type: 'RESPOND_TRADE',
            seat,
            offerId: offer.id,
            response: 'decline',
          });
        }
        if (totalResources(state.players[seat]!.resources) > 0) {
          canCounterOfferId = offer.id;
        }
      }
      break;
    }

    case 'pairedAction': {
      if (seat === state.activeSeat) {
        addBuildAndBuyActions(state, seat, actions);
        addBankTradeActions(state, seat, actions);
        addPlayableDevActions(state, seat, actions);
        actions.push({ type: 'END_PAIRED_ACTION', seat, stepId });
      }
      break;
    }

    case 'specialBuild': {
      if (seat === state.activeSeat) {
        addBuildAndBuyActions(state, seat, actions);
        actions.push({ type: 'END_SPECIAL_BUILD', seat, stepId });
      }
      break;
    }
  }

  const result: LegalActionsResult = {
    actions,
    ...(mustDiscard !== undefined ? { mustDiscard } : {}),
    ...(canProposeTrade ? { canProposeTrade } : {}),
    ...(canCounterOfferId !== undefined ? { canCounterOfferId } : {}),
  };
  return result;
}

export function sampleRandomDiscard(
  hand: Readonly<ResourceMap>,
  required: number,
  seed: number,
): { cards: ResourceMap; nextSeed: number } {
  const pool: Resource[] = [];
  for (const res of RESOURCES) {
    for (let i = 0; i < hand[res]; i++) {
      pool.push(res);
    }
  }
  const cards = emptyResources();
  let currentSeed = seed;
  for (let i = 0; i < required; i++) {
    const pick = nextInt(currentSeed, pool.length);
    currentSeed = pick.nextSeed;
    const chosen = pool.splice(pick.value, 1)[0]!;
    cards[chosen] += 1;
  }
  return { cards, nextSeed: currentSeed };
}

/**
 * Pure deterministic fallback action for a server phase timer.
 * Returns null if `seat` has no required action in the current phase.
 */
export function defaultActionFor(
  state: GameState,
  seat: number,
): GameAction | null {
  if (seat < 0 || seat >= state.config.seats) return null;
  const derivedSeed = (state.rngSeed ^ Math.imul(seat + 1, 0x9e3779b1)) | 0;
  const stepId = state.stepId;

  switch (state.phase) {
    case 'lobby':
    case 'gameOver':
      return null;

    case 'setupSettlement': {
      if (seat !== state.activeSeat) return null;
      const corners = getLegalSettlementCorners(state, seat, false);
      if (corners.length === 0) return null;
      const pick = nextInt(derivedSeed, corners.length);
      return {
        type: 'PLACE_SETTLEMENT',
        seat,
        cornerId: corners[pick.value]!,
        stepId,
      };
    }

    case 'setupRoad': {
      if (seat !== state.activeSeat || state.lastSetupCornerId === null) {
        return null;
      }
      const edges = state.board.topology.cornerEdges[state.lastSetupCornerId]!.filter(
        (e) => state.roads[e] === undefined,
      );
      if (edges.length === 0) return null;
      const pick = nextInt(derivedSeed, edges.length);
      return { type: 'PLACE_ROAD', seat, edgeId: edges[pick.value]!, stepId };
    }

    case 'beforeRoll': {
      if (seat !== state.activeSeat) return null;
      return { type: 'ROLL_DICE', seat, stepId };
    }

    case 'discard': {
      const req = state.pendingDiscards[seat];
      if (req === undefined) return null;
      const { cards } = sampleRandomDiscard(
        state.players[seat]!.resources,
        req,
        derivedSeed,
      );
      return { type: 'DISCARD', seat, cards, stepId };
    }

    case 'moveRobber': {
      if (seat !== state.activeSeat) return null;
      const hexes = state.board.topology.hexIds.filter(
        (h) => h !== state.robberHexId,
      );
      const pick = nextInt(derivedSeed, hexes.length);
      return { type: 'MOVE_ROBBER', seat, hexId: hexes[pick.value]!, stepId };
    }

    case 'steal': {
      if (seat !== state.activeSeat || state.stealCandidates.length === 0) {
        return null;
      }
      const pick = nextInt(derivedSeed, state.stealCandidates.length);
      return {
        type: 'STEAL',
        seat,
        victimSeat: state.stealCandidates[pick.value]!,
        stepId,
      };
    }

    case 'main': {
      if (seat !== state.activeSeat) return null;
      return { type: 'END_TURN', seat, stepId };
    }

    case 'freeRoads': {
      if (seat !== state.activeSeat) return null;
      const edges = getLegalRoadEdges(state, seat);
      if (edges.length === 0) return null;
      const pick = nextInt(derivedSeed, edges.length);
      return { type: 'PLACE_ROAD', seat, edgeId: edges[pick.value]!, stepId };
    }

    case 'pairedAction': {
      if (seat !== state.activeSeat) return null;
      return { type: 'END_PAIRED_ACTION', seat, stepId };
    }

    case 'specialBuild': {
      if (seat !== state.activeSeat) return null;
      return { type: 'END_SPECIAL_BUILD', seat, stepId };
    }
  }
}
