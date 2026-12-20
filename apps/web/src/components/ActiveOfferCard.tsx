import { useState } from 'react';
import {
  RESOURCES,
  type LegalActionsResult,
  type PublicRoomMember,
  type ResourceMap,
  type TradeOffer,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import {
  IconArrowDown,
  IconArrowUp,
  IconCheck,
  IconCross,
  IconPencil,
} from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { ResourceCard } from './ResourceIcon.js';
import { TileButton } from './TileButton.js';

interface ActiveOfferCardProps {
  offer: TradeOffer;
  viewerSeat: number | null;
  legal: LegalActionsResult | null;
  members: readonly PublicRoomMember[];
  manifest: ArtManifest | null;
  colorBlind: boolean;
  disabled: boolean;
  isPhone: boolean;
  onAccept: (offerId: string) => void;
  onDecline: (offerId: string) => void;
  onOpenCounter: (offer: TradeOffer) => void;
  onConfirm: (offerId: string, partnerSeat: number) => void;
  onCancel: (offerId: string) => void;
}

function OfferCardRow({
  map,
  wildcard = 0,
  manifest,
}: {
  map: Readonly<ResourceMap>;
  wildcard?: number;
  manifest: ArtManifest | null;
}) {
  const nodes: React.ReactNode[] = [];
  for (const res of RESOURCES) {
    const count = map[res];
    if (count > 0) {
      nodes.push(
        <ResourceCard
          key={res}
          resource={res}
          manifest={manifest}
          count={count}
          size="offer"
        />,
      );
    }
  }
  if (wildcard > 0) {
    nodes.push(
      <ResourceCard
        key="any"
        resource="any"
        manifest={manifest}
        count={wildcard}
        size="offer"
      />,
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">{nodes}</span>
  );
}

function TinyCardRow({
  map,
  wildcard = 0,
  manifest,
}: {
  map: Readonly<ResourceMap>;
  wildcard?: number;
  manifest: ArtManifest | null;
}) {
  const nodes: React.ReactNode[] = [];
  for (const res of RESOURCES) {
    const count = map[res];
    if (count > 0) {
      nodes.push(
        <ResourceCard
          key={res}
          resource={res}
          manifest={manifest}
          count={count}
          size="sm"
        />,
      );
    }
  }
  if (wildcard > 0) {
    nodes.push(
      <ResourceCard
        key="any"
        resource="any"
        manifest={manifest}
        count={wildcard}
        size="sm"
      />,
    );
  }
  return <span className="inline-flex flex-wrap items-center gap-1">{nodes}</span>;
}

/**
 * Compact Colonist-style trade offer panel docked at top-right of board (360px wide)
 * or as a collapsible strip under the phone player strip — NEVER overlapping the board centre.
 */
export function ActiveOfferCard({
  offer,
  viewerSeat,
  legal,
  members,
  manifest,
  colorBlind,
  disabled,
  isPhone,
  onAccept,
  onDecline,
  onOpenCounter,
  onConfirm,
  onCancel,
}: ActiveOfferCardProps) {
  const [collapsed, setCollapsed] = useState(false);
  const memberBySeat = new Map<number, PublicRoomMember>();
  for (const m of members) {
    if (m.seat !== null) memberBySeat.set(m.seat, m);
  }

  const offerer = memberBySeat.get(offer.fromSeat);
  const singleTarget =
    offer.toSeats.length === 1 ? memberBySeat.get(offer.toSeats[0]!) : null;
  const isOfferer = viewerSeat !== null && viewerSeat === offer.fromSeat;
  const isTarget =
    viewerSeat !== null && !isOfferer && offer.toSeats.includes(viewerSeat);

  const canAccept = Boolean(
    legal?.actions.some(
      (a) =>
        a.type === 'RESPOND_TRADE' &&
        a.offerId === offer.id &&
        a.response === 'accept',
    ),
  );
  const canDecline = Boolean(
    legal?.actions.some(
      (a) =>
        a.type === 'RESPOND_TRADE' &&
        a.offerId === offer.id &&
        a.response === 'decline',
    ),
  );
  const canCounter = legal?.canCounterOfferId === offer.id;
  const confirmableSeats = new Set<number>(
    (legal?.actions ?? [])
      .filter(
        (a): a is Extract<typeof a, { type: 'CONFIRM_TRADE' }> =>
          a.type === 'CONFIRM_TRADE' && a.offerId === offer.id,
      )
      .map((a) => a.partnerSeat),
  );

  const myResponse =
    viewerSeat !== null ? offer.responses[viewerSeat] : undefined;

  return (
    <div
      data-testid="active-offer-card"
      className={`parchment-panel pointer-events-auto text-slate-900 ${
        isPhone ? 'w-full px-2.5 py-2' : 'w-[308px] max-w-[320px] p-2'
      }`}
    >
      {/* Header: offerer avatar + name + collapse arrow */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {offerer && (
            <PlayerAvatar
              color={offerer.color}
              colorBlind={colorBlind}
              size={26}
            />
          )}
          <span className="font-display truncate text-xs font-extrabold text-slate-900">
            {offerer?.name ?? `Seat ${offer.fromSeat + 1}`} offers
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isOfferer && (
            <TileButton
              testId="offer-cancel-btn"
              size="sm"
              tone="red"
              label="Cancel offer"
              disabled={disabled}
              icon={<IconCross size={16} />}
              onClick={() => onCancel(offer.id)}
              className="!h-7 !w-7"
            />
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand trade offer' : 'Collapse trade offer'}
            className="font-display rounded px-1.5 py-0.5 text-xs font-extrabold text-slate-700 hover:bg-black/10"
          >
            {collapsed ? '▾' : '▴'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-1.5 space-y-1.5">
          {/* Body: two rows with 36px resource cards & count badges + responder avatar statuses on the right */}
          <div className="flex items-center justify-between gap-1.5 rounded-[5px] bg-black/5 px-2 py-1.5">
            <div className="space-y-1">
              {isOfferer ? (
                <>
                  {/* Offerer view Row 1: You give */}
                  <div className="flex items-center gap-2">
                    <span className="font-display w-[58px] shrink-0 text-[11px] font-extrabold text-[#C62828]">
                      You give
                    </span>
                    <IconArrowUp
                      size={15}
                      className="shrink-0 text-[#C62828]"
                    />
                    <OfferCardRow map={offer.give} manifest={manifest} />
                  </div>
                  {/* Offerer view Row 2: You get */}
                  <div className="flex items-center gap-2">
                    <span className="font-display w-[58px] shrink-0 text-[11px] font-extrabold text-[#15803D]">
                      You get
                    </span>
                    <IconArrowDown
                      size={15}
                      className="shrink-0 text-[#15803D]"
                    />
                    <OfferCardRow
                      map={offer.ask}
                      wildcard={offer.askWildcard}
                      manifest={manifest}
                    />
                  </div>
                </>
              ) : (
                <>
                  {/* Receiver view Row 1: Offering player gives */}
                  <div className="flex items-center gap-2">
                    {offerer ? (
                      <PlayerAvatar
                        color={offerer.color}
                        colorBlind={colorBlind}
                        size={26}
                      />
                    ) : (
                      <span className="inline-block h-6 w-6 rounded-full bg-slate-400" />
                    )}
                    <IconArrowDown
                      size={15}
                      className="shrink-0 text-[#15803D]"
                    />
                    <OfferCardRow map={offer.give} manifest={manifest} />
                  </div>
                  {/* Receiver view Row 2: Target player or Anyone wants */}
                  <div className="flex items-center gap-2">
                    {singleTarget ? (
                      <PlayerAvatar
                        color={singleTarget.color}
                        colorBlind={colorBlind}
                        size={26}
                      />
                    ) : (
                      <span
                        data-testid="offer-target-anyone"
                        className="font-display inline-flex h-6 items-center rounded-full border border-[#B1AA98] bg-[#FAF6EC] px-2 text-[10px] font-extrabold text-slate-800"
                      >
                        Anyone
                      </span>
                    )}
                    <IconArrowUp
                      size={15}
                      className="shrink-0 text-[#C62828]"
                    />
                    <OfferCardRow
                      map={offer.ask}
                      wildcard={offer.askWildcard}
                      manifest={manifest}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Small responder avatars with status overlay */}
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {offer.toSeats.map((targetSeat) => {
                const target = memberBySeat.get(targetSeat);
                const resp = offer.responses[targetSeat] ?? 'pending';
                return (
                  <div
                    key={targetSeat}
                    data-testid={`offer-response-${targetSeat}`}
                    title={`${target?.name ?? `Seat ${targetSeat + 1}`}: ${
                      typeof resp === 'object' ? 'countered' : resp
                    }`}
                    className="relative inline-flex"
                  >
                    {target && (
                      <PlayerAvatar
                        color={target.color}
                        colorBlind={colorBlind}
                        size={26}
                      />
                    )}
                    <span
                      className={`absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white text-white shadow ${
                        resp === 'accepted'
                          ? 'bg-[#16A34A]'
                          : resp === 'declined'
                            ? 'bg-[#DC2626]'
                            : typeof resp === 'object'
                              ? 'bg-[#0284C7]'
                              : 'bg-slate-600'
                      }`}
                    >
                      {resp === 'accepted' ? (
                        <IconCheck size={10} />
                      ) : resp === 'declined' ? (
                        <IconCross size={10} />
                      ) : typeof resp === 'object' ? (
                        <IconPencil size={10} />
                      ) : (
                        <span className="text-[8px] font-black leading-none">
                          •••
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Counter-offers & Offerer Confirm rows */}
          {offer.toSeats.some((s) => {
            const r = offer.responses[s];
            return (
              (isOfferer && confirmableSeats.has(s)) ||
              (typeof r === 'object' && 'counter' in r)
            );
          }) && (
            <div className="space-y-1">
              {offer.toSeats.map((targetSeat) => {
                const target = memberBySeat.get(targetSeat);
                const resp = offer.responses[targetSeat];
                const canConfirmThis =
                  isOfferer && confirmableSeats.has(targetSeat);
                const isCounter =
                  typeof resp === 'object' && resp !== null && 'counter' in resp;
                if (!canConfirmThis && !isCounter) return null;

                return (
                  <div
                    key={`act-${targetSeat}`}
                    className="stone-panel flex items-center justify-between gap-2 px-2 py-1 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {target && (
                        <PlayerAvatar
                          color={target.color}
                          colorBlind={colorBlind}
                          size={20}
                        />
                      )}
                      {isCounter ? (
                        <>
                          <IconArrowDown size={13} className="text-[#15803D]" />
                          <TinyCardRow
                            map={resp.counter.give}
                            manifest={manifest}
                          />
                          <IconArrowUp size={13} className="text-[#C62828]" />
                          <TinyCardRow
                            map={resp.counter.ask}
                            manifest={manifest}
                          />
                        </>
                      ) : (
                        <span className="font-display font-extrabold text-[#15803D]">
                          {target?.name} accepted
                        </span>
                      )}
                    </div>
                    {canConfirmThis && (
                      <TileButton
                        testId={`offer-confirm-${targetSeat}`}
                        size="sm"
                        tone="green"
                        label={`Confirm trade with ${target?.name ?? `Seat ${targetSeat + 1}`}`}
                        disabled={disabled}
                        icon={<IconCheck size={18} />}
                        onClick={() => onConfirm(offer.id, targetSeat)}
                        className="!h-9 !w-9"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Responder action tile buttons: Counter (pencil), Decline (cross), Accept (tick) */}
          {isTarget && (
            <div className="flex items-center justify-end gap-4 pt-0.5">
              <TileButton
                testId="offer-counter-btn"
                size="sm"
                label="Counter offer"
                disabled={!canCounter || disabled}
                icon={<IconPencil size={20} />}
                onClick={() => onOpenCounter(offer)}
                className={isPhone ? '!h-12 !w-12' : '!h-11 !w-11'}
              />
              <TileButton
                testId="offer-decline-btn"
                size="sm"
                tone="red"
                active={myResponse === 'declined'}
                label="Decline trade"
                disabled={!canDecline || disabled}
                icon={<IconCross size={20} />}
                onClick={() => onDecline(offer.id)}
                className={isPhone ? '!h-12 !w-12' : '!h-11 !w-11'}
              />
              <TileButton
                testId="offer-accept-btn"
                size="sm"
                tone="green"
                active={myResponse === 'accepted'}
                label="Accept trade"
                disabled={!canAccept || disabled}
                icon={<IconCheck size={20} />}
                onClick={() => onAccept(offer.id)}
                className={isPhone ? '!h-12 !w-12' : '!h-11 !w-11'}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
