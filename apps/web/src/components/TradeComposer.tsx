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
import {
  IconArrowDown,
  IconArrowUp,
  IconBank,
  IconCheck,
  IconCross,
  IconTrade,
} from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { ResourceCard } from './ResourceIcon.js';
import { TileButton } from './TileButton.js';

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

/**
 * Colonist-style trade composer anchored over the bottom-left hand area
 * (or bottom sheet over the hand on phones) — never covering the board centre.
 */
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
      if (prev === null) return [targetSeat];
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

  return (
    <div
      data-testid="trade-composer"
      className={
        isPhone
          ? 'fixed inset-x-0 bottom-0 z-40 px-2 pb-2'
          : 'pointer-events-auto absolute bottom-2 left-2 z-30 w-[400px] max-w-[calc(100%-1rem)]'
      }
      role="dialog"
      aria-modal={isPhone}
      aria-label={
        initial.mode === 'counter' ? 'Counter trade offer' : 'Trade composer'
      }
    >
      <div className="parchment-panel p-3 text-slate-900 shadow-2xl">
        {/* Top strip: 5 resources + Any to ask for + Bank hover rate info + close */}
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {RESOURCES.map((res) => (
              <ResourceCard
                key={`ask-pick-${res}`}
                resource={res}
                manifest={manifest}
                size="composer"
                badgeText={
                  initial.mode === 'offer' ? `${rates[res]}:1` : undefined
                }
                ariaLabel={`Ask for 1 ${res}`}
                onClick={() => addAsk(res)}
              />
            ))}
            {initial.mode === 'offer' && (
              <ResourceCard
                resource="any"
                manifest={manifest}
                size="composer"
                ariaLabel="Ask for any 1 card"
                onClick={() => setAskWildcard((w) => w + 1)}
              />
            )}
          </div>

          <div className="flex items-center gap-1">
            {initial.mode === 'offer' && (
              <div
                className="relative"
                onMouseEnter={() => setShowRatesTooltip(true)}
                onMouseLeave={() => setShowRatesTooltip(false)}
              >
                <span
                  title="Your best bank trade rates"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] bg-black/10 text-slate-800"
                >
                  <IconBank size={18} />
                </span>
                {showRatesTooltip && (
                  <div className="absolute bottom-full right-0 z-20 mb-1.5 w-48 rounded-[6px] border border-[#C9BD9C] bg-slate-900 p-2 text-[11px] font-bold text-white shadow-xl">
                    <div className="font-display mb-1 text-[#FFD54A]">
                      Your Bank Rates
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
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close trade composer"
              className="flex h-8 w-8 items-center justify-center rounded-[6px] bg-black/10 text-slate-800 hover:bg-black/20"
            >
              <IconCross size={16} />
            </button>
          </div>
        </div>

        {/* Middle: Get (green down) + Give (red up) on left, Tile buttons on right */}
        <div className="flex items-stretch gap-2.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            {/* Receive row */}
            <div
              data-testid="trade-receive-strip"
              className="flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[#B5C9A8] bg-[#E8F4E2] px-2 py-1"
            >
              <IconArrowDown size={18} className="shrink-0 text-[#15803D]" />
              <div className="flex flex-wrap items-center gap-1">
                {RESOURCES.filter((r) => ask[r] > 0).map((res) => (
                  <ResourceCard
                    key={`ask-${res}`}
                    resource={res}
                    manifest={manifest}
                    count={ask[res]}
                    size="composer"
                    ariaLabel={`Remove 1 ${res} from receive`}
                    onClick={() => removeAsk(res)}
                  />
                ))}
                {askWildcard > 0 && (
                  <ResourceCard
                    resource="any"
                    manifest={manifest}
                    count={askWildcard}
                    size="composer"
                    ariaLabel="Remove 1 wildcard from receive"
                    onClick={() => setAskWildcard((w) => Math.max(0, w - 1))}
                  />
                )}
                {RESOURCES.every((r) => ask[r] === 0) && askWildcard === 0 && (
                  <span className="font-display text-xs font-bold text-[#15803D]/75">
                    Get
                  </span>
                )}
              </div>
            </div>

            {/* Give row */}
            <div
              data-testid="trade-give-strip"
              className="flex min-h-[48px] items-center gap-2 rounded-[6px] border border-[#D9B4AE] bg-[#F7E5E2] px-2 py-1"
            >
              <IconArrowUp size={18} className="shrink-0 text-[#C62828]" />
              <div className="flex flex-wrap items-center gap-1">
                {RESOURCES.filter((r) => give[r] > 0).map((res) => (
                  <ResourceCard
                    key={`give-${res}`}
                    resource={res}
                    manifest={manifest}
                    count={give[res]}
                    size="composer"
                    ariaLabel={`Remove 1 ${res} from give`}
                    onClick={() => removeGive(res)}
                  />
                ))}
                {RESOURCES.every((r) => give[r] === 0) && (
                  <span className="font-display text-xs font-bold text-[#C62828]/75">
                    Give
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right column: two square tile buttons (Bank + Players, or Send Counter) */}
          <div className="flex shrink-0 flex-col justify-center gap-2">
            {initial.mode === 'offer' ? (
              <>
                <TileButton
                  testId="trade-bank-send-btn"
                  size="sm"
                  tone="amber"
                  label="Trade with Bank"
                  disabled={!matchingBank || disabled}
                  icon={<IconBank size={22} />}
                  onClick={() => {
                    if (matchingBank) {
                      onBankTrade(matchingBank.give, matchingBank.receive);
                      onClose();
                    }
                  }}
                />
                <TileButton
                  testId="trade-players-send-btn"
                  size="sm"
                  tone="green"
                  label="Offer to Players"
                  disabled={!canProposePlayers || !playerValidity.ok || disabled}
                  icon={<IconTrade size={22} />}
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
                />
              </>
            ) : (
              <TileButton
                testId="trade-counter-send-btn"
                size="md"
                tone="green"
                label="Send Counter-Offer"
                disabled={
                  !playerValidity.ok || disabled || !initial.counterOfferId
                }
                icon={<IconCheck size={24} />}
                onClick={() => {
                  if (playerValidity.ok && initial.counterOfferId) {
                    onSendCounter(initial.counterOfferId, give, ask);
                    onClose();
                  }
                }}
              />
            )}
          </div>
        </div>

        {/* Hand cards underneath to click into Give + quick bank-rate pills */}
        <div className="mt-2 flex flex-wrap items-end justify-between gap-2 border-t border-[#C9BD9C] pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {RESOURCES.map((res) => {
              const left = Math.max(0, hand[res] - give[res]);
              return (
                <div
                  key={`hand-add-${res}`}
                  className="flex flex-col items-center gap-0.5"
                >
                  <ResourceCard
                    resource={res}
                    manifest={manifest}
                    size="composer"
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
                      className="font-display rounded bg-[#1E3A8A] px-1 text-[9px] font-extrabold text-white hover:bg-[#1D4ED8]"
                    >
                      {rates[res]}:1
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {initial.mode === 'offer' &&
            canProposePlayers &&
            opponents.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedTargets(null)}
                  className={`font-display rounded px-2 py-1 text-[10px] font-extrabold ${
                    selectedTargets === null
                      ? 'bg-[#1561A8] text-white'
                      : 'bg-black/10 text-slate-700'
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
                      title={`Offer to ${opp.name}`}
                      onClick={() => toggleTargetSeat(s)}
                      className={`rounded-full p-0.5 ${
                        active ? 'ring-2 ring-[#FFD54A]' : 'opacity-70 hover:opacity-100'
                      }`}
                    >
                      <PlayerAvatar
                        color={opp.color}
                        colorBlind={colorBlind}
                        size={22}
                      />
                    </button>
                  );
                })}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}
