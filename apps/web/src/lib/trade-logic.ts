import {
  RESOURCES,
  totalResources,
  type Building,
  type GameAction,
  type HarborType,
  type Resource,
  type ResourceMap,
} from '@catan/shared';

export type BankRates = Readonly<Record<Resource, 2 | 3 | 4>>;

/**
 * Computes the viewer's best bank trade rate per resource from their buildings
 * on coastal harbor corners (2:1 specific, 3:1 generic, 4:1 default).
 */
export function computeBankRates(
  buildings: Readonly<Record<string, Building>>,
  cornerHarbors: Readonly<Record<string, HarborType>>,
  seat: number,
): BankRates {
  let hasGeneric = false;
  const specific = new Set<Resource>();

  for (const [cornerId, b] of Object.entries(buildings)) {
    if (b.seat !== seat) continue;
    const h = cornerHarbors[cornerId];
    if (!h) continue;
    if (h === 'generic') {
      hasGeneric = true;
    } else {
      specific.add(h);
    }
  }

  const rates = {} as Record<Resource, 2 | 3 | 4>;
  for (const res of RESOURCES) {
    if (specific.has(res)) {
      rates[res] = 2;
    } else if (hasGeneric) {
      rates[res] = 3;
    } else {
      rates[res] = 4;
    }
  }
  return rates;
}

/**
 * Checks if the composer's current give/ask selection matches a legal `BANK_TRADE` action
 * (exactly one resource given at the player's bank rate, exactly one different resource asked,
 * no wildcard ask, and present in `legalActions`).
 */
export function findMatchingBankTrade(
  give: Readonly<ResourceMap>,
  ask: Readonly<ResourceMap>,
  askWildcard: number,
  rates: BankRates,
  legalActions: readonly GameAction[],
): Extract<GameAction, { type: 'BANK_TRADE' }> | null {
  if (askWildcard > 0) return null;

  const giveEntries = RESOURCES.filter((r) => give[r] > 0);
  const askEntries = RESOURCES.filter((r) => ask[r] > 0);
  if (giveEntries.length !== 1 || askEntries.length !== 1) return null;

  const giveRes = giveEntries[0]!;
  const askRes = askEntries[0]!;
  if (giveRes === askRes) return null;
  if (give[giveRes] !== rates[giveRes]) return null;
  if (ask[askRes] !== 1) return null;

  const match = legalActions.find(
    (a): a is Extract<GameAction, { type: 'BANK_TRADE' }> =>
      a.type === 'BANK_TRADE' && a.give === giveRes && a.receive === askRes,
  );
  return match ?? null;
}

export interface TradeValidity {
  readonly ok: boolean;
  readonly reason: string | null;
}

/**
 * Validates a player-to-player trade offer (or counter-offer when `allowWildcard` is false)
 * against the official rules: both sides non-empty, no like-for-like overlap,
 * and `give` affordable from the player's hand.
 */
export function validatePlayerTradeSelection(
  give: Readonly<ResourceMap>,
  ask: Readonly<ResourceMap>,
  askWildcard: number,
  hand: Readonly<ResourceMap>,
  options: { allowWildcard?: boolean } = {},
): TradeValidity {
  const allowWildcard = options.allowWildcard ?? true;
  if (!allowWildcard && askWildcard > 0) {
    return { ok: false, reason: 'Counter-offers must request specific cards.' };
  }

  const giveTotal = totalResources(give);
  const askTotal = totalResources(ask) + (allowWildcard ? askWildcard : 0);

  if (giveTotal <= 0) {
    return { ok: false, reason: 'Choose at least 1 card to give.' };
  }
  if (askTotal <= 0) {
    return { ok: false, reason: 'Choose at least 1 card to receive.' };
  }

  for (const res of RESOURCES) {
    if (give[res] > hand[res]) {
      return { ok: false, reason: `Not enough ${res} in hand.` };
    }
    if (give[res] > 0 && ask[res] > 0) {
      return {
        ok: false,
        reason: `Cannot both give and ask for ${res}.`,
      };
    }
  }

  return { ok: true, reason: null };
}

export interface DiscardValidity {
  readonly selectedTotal: number;
  readonly remaining: number;
  readonly canConfirm: boolean;
}

/**
 * Validates the discard sheet selection: exact count required and never exceeding hand.
 */
export function validateDiscardSelection(
  selected: Readonly<ResourceMap>,
  hand: Readonly<ResourceMap>,
  mustDiscard: number,
): DiscardValidity {
  let selectedTotal = 0;
  let validCounts = true;
  for (const res of RESOURCES) {
    const n = selected[res];
    if (n < 0 || n > hand[res]) {
      validCounts = false;
    }
    selectedTotal += n;
  }
  return {
    selectedTotal,
    remaining: mustDiscard - selectedTotal,
    canConfirm: validCounts && selectedTotal === mustDiscard && mustDiscard > 0,
  };
}
