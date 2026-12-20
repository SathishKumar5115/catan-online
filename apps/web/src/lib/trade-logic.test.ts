import { describe, expect, it } from 'vitest';
import { emptyResources, type Building, type GameAction, type HarborType } from '@catan/shared';
import {
  computeBankRates,
  findMatchingBankTrade,
  validateDiscardSelection,
  validatePlayerTradeSelection,
} from './trade-logic.js';

const res = (patch: Partial<ReturnType<typeof emptyResources>>) => ({
  ...emptyResources(),
  ...patch,
});

describe('trade composer bank rates & validity', () => {
  it('computes 4:1 default, 3:1 generic harbor, and 2:1 specific harbor rates', () => {
    const buildings: Record<string, Building> = {
      'c1': { seat: 0, kind: 'settlement' },
      'c2': { seat: 0, kind: 'city' },
      'c3': { seat: 1, kind: 'settlement' },
    };
    const cornerHarbors: Record<string, HarborType> = {
      c1: 'generic',
      c2: 'ore',
      c3: 'lumber',
    };

    expect(computeBankRates(buildings, cornerHarbors, 0)).toEqual({
      lumber: 3,
      brick: 3,
      wool: 3,
      grain: 3,
      ore: 2,
    });
    expect(computeBankRates(buildings, cornerHarbors, 1)).toEqual({
      lumber: 2,
      brick: 4,
      wool: 4,
      grain: 4,
      ore: 4,
    });
    expect(computeBankRates(buildings, cornerHarbors, 2)).toEqual({
      lumber: 4,
      brick: 4,
      wool: 4,
      grain: 4,
      ore: 4,
    });
  });

  it('matches exact BANK_TRADE legal action and rejects wildcard or wrong counts', () => {
    const rates = { lumber: 3, brick: 4, wool: 4, grain: 4, ore: 2 } as const;
    const legal: GameAction[] = [
      { type: 'BANK_TRADE', seat: 0, give: 'ore', receive: 'grain', stepId: 4 },
      { type: 'BANK_TRADE', seat: 0, give: 'lumber', receive: 'brick', stepId: 4 },
    ];

    expect(
      findMatchingBankTrade(res({ ore: 2 }), res({ grain: 1 }), 0, rates, legal),
    ).toEqual(legal[0]);

    // Wrong count (3 ore instead of 2)
    expect(
      findMatchingBankTrade(res({ ore: 3 }), res({ grain: 1 }), 0, rates, legal),
    ).toBeNull();

    // Wildcard ask cannot be bank-traded
    expect(
      findMatchingBankTrade(res({ ore: 2 }), res({}), 1, rates, legal),
    ).toBeNull();
  });

  it('validates player trade rules: non-empty, no like-for-like, affordable, wildcard allowed only on offers', () => {
    const hand = res({ lumber: 2, brick: 1, wool: 1 });

    expect(
      validatePlayerTradeSelection(res({ lumber: 1 }), res({ ore: 1 }), 0, hand),
    ).toEqual({ ok: true, reason: null });

    // Wildcard allowed on offer, forbidden on counter
    expect(
      validatePlayerTradeSelection(res({ lumber: 1 }), res({}), 1, hand, { allowWildcard: true }),
    ).toEqual({ ok: true, reason: null });
    expect(
      validatePlayerTradeSelection(res({ lumber: 1 }), res({}), 1, hand, { allowWildcard: false }).ok,
    ).toBe(false);

    // Like-for-like rejected
    expect(
      validatePlayerTradeSelection(res({ lumber: 1 }), res({ lumber: 1 }), 0, hand).ok,
    ).toBe(false);

    // Gift (empty ask) rejected
    expect(
      validatePlayerTradeSelection(res({ lumber: 1 }), res({}), 0, hand).ok,
    ).toBe(false);

    // Unaffordable give rejected
    expect(
      validatePlayerTradeSelection(res({ ore: 1 }), res({ grain: 1 }), 0, hand).ok,
    ).toBe(false);
  });

  it('enforces exact discard count and hand bounds', () => {
    const hand = res({ lumber: 3, brick: 2, wool: 2, grain: 2 }); // 9 cards -> must discard 4

    expect(validateDiscardSelection(res({ lumber: 2, brick: 1 }), hand, 4)).toEqual({
      selectedTotal: 3,
      remaining: 1,
      canConfirm: false,
    });
    expect(validateDiscardSelection(res({ lumber: 2, brick: 2 }), hand, 4)).toEqual({
      selectedTotal: 4,
      remaining: 0,
      canConfirm: true,
    });
    expect(validateDiscardSelection(res({ lumber: 4 }), hand, 4).canConfirm).toBe(false);
    expect(validateDiscardSelection(res({ lumber: 3, brick: 2 }), hand, 4).canConfirm).toBe(false);
  });
});
