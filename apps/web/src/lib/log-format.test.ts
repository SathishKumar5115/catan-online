import { describe, expect, it } from 'vitest';
import { emptyResources, type PublicGameEventPayload, type PublicLogEntry } from '@catan/shared';
import { formatLogEntry, type SeatLookupEntry } from './log-format.js';

const SEATS = new Map<number, SeatLookupEntry>([
  [0, { seat: 0, name: 'Ravi', color: 'red' }],
  [1, { seat: 1, name: 'Meena', color: 'blue' }],
  [2, { seat: 2, name: 'Kiran', color: 'orange' }],
]);

function makeEntry(id: number, payload: PublicGameEventPayload): PublicLogEntry {
  return { id, turn: 3, payload };
}

describe('log formatter covers every PublicGameEventPayload type', () => {
  const res = (patch: Partial<ReturnType<typeof emptyResources>>) => ({
    ...emptyResources(),
    ...patch,
  });

  const allPayloads: PublicGameEventPayload[] = [
    { type: 'gameStarted', layout: 'base', seats: 3 },
    { type: 'setupSettlement', seat: 0, cornerId: '0,-2', resources: res({ lumber: 1, wool: 1 }) },
    { type: 'setupRoad', seat: 0, edgeId: '0,-2|1,-1' },
    { type: 'diceRolled', seat: 0, die1: 5, die2: 3, total: 8 },
    {
      type: 'production',
      payouts: { 0: res({ wool: 2, grain: 1 }), 1: res({ ore: 1 }) },
      shortages: ['brick'],
    },
    { type: 'discarded', seat: 1, cards: res({ lumber: 2, brick: 2 }) },
    { type: 'robberMoved', seat: 0, hexId: 'h4' },
    { type: 'steal', thief: 0, victim: 1, resource: 'ore' },
    { type: 'steal', thief: 0, victim: 1, resource: null },
    { type: 'builtRoad', seat: 0, edgeId: 'a|b', free: false },
    { type: 'builtRoad', seat: 0, edgeId: 'b|c', free: true },
    { type: 'builtSettlement', seat: 1, cornerId: '1,1' },
    { type: 'upgradedCity', seat: 1, cornerId: '1,1' },
    { type: 'boughtDevCard', seat: 2 },
    { type: 'playedKnight', seat: 2, knightsPlayed: 3 },
    { type: 'playedRoadBuilding', seat: 0 },
    { type: 'playedYearOfPlenty', seat: 0, resources: ['grain', 'ore'] },
    { type: 'playedMonopoly', seat: 1, resource: 'wool', takenBySeat: { 0: 2, 2: 1 }, totalTaken: 3 },
    { type: 'bankTrade', seat: 0, give: 'lumber', giveCount: 3, receive: 'ore' },
    { type: 'tradeProposed', offerId: 'o1', fromSeat: 0, toSeats: [1, 2], give: res({ brick: 1 }), ask: res({ grain: 1 }), askWildcard: 0 },
    { type: 'tradeResponded', offerId: 'o1', seat: 1, response: 'accepted' },
    { type: 'tradeResponded', offerId: 'o1', seat: 2, response: 'declined' },
    { type: 'tradeResponded', offerId: 'o1', seat: 1, response: { counter: { give: res({ grain: 1 }), ask: res({ brick: 2 }) } } },
    { type: 'tradeCompleted', offerId: 'o1', fromSeat: 0, partnerSeat: 1, fromGave: res({ brick: 1 }), partnerGave: res({ grain: 1 }) },
    { type: 'tradeCancelled', offerId: 'o1', fromSeat: 0 },
    { type: 'longestRoadChanged', holder: 0, length: 5 },
    { type: 'longestRoadChanged', holder: null, length: 0 },
    { type: 'largestArmyChanged', holder: 2, length: 3 },
    { type: 'largestArmyChanged', holder: null, length: 0 },
    { type: 'turnEnded', seat: 0 },
    { type: 'pairedActionStarted', seat: 1 },
    { type: 'pairedActionEnded', seat: 1 },
    { type: 'specialBuildStarted', seat: 2 },
    { type: 'specialBuildEnded', seat: 2 },
    { type: 'gameOver', winner: 0, points: { 0: 10, 1: 7, 2: 6 } },
  ];

  it('formats every payload type into readable non-empty lines', () => {
    allPayloads.forEach((payload, i) => {
      const lines = formatLogEntry(makeEntry(i + 1, payload), SEATS, 1);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.text.length).toBeGreaterThan(0);
      }
    });
  });

  it('emits one line per receiving player plus a shortage line on production', () => {
    const lines = formatLogEntry(
      makeEntry(10, {
        type: 'production',
        payouts: { 0: res({ wool: 2, grain: 1 }), 1: res({ ore: 1 }) },
        shortages: ['brick'],
      }),
      SEATS,
      0,
    );
    expect(lines).toHaveLength(3);
    expect(lines[0]!.text).toContain('Ravi got 2 wool, 1 grain');
    expect(lines[1]!.text).toContain('Meena got 1 ore');
    expect(lines[2]!.text).toContain('Bank shortage: no brick paid');
  });

  it('handles steal visibility: shows resource when known, card-back icon when hidden', () => {
    const visibleToVictim = formatLogEntry(
      makeEntry(11, { type: 'steal', thief: 0, victim: 1, resource: 'ore' }),
      SEATS,
      1,
    );
    expect(visibleToVictim[0]!.text).toBe('Ravi stole 1 ore from you.');
    expect(visibleToVictim[0]!.chips).toEqual([{ resource: 'ore', count: 1 }]);
    expect(visibleToVictim[0]!.hiddenCardIcon).toBeUndefined();

    const hiddenToThirdParty = formatLogEntry(
      makeEntry(12, { type: 'steal', thief: 0, victim: 1, resource: null }),
      SEATS,
      2,
    );
    expect(hiddenToThirdParty[0]!.text).toBe('Ravi stole a card from Meena.');
    expect(hiddenToThirdParty[0]!.hiddenCardIcon).toBe(true);
    expect(hiddenToThirdParty[0]!.chips).toBeUndefined();
  });
});
