import {
  addResources,
  emptyResources,
  hasResources,
  subResources,
  totalResources,
  type DevCardType,
  type GameEventPayload,
  type GameState,
  type Resource,
  type ReturnPhase,
} from '@catan/shared';
import { updateLargestArmy } from './awards.js';
import {
  appendLogEvents,
  getLegalRoadEdges,
  recordResourcesGained,
  singleResourceMap,
  updatePlayer,
} from './helpers.js';
import { checkVictoryForSeat, syncAllPlayerPoints } from './victory.js';

function isDevPlayPhase(phase: GameState['phase']): phase is ReturnPhase {
  return phase === 'beforeRoll' || phase === 'main' || phase === 'pairedAction';
}

function findPlayableCardIndex(
  state: GameState,
  seat: number,
  type: Exclude<DevCardType, 'victoryPoint'>,
): number {
  const cards = state.players[seat]!.devCards;
  return cards.findIndex(
    (c) => c.type === type && c.boughtEpoch < state.actionEpoch,
  );
}

function validateBaseDevPlay(
  state: GameState,
  seat: number,
  type: Exclude<DevCardType, 'victoryPoint'>,
): string | null {
  if (!isDevPlayPhase(state.phase)) {
    return 'Cannot play a development card in this phase';
  }
  if (seat !== state.activeSeat) return 'Not your turn';
  if (state.devCardPlayedThisEpoch) {
    return 'Already played a development card this turn';
  }
  if (findPlayableCardIndex(state, seat, type) === -1) {
    return `No playable ${type} card available`;
  }
  return null;
}

function consumeDevCard(
  state: GameState,
  seat: number,
  type: Exclude<DevCardType, 'victoryPoint'>,
): GameState {
  const idx = findPlayableCardIndex(state, seat, type);
  return updatePlayer(
    {
      ...state,
      devCardPlayedThisEpoch: true,
      stepId: state.stepId + 1,
    },
    seat,
    (p) => ({
      ...p,
      devCards: [...p.devCards.slice(0, idx), ...p.devCards.slice(idx + 1)],
    }),
  );
}

export function validatePlayKnight(state: GameState, seat: number): string | null {
  return validateBaseDevPlay(state, seat, 'knight');
}

export function handlePlayKnight(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  const returnPhase = state.phase as ReturnPhase;
  let nextState = consumeDevCard(state, seat, 'knight');
  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    knightsPlayed: p.knightsPlayed + 1,
  }));

  const knightsPlayed = nextState.players[seat]!.knightsPlayed;
  const events: GameEventPayload[] = [
    { type: 'playedKnight', seat, knightsPlayed },
  ];

  const army = updateLargestArmy(nextState, seat);
  nextState = army.state;
  events.push(...army.events);
  nextState = syncAllPlayerPoints(nextState);

  const victory = checkVictoryForSeat(nextState, seat);
  if (victory.won) {
    events.push(...victory.events);
    const logged = appendLogEvents(victory.state, events);
    return { state: logged.state, events };
  }

  nextState = {
    ...victory.state,
    phase: 'moveRobber',
    activeSeat: seat,
    robberReturnPhase: returnPhase,
  };

  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validatePlayRoadBuilding(
  state: GameState,
  seat: number,
): string | null {
  const baseErr = validateBaseDevPlay(state, seat, 'roadBuilding');
  if (baseErr) return baseErr;
  if (state.players[seat]!.piecesLeft.roads < 1) {
    return 'No roads left in supply';
  }
  if (getLegalRoadEdges(state, seat).length === 0) {
    return 'No legal road placement available';
  }
  return null;
}

export function handlePlayRoadBuilding(
  state: GameState,
  seat: number,
): { state: GameState; events: GameEventPayload[] } {
  const returnPhase = state.phase as ReturnPhase;
  let nextState = consumeDevCard(state, seat, 'roadBuilding');
  const maxFree = Math.min(2, nextState.players[seat]!.piecesLeft.roads);

  nextState = {
    ...nextState,
    phase: 'freeRoads',
    activeSeat: seat,
    freeRoadsRemaining: maxFree,
    freeRoadsReturnPhase: returnPhase,
  };

  const events: GameEventPayload[] = [{ type: 'playedRoadBuilding', seat }];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validatePlayYearOfPlenty(
  state: GameState,
  seat: number,
  resources: readonly Resource[],
): string | null {
  const baseErr = validateBaseDevPlay(state, seat, 'yearOfPlenty');
  if (baseErr) return baseErr;
  const bankTotal = totalResources(state.bank);
  if (bankTotal === 0) {
    return 'Bank is empty; cannot play Year of Plenty';
  }
  const required = Math.min(2, bankTotal);
  if (resources.length !== required) {
    return `Year of Plenty must take exactly ${required} card(s)`;
  }
  const delta = emptyResources();
  for (const res of resources) {
    delta[res] += 1;
  }
  if (!hasResources(state.bank, delta)) {
    return 'Bank lacks requested Year of Plenty resources';
  }
  return null;
}

export function handlePlayYearOfPlenty(
  state: GameState,
  seat: number,
  resources: readonly Resource[],
): { state: GameState; events: GameEventPayload[] } {
  const delta = emptyResources();
  for (const res of resources) {
    delta[res] += 1;
  }

  let nextState = consumeDevCard(state, seat, 'yearOfPlenty');
  nextState = {
    ...nextState,
    bank: subResources(nextState.bank, delta),
  };
  nextState = updatePlayer(nextState, seat, (p) => ({
    ...p,
    resources: addResources(p.resources, delta),
  }));
  nextState = recordResourcesGained(nextState, seat, 'yearOfPlenty', delta);

  const events: GameEventPayload[] = [
    { type: 'playedYearOfPlenty', seat, resources: [...resources] },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}

export function validatePlayMonopoly(
  state: GameState,
  seat: number,
): string | null {
  return validateBaseDevPlay(state, seat, 'monopoly');
}

export function handlePlayMonopoly(
  state: GameState,
  seat: number,
  resource: Resource,
): { state: GameState; events: GameEventPayload[] } {
  let nextState = consumeDevCard(state, seat, 'monopoly');
  // Playing Monopoly closes any open trade offer since opponents' hands change.
  nextState = {
    ...nextState,
    currentTrade: null,
  };

  const takenBySeat: Record<number, number> = {};
  let totalTaken = 0;

  for (const p of nextState.players) {
    if (p.seat === seat) continue;
    const amt = p.resources[resource];
    if (amt > 0) {
      takenBySeat[p.seat] = amt;
      totalTaken += amt;
      const loss = singleResourceMap(resource, amt);
      nextState = updatePlayer(nextState, p.seat, (prev) => ({
        ...prev,
        resources: subResources(prev.resources, loss),
      }));
    }
  }

  if (totalTaken > 0) {
    const gain = singleResourceMap(resource, totalTaken);
    nextState = updatePlayer(nextState, seat, (prev) => ({
      ...prev,
      resources: addResources(prev.resources, gain),
    }));
    nextState = recordResourcesGained(nextState, seat, 'monopoly', gain);
  }

  const events: GameEventPayload[] = [
    {
      type: 'playedMonopoly',
      seat,
      resource,
      takenBySeat,
      totalTaken,
    },
  ];
  const logged = appendLogEvents(nextState, events);
  return { state: logged.state, events };
}
