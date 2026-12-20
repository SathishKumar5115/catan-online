import { useEffect, useState } from 'react';
import {
  emptyResources,
  RESOURCES,
  type LegalActionsResult,
  type PlayerView,
  type PublicRoomMember,
  type Resource,
  type ResourceMap,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { RESOURCE_META } from '../lib/theme.js';
import {
  computeBankRates,
  findMatchingBankTrade,
  validatePlayerTradeSelection,
} from '../lib/trade-logic.js';
import { ResourceCard } from './ResourceIcon.js';
import { SeatMark } from './SeatMark.js';

export interface TradeComposerInitial {
  readonly mode: 'offer' | 'counter';
  readonly counterOfferId?: string;
  readonly give?: ResourceMap;
  readonly ask?: ResourceMap;
  readonly askWildcard?: number;
}

interface TradeComposerProps {
  view: PlayerView;
  legal: LegalActionsResult | null;
  members: readonly PublicRoomMember[];
  manifest: ArtManifest | null;
  colorBlind: boolean;
  disabled: boolean;
  isPhone: boolean;
  initial: TradeComposerInitial;
  externalGiveBump: { resource: Resource; nonce: number } | null;
  onBankTrade: (give: Resource, receive: Resource) => void;
  onProposeTrade: (
    give: ResourceMap,
    ask: ResourceMap,
    askWildcard: number,
    toSeats?: number[],
  ) => void;
  onSendCounter: (
    offerId: string,
    give: ResourceMap,
    ask: ResourceMap,
  ) => void;
  onClose: () => void;
}

export function TradeComposer({
  view,
  legal,
  members,
  manifest,
  colorBlind,
  disabled,
  isPhone,
  initial,
  externalGiveBump,
  onBankTrade,
  onProposeTrade,
  onSendCounter,
  onClose,
}: TradeComposerProps) {
  const self = view.self;
  const hand = self?.resources ?? emptyResources();
  const seat = self?.seat ?? -1;

  const [give, setGive] = useState<ResourceMap>(() =>
    initial.give ? { ...initial.give } : emptyResources(),
  );
  const [ask, setAsk] = useState<ResourceMap>(() =>
    initial.ask ? { ...initial.ask } : emptyResources(),
  );
  const [askWildcard, setAskWildcard] = useState<number>(
    initial.mode === 'counter' ? 0 : (initial.askWildcard ?? 0),
  );
  const [selectedTargets, setSelectedTargets] = useState<number[] | null>(null);
  const [showRatesTooltip, setShowRatesTooltip] = useState(false);

  // Sync if hand-click outside composer adds a resource to Give
  useEffect(() => {
    if (!externalGiveBump) return;
    const res = externalGiveBump.resource;
    setGive((prev) => {
      if (prev[res] >= hand[res]) return prev;
      return { ...prev, [res]: prev[res] + 1 };
    });
  }, [externalGiveBump?.nonce]);

  const rates = computeBankRates(
    view.buildings,
    view.board.cornerHarbors,
    seat,
  );
  const matchingBank =
    initial.mode === 'offer' && legal
      ? findMatchingBankTrade(give, ask, askWildcard, rates, legal.actions)
      : null;

  const playerValidity = validatePlayerTradeSelection(
    give,
    ask,
    askWildcard,
    hand,
    { allowWildcard: initial.mode === 'offer' },
  );

  const canProposePlayers =
    initial.mode === 'offer' && Boolean(legal?.canProposeTrade);

  const opponents = members
    .filter((m) => m.seat !== null && m.seat !== seat)
    .sort((a, b) => a.seat! - b.seat!);

  const addGive = (res: Resource) => {
    setGive((prev) => {
      if (prev[res] >= hand[res]) return prev;
      return { ...prev, [res]: prev[res] + 1 };
    });
  };

  const removeGive = (res: Resource) => {
    setGive((prev) => ({ ...prev, [res]: Math.max(0, prev[res] - 1) }));
  };

  const addAsk = (res: Resource) => {
    setAsk((prev) => ({ ...prev, [res]: prev[res] + 1 }));
  };

  const removeAsk = (res: Resource) => {
    setAsk((prev) => ({ ...prev, [res]: Math.max(0, prev[res] - 1) }));
  };

  const toggleTargetSeat = (targetSeat: number) => {
    setSelectedTargets((prev) => {
      if (prev === null) {
        return [targetSeat];
      }
      if (prev.includes(targetSeat)) {
        const next = prev.filter((s) => s !== targetSeat);
        return next.length === 0 ? null : next;
      }
      const next = [...prev, targetSeat].sort((a, b) => a - b);
      return next.length === opponents.length ? null : next;
    });
  };

  const quickFillBank = (giveRes: Resource) => {
    const rate = rates[giveRes];
    if (hand[giveRes] < rate) return;
    const nextGive = emptyResources();
    nextGive[giveRes] = rate;
    setGive(nextGive);
    setAskWildcard(0);
  };

  const hasAnyBankTrade = Boolean(
    legal?.actions.some((a) => a.type === 'BANK_TRADE'),
  );

  return (
    <div
      data-testid="trade-composer"
      className={`fixed inset-x-0 z-40 flex justify-center px-3 ${
        isPhone
          ? 'bottom-0 bg-slate-950/45 pt-16'
          : 'bottom-24 pointer-events-none'
      }`}
      role="dialog"
      aria-modal={isPhone}
      aria-label={
        initial.mode === 'counter' ? 'Counter trade offer' : 'Trade composer'
      }
    >
      <div
        className={`pointer-events-auto w-full border-2 border-sky-400 bg-white p-4 shadow-2xl ${
          isPhone ? 'rounded-t-3xl max-h-[82vh] overflow-y-auto' : 'max-w-lg rounded-2xl'
        }`}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-extrabold text-slate-900">
            {initial.mode === 'counter' ? 'Counter Offer' : 'Trade'}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setGive(emptyResources());
                setAsk(emptyResources());
                setAskWildcard(0);
              }}
              className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trade composer"
              className="rounded-lg px-2 py-0.5 text-lg font-bold text-slate-500 hover:bg-slate-100"
            >
              ×
            </button>
          </div>
        </div>

        {/* Top row: Pick resources to ask for (Receive) */}
        <div className="mb-3">
          <div className="mb-1.5 text-[11px] font-extrabold uppercase tracking-wide text-emerald-700">
            ↓ Tap to Receive (Ask for)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {RESOURCES.map((res) => (
              <ResourceCard
                key={`ask-pick-${res}`}
                resource={res}
                manifest={manifest}
                size="sm"
                badgeText={
                  initial.mode === 'offer' ? `${rates[res]}:1` : undefined
                }
                ariaLabel={`Ask for 1 ${res}`}
                onClick={() => addAsk(res)}
                className="ring-1 ring-emerald-400/60"
              />
            ))}
            {initial.mode === 'offer' && (
              <ResourceCard
                resource="any"
                manifest={manifest}
                size="sm"
                ariaLabel="Ask for any 1 card"
                onClick={() => setAskWildcard((w) => w + 1)}
              />
            )}
          </div>
        </div>

        {/* Receive strip (green down arrow) */}
        <div
          data-testid="trade-receive-strip"
          className="mb-2 flex min-h-14 items-center gap-2 rounded-xl border-2 border-emerald-300 bg-emerald-50/70 px-3 py-2"
        >
          <span className="flex w-16 shrink-0 items-center gap-1 text-xs font-extrabold text-emerald-800">
            <span aria-hidden="true">↓</span> Get
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {RESOURCES.filter((r) => ask[r] > 0).map((res) => (
              <ResourceCard
                key={`ask-${res}`}
                resource={res}
                manifest={manifest}
                count={ask[res]}
                size="sm"
                ariaLabel={`Remove 1 ${res} from receive`}
                onClick={() => removeAsk(res)}
              />
            ))}
            {askWildcard > 0 && (
              <ResourceCard
                resource="any"
                manifest={manifest}
                count={askWildcard}
                size="sm"
                ariaLabel="Remove 1 wildcard from receive"
                onClick={() => setAskWildcard((w) => Math.max(0, w - 1))}
              />
            )}
            {RESOURCES.every((r) => ask[r] === 0) && askWildcard === 0 && (
              <span className="text-xs font-semibold text-emerald-700/70">
                Tap a resource above
              </span>
            )}
          </div>
        </div>

        {/* Give strip (red up arrow) */}
        <div
          data-testid="trade-give-strip"
          className="mb-3 flex min-h-14 items-center gap-2 rounded-xl border-2 border-red-300 bg-red-50/70 px-3 py-2"
        >
          <span className="flex w-16 shrink-0 items-center gap-1 text-xs font-extrabold text-red-800">
            <span aria-hidden="true">↑</span> Give
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {RESOURCES.filter((r) => give[r] > 0).map((res) => (
              <ResourceCard
                key={`give-${res}`}
                resource={res}
                manifest={manifest}
                count={give[res]}
                size="sm"
                ariaLabel={`Remove 1 ${res} from give`}
                onClick={() => removeGive(res)}
              />
            ))}
            {RESOURCES.every((r) => give[r] === 0) && (
              <span className="text-xs font-semibold text-red-700/70">
                Tap your hand below to add cards
              </span>
            )}
          </div>
        </div>

        {/* Your hand quick-add row */}
        <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-slate-600">
            <span>↑ Tap from your hand to Give</span>
            {initial.mode === 'offer' && hasAnyBankTrade && (
              <span className="text-sky-700">Bank rates shown</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {RESOURCES.map((res) => {
              const left = Math.max(0, hand[res] - give[res]);
              return (
                <div key={`hand-add-${res}`} className="flex flex-col items-center gap-1">
                  <ResourceCard
                    resource={res}
                    manifest={manifest}
                    size="sm"
                    count={left}
                    dimmed={left === 0}
                    disabled={left === 0}
                    ariaLabel={`Give 1 ${res} (${left} left)`}
                    onClick={() => addGive(res)}
                  />
                  {initial.mode === 'offer' && hand[res] >= rates[res] && (
                    <button
                      type="button"
                      data-testid={`bank-fill-${res}`}
                      onClick={() => quickFillBank(res)}
                      className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-800 hover:bg-sky-200"
                    >
                      {rates[res]}:1
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Optional target players for player trade */}
        {initial.mode === 'offer' && canProposePlayers && opponents.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-slate-600">Offer to:</span>
            <button
              type="button"
              onClick={() => setSelectedTargets(null)}
              className={`rounded-full px-2.5 py-1 font-extrabold ${
                selectedTargets === null
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All
            </button>
            {opponents.map((opp) => {
              const s = opp.seat!;
              const active =
                selectedTargets !== null && selectedTargets.includes(s);
              return (
                <button
                  key={opp.memberId}
                  type="button"
                  onClick={() => toggleTargetSeat(s)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-bold ${
                    active
                      ? 'border-sky-600 bg-sky-100 text-sky-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  } ${opp.pauseOffers ? 'opacity-50' : ''}`}
                >
                  <SeatMark color={opp.color} colorBlind={colorBlind} size={14} />
                  <span>{opp.name}</span>
                  {opp.pauseOffers && <span className="text-[10px]">(paused)</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Validation hint */}
        {!playerValidity.ok && playerValidity.reason && !matchingBank && (
          <p className="mb-2 text-xs font-semibold text-slate-500">
            {playerValidity.reason}
          </p>
        )}

        {/* Action buttons: separate Bank and Players send buttons */}
        {initial.mode === 'offer' ? (
          <div className="relative grid grid-cols-2 gap-3">
            <div
              className="relative"
              onMouseEnter={() => setShowRatesTooltip(true)}
              onMouseLeave={() => setShowRatesTooltip(false)}
            >
              {showRatesTooltip && (
                <div className="absolute bottom-full left-0 z-10 mb-2 w-56 rounded-xl border border-slate-300 bg-slate-900 p-2.5 text-[11px] font-semibold text-white shadow-xl">
                  <div className="mb-1 font-extrabold text-amber-300">
                    Your best bank rates:
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {RESOURCES.map((r) => (
                      <span key={r}>
                        {RESOURCE_META[r].short}: {rates[r]}:1
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <button
                type="button"
                data-testid="trade-bank-send-btn"
                disabled={!matchingBank || disabled}
                onClick={() => {
                  if (matchingBank) {
                    onBankTrade(matchingBank.give, matchingBank.receive);
                    onClose();
                  }
                }}
                className="min-h-11 w-full rounded-xl bg-amber-500 px-3 py-2.5 text-sm font-extrabold text-slate-950 shadow hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
              >
                Bank Trade
              </button>
            </div>

            <button
              type="button"
              data-testid="trade-players-send-btn"
              disabled={!canProposePlayers || !playerValidity.ok || disabled}
              onClick={() => {
                if (canProposePlayers && playerValidity.ok) {
                  onProposeTrade(
                    give,
                    ask,
                    askWildcard,
                    selectedTargets ?? undefined,
                  );
                  onClose();
                }
              }}
              className="min-h-11 w-full rounded-xl bg-emerald-600 px-3 py-2.5 text-sm font-extrabold text-white shadow hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              Offer to Players
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="trade-counter-send-btn"
            disabled={!playerValidity.ok || disabled || !initial.counterOfferId}
            onClick={() => {
              if (playerValidity.ok && initial.counterOfferId) {
                onSendCounter(initial.counterOfferId, give, ask);
                onClose();
              }
            }}
            className="min-h-12 w-full rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-extrabold text-white shadow hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
          >
            Send Counter-Offer
          </button>
        )}
      </div>
    </div>
  );
}
