import {
  addResources,
  cloneResources,
  hasResources,
  subResources,
  type GameEventPayload,
  type GameState,
  type Resource,
  type ResourceMap,
  type TradeOffer,
  type TradeResponse,
  type TradeResponseInput,
} from '@catan/shared';
import {
  appendLogEvents,
  getPlayerBestBankRate,
  hasNonZeroResources,
  hasOverlapResources,
  recordResourcesGained,
  revalidateCurrentTrade,
  singleResourceMap,
  updatePlayer,
} from './helpers.js';

export function validateBankTrade(
  state: GameState,
  seat: number,
  give: Resource,
  receive: Resource,
): string | null {
  if (state.phase !== 'main' && state.phase !== 'pairedAction') {
    return 'Bank trade is only allowed during main or pairedAction phase';
  }
  if (seat !== state.activeSeat) return 'Not your turn';
  if (give === receive) return 'Cannot trade a resource for itself';
  if (state.bank[receive] < 1) return 'Bank lacks requested resource';
  const rate = getPlayerBestBankRate(state, seat, give);
  if (state.players[seat]!.resources[give] < rate) {
    return `Need ${rate} ${give} for bank trade`;
  }
  return null;
}

export function handleBankTrade(
  state: GameState,
  seat: number,
  give: Resource,
  receive: Resource,
): { state: GameState; events: GameEventPayload[] } {
  const rate = getPlayerBestBankRate(state, seat, give);
  const giveMap = singleResourceMap(give, rate);
  const receiveMap = singleResourceMap(receive, 1);

  let nextState: GameState = {
    ...state,
    bank: subResources(addResources(state.bank, giveMap), receiveMap),
    stepId: state.stepId + 1,
  };
  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: addResources(subResources(p.resources, giveMap), receiveMap),
  }));
  nextState = recordResourcesGained(nextState, seat, 'bankTrade', receiveMap);
  nextState = revalidateCurrentTrade(nextState);

  const events: GameEventPayload[] = [
    { type: 'bankTrade', seat, give, giveCount: rate, receive },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validateProposeTrade(
  state: GameState,
  seat: number,
  give: ResourceMap,
  ask: ResourceMap,
  askWildcard: number,
  toSeats?: readonly number[],
): string | null {
  if (state.phase !== 'main') {
    return 'Player trades are only allowed in main phase';
  }
  if (seat !== state.activeSeat) return 'Only the active player may propose trades';
  if (!hasNonZeroResources(give)) return 'Trade give side cannot be empty';
  if (!hasNonZeroResources(ask) && askWildcard <= 0) {
    return 'Trade ask side cannot be empty';
  }
  if (hasOverlapResources(give, ask)) {
    return 'Like-for-like trades are not allowed';
  }
  if (!hasResources(state.players[seat]!.resources, give)) {
    return 'Proposer lacks offered resources';
  }
  if (toSeats !== undefined) {
    if (toSeats.length === 0) return 'Target seat list cannot be empty';
    const seen = new Set<number>();
    for (const s of toSeats) {
      if (s < 0 || s >= state.config.seats || s === seat || seen.has(s)) {
        return 'Invalid target seat in trade offer';
      }
      seen.add(s);
    }
  }
  return null;
}

export function handleProposeTrade(
  state: GameState,
  seat: number,
  give: ResourceMap,
  ask: ResourceMap,
  askWildcard: number,
  toSeats?: readonly number[],
): { state: GameState; events: GameEventPayload[] } {
  const targets =
    toSeats !== undefined
      ? [...toSeats]
      : state.players.map((p) => p.seat).filter((s) => s !== seat);

  const responses: Record<number, TradeResponse> = {};
  for (const t of targets) {
    responses[t] = 'pending';
  }

  const offerId = `t${state.nextOfferSeq}`;
  const offer: TradeOffer = {
    id: offerId,
    fromSeat: seat,
    toSeats: targets,
    give: cloneResources(give),
    ask: cloneResources(ask),
    askWildcard,
    responses,
  };

  const nextState: GameState = {
    ...state,
    currentTrade: offer,
    nextOfferSeq: state.nextOfferSeq + 1,
    stepId: state.stepId + 1,
  };

  const events: GameEventPayload[] = [
    {
      type: 'tradeProposed',
      offerId,
      fromSeat: seat,
      toSeats: targets,
      give: offer.give,
      ask: offer.ask,
      askWildcard,
    },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validateRespondTrade(
  state: GameState,
  seat: number,
  offerId: string,
  response: TradeResponseInput,
): string | null {
  if (state.phase !== 'main') return 'No active trade outside main phase';
  const offer = state.currentTrade;
  if (!offer || offer.id !== offerId) return 'Trade offer is not active';
  if (!offer.toSeats.includes(seat)) return 'Seat is not a target of this offer';

  if (response === 'accept') {
    if (offer.askWildcard > 0) {
      return 'Wildcard offers cannot be accepted directly; counter with specific cards';
    }
    if (!hasResources(state.players[seat]!.resources, offer.ask)) {
      return 'Insufficient resources to accept trade';
    }
    return null;
  }

  if (response === 'decline') {
    return null;
  }

  const { give, ask } = response.counter;
  if (!hasNonZeroResources(give)) return 'Counter give side cannot be empty';
  if (!hasNonZeroResources(ask)) return 'Counter ask side cannot be empty';
  if (hasOverlapResources(give, ask)) {
    return 'Like-for-like counteroffers are not allowed';
  }
  if (!hasResources(state.players[seat]!.resources, give)) {
    return 'Responder lacks resources for counteroffer';
  }
  return null;
}

export function handleRespondTrade(
  state: GameState,
  seat: number,
  offerId: string,
  response: TradeResponseInput,
): { state: GameState; events: GameEventPayload[] } {
  const offer = state.currentTrade!;
  let stored: TradeResponse;
  if (response === 'accept') {
    stored = 'accepted';
  } else if (response === 'decline') {
    stored = 'declined';
  } else {
    stored = {
      counter: {
        give: cloneResources(response.counter.give),
        ask: cloneResources(response.counter.ask),
      },
    };
  }

  // Trade responses do NOT bump stepId and never wipe other players' responses.
  const nextOffer: TradeOffer = {
    ...offer,
    responses: {
      ...offer.responses,
      [seat]: stored,
    },
  };

  const nextState: GameState = {
    ...state,
    currentTrade: nextOffer,
  };

  const events: GameEventPayload[] = [
    { type: 'tradeResponded', offerId, seat, response: stored },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validateConfirmTrade(
  state: GameState,
  seat: number,
  offerId: string,
  partnerSeat: number,
): string | null {
  if (state.phase !== 'main') return 'Not in main phase';
  if (seat !== state.activeSeat) return 'Only the active player may confirm a trade';
  const offer = state.currentTrade;
  if (!offer || offer.id !== offerId) return 'Trade offer is not active';
  if (!offer.toSeats.includes(partnerSeat)) return 'Invalid trade partner';

  const resp = offer.responses[partnerSeat];
  if (resp === 'accepted') {
    if (offer.askWildcard > 0) return 'Cannot confirm wildcard offer';
    if (!hasResources(state.players[seat]!.resources, offer.give)) {
      return 'Active player lacks resources to complete trade';
    }
    if (!hasResources(state.players[partnerSeat]!.resources, offer.ask)) {
      return 'Partner lacks resources to complete trade';
    }
    return null;
  }

  if (typeof resp === 'object' && resp !== null && 'counter' in resp) {
    if (!hasResources(state.players[seat]!.resources, resp.counter.ask)) {
      return 'Active player lacks resources for counteroffer';
    }
    if (!hasResources(state.players[partnerSeat]!.resources, resp.counter.give)) {
      return 'Partner lacks resources for counteroffer';
    }
    return null;
  }

  return 'Partner has not accepted or countered';
}

export function handleConfirmTrade(
  state: GameState,
  seat: number,
  offerId: string,
  partnerSeat: number,
): { state: GameState; events: GameEventPayload[] } {
  const offer = state.currentTrade!;
  const resp = offer.responses[partnerSeat]!;

  let fromGave: ResourceMap;
  let partnerGave: ResourceMap;
  if (resp === 'accepted') {
    fromGave = offer.give;
    partnerGave = offer.ask;
  } else {
    const counter = (resp as { readonly counter: { readonly give: ResourceMap; readonly ask: ResourceMap } }).counter;
    fromGave = counter.ask;
    partnerGave = counter.give;
  }

  let nextState: GameState = {
    ...state,
    currentTrade: null,
    stepId: state.stepId + 1,
  };

  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: addResources(subResources(p.resources, fromGave), partnerGave),
  }));
  nextState = updatePlayer(nextState, partnerSeat, (p) => ({
    ...p,
    resources: addResources(subResources(p.resources, partnerGave), fromGave),
  }));

  nextState = recordResourcesGained(nextState, seat, 'playerTrade', partnerGave);
  nextState = recordResourcesGained(nextState, partnerSeat, 'playerTrade', fromGave);

  const events: GameEventPayload[] = [
    {
      type: 'tradeCompleted',
      offerId,
      fromSeat: seat,
      partnerSeat,
      fromGave,
      partnerGave,
    },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validateCancelTrade(
  state: GameState,
  seat: number,
  offerId: string,
): string | null {
  if (state.phase !== 'main') return 'Not in main phase';
  if (seat !== state.activeSeat) return 'Only the active player may cancel a trade';
  if (!state.currentTrade || state.currentTrade.id !== offerId) {
    return 'Trade offer is not active';
  }
  return null;
}

export function handleCancelTrade(
  state: GameState,
  seat: number,
  offerId: string,
): { state: GameState; events: GameEventPayload[] } {
  const nextState: GameState = {
    ...state,
    currentTrade: null,
    stepId: state.stepId + 1,
  };
  const events: GameEventPayload[] = [
    { type: 'tradeCancelled', offerId, fromSeat: seat },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}
