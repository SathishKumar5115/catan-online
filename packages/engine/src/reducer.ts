import {
  ActionSchema,
  type ApplyActionResult,
  type GameAction,
  type GameEventPayload,
  type GameState,
} from '@catan/shared';
import {
  handlePlayKnight,
  handlePlayMonopoly,
  handlePlayRoadBuilding,
  handlePlayYearOfPlenty,
} from './devcards.js';
import { validateAction } from './legal.js';
import {
  handleSetupRoad,
  handleSetupSettlement,
  handleStartGame,
} from './setup.js';
import {
  handleBankTrade,
  handleCancelTrade,
  handleConfirmTrade,
  handleProposeTrade,
  handleRespondTrade,
} from './trade.js';
import {
  handleBuildRoad,
  handleBuildSettlement,
  handleBuyDevCard,
  handleDiscard,
  handleEndPairedAction,
  handleEndSpecialBuild,
  handleEndTurn,
  handleFlagSpecialBuild,
  handleMoveRobber,
  handleRollDice,
  handleSteal,
  handleUpgradeCity,
} from './turn.js';

export function applyAction(
  state: GameState,
  rawAction: GameAction,
): ApplyActionResult<GameState, GameEventPayload> {
  const err = validateAction(state, rawAction);
  if (err !== null) {
    return { ok: false, error: err };
  }

  // Re-parse to apply schema defaults (e.g., askWildcard = 0).
  const action = ActionSchema.parse(rawAction);

  let res: { state: GameState; events: GameEventPayload[] };
  switch (action.type) {
    case 'START_GAME':
      res = handleStartGame(state);
      break;
    case 'PLACE_SETTLEMENT':
      res =
        state.phase === 'setupSettlement'
          ? handleSetupSettlement(state, action.seat, action.cornerId)
          : handleBuildSettlement(state, action.seat, action.cornerId);
      break;
    case 'PLACE_ROAD':
      res =
        state.phase === 'setupRoad'
          ? handleSetupRoad(state, action.seat, action.edgeId)
          : handleBuildRoad(state, action.seat, action.edgeId);
      break;
    case 'UPGRADE_CITY':
      res = handleUpgradeCity(state, action.seat, action.cornerId);
      break;
    case 'BUY_DEV_CARD':
      res = handleBuyDevCard(state, action.seat);
      break;
    case 'ROLL_DICE':
      res = handleRollDice(state, action.seat);
      break;
    case 'DISCARD':
      res = handleDiscard(state, action.seat, action.cards);
      break;
    case 'MOVE_ROBBER':
      res = handleMoveRobber(state, action.seat, action.hexId);
      break;
    case 'STEAL':
      res = handleSteal(state, action.seat, action.victimSeat);
      break;
    case 'PLAY_KNIGHT':
      res = handlePlayKnight(state, action.seat);
      break;
    case 'PLAY_ROAD_BUILDING':
      res = handlePlayRoadBuilding(state, action.seat);
      break;
    case 'PLAY_YEAR_OF_PLENTY':
      res = handlePlayYearOfPlenty(state, action.seat, action.resources);
      break;
    case 'PLAY_MONOPOLY':
      res = handlePlayMonopoly(state, action.seat, action.resource);
      break;
    case 'BANK_TRADE':
      res = handleBankTrade(state, action.seat, action.give, action.receive);
      break;
    case 'PROPOSE_TRADE':
      res = handleProposeTrade(
        state,
        action.seat,
        action.give,
        action.ask,
        action.askWildcard,
        action.toSeats,
      );
      break;
    case 'RESPOND_TRADE':
      res = handleRespondTrade(
        state,
        action.seat,
        action.offerId,
        action.response,
      );
      break;
    case 'CONFIRM_TRADE':
      res = handleConfirmTrade(
        state,
        action.seat,
        action.offerId,
        action.partnerSeat,
      );
      break;
    case 'CANCEL_TRADE':
      res = handleCancelTrade(state, action.seat, action.offerId);
      break;
    case 'END_TURN':
      res = handleEndTurn(state, action.seat);
      break;
    case 'END_PAIRED_ACTION':
      res = handleEndPairedAction(state, action.seat);
      break;
    case 'FLAG_SPECIAL_BUILD':
      res = handleFlagSpecialBuild(state, action.seat, true);
      break;
    case 'UNFLAG_SPECIAL_BUILD':
      res = handleFlagSpecialBuild(state, action.seat, false);
      break;
    case 'END_SPECIAL_BUILD':
      res = handleEndSpecialBuild(state, action.seat);
      break;
  }

  return { ok: true, state: res.state, events: res.events };
}
