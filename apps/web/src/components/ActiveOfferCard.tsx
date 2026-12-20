import {
  RESOURCES,
  type LegalActionsResult,
  type PublicRoomMember,
  type ResourceMap,
  type TradeOffer,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { ResourceCard } from './ResourceIcon.js';
import { SeatMark } from './SeatMark.js';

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

function ResourceStrip({
  map,
  wildcard = 0,
  manifest,
}: {
  map: Readonly<ResourceMap>;
  wildcard?: number;
  manifest: ArtManifest | null;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {RESOURCES.filter((r) => map[r] > 0).map((res) => (
        <ResourceCard
          key={res}
          resource={res}
          manifest={manifest}
          count={map[res]}
          size="xs"
        />
      ))}
      {wildcard > 0 && (
        <ResourceCard
          resource="any"
          manifest={manifest}
          count={wildcard}
          size="xs"
        />
      )}
    </span>
  );
}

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
  const memberBySeat = new Map<number, PublicRoomMember>();
  for (const m of members) {
    if (m.seat !== null) memberBySeat.set(m.seat, m);
  }

  const offerer = memberBySeat.get(offer.fromSeat);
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
      className={`pointer-events-auto w-full border-2 border-amber-400 bg-white/98 p-3.5 shadow-2xl backdrop-blur ${
        isPhone ? 'rounded-2xl max-w-full' : 'max-w-md rounded-2xl'
      }`}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {offerer && (
            <SeatMark color={offerer.color} colorBlind={colorBlind} size={22} />
          )}
          <span className="text-sm font-extrabold text-slate-900">
            {offerer?.name ?? `Seat ${offer.fromSeat + 1}`} offers a trade
          </span>
        </div>
        {isOfferer && (
          <button
            type="button"
            data-testid="offer-cancel-btn"
            disabled={disabled}
            onClick={() => onCancel(offer.id)}
            className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-extrabold text-red-700 hover:bg-red-100"
          >
            Cancel
          </button>
        )}
      </div>

      {/* Give / Ask summary */}
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">
        <div className="flex items-center gap-1.5">
          <span className="text-red-700">Gives:</span>
          <ResourceStrip map={offer.give} manifest={manifest} />
        </div>
        <span className="text-slate-400">⇄</span>
        <div className="flex items-center gap-1.5">
          <span className="text-emerald-700">Wants:</span>
          <ResourceStrip
            map={offer.ask}
            wildcard={offer.askWildcard}
            manifest={manifest}
          />
        </div>
      </div>

      {/* Responses per target seat */}
      <div className="space-y-1.5">
        {offer.toSeats.map((targetSeat) => {
          const target = memberBySeat.get(targetSeat);
          const resp = offer.responses[targetSeat] ?? 'pending';
          const canConfirmThis = isOfferer && confirmableSeats.has(targetSeat);

          return (
            <div
              key={targetSeat}
              data-testid={`offer-response-${targetSeat}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
            >
              <div className="flex items-center gap-1.5 font-bold text-slate-800">
                {target && (
                  <SeatMark
                    color={target.color}
                    colorBlind={colorBlind}
                    size={16}
                  />
                )}
                <span>{target?.name ?? `Seat ${targetSeat + 1}`}</span>
              </div>

              <div className="flex items-center gap-2">
                {resp === 'pending' && (
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-500">
                    Thinking…
                  </span>
                )}
                {resp === 'accepted' && (
                  <span className="rounded bg-emerald-100 px-2 py-0.5 font-extrabold text-emerald-800">
                    ✓ Accepted
                  </span>
                )}
                {resp === 'declined' && (
                  <span className="rounded bg-red-100 px-2 py-0.5 font-bold text-red-700">
                    ✕ Declined
                  </span>
                )}
                {typeof resp === 'object' && 'counter' in resp && (
                  <span className="inline-flex flex-wrap items-center gap-1 rounded bg-sky-50 px-2 py-0.5 font-bold text-sky-900">
                    <span>Counter: gives</span>
                    <ResourceStrip map={resp.counter.give} manifest={manifest} />
                    <span>for</span>
                    <ResourceStrip map={resp.counter.ask} manifest={manifest} />
                  </span>
                )}

                {canConfirmThis && (
                  <button
                    type="button"
                    data-testid={`offer-confirm-${targetSeat}`}
                    disabled={disabled}
                    onClick={() => onConfirm(offer.id, targetSeat)}
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-extrabold text-white shadow hover:bg-emerald-700"
                  >
                    Confirm
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Responder controls: Decline (left), Counter (middle), Accept (right), >=44/48px tall & >=24px apart */}
      {isTarget && (
        <div className="mt-3 flex items-center justify-between gap-6">
          <button
            type="button"
            data-testid="offer-decline-btn"
            disabled={!canDecline || disabled}
            onClick={() => onDecline(offer.id)}
            className={`${
              isPhone ? 'min-h-12' : 'min-h-11'
            } flex-1 rounded-xl border-2 px-3 text-sm font-extrabold ${
              myResponse === 'declined'
                ? 'border-red-600 bg-red-600 text-white'
                : 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
            } disabled:opacity-40`}
          >
            Decline
          </button>

          <button
            type="button"
            data-testid="offer-counter-btn"
            disabled={!canCounter || disabled}
            onClick={() => onOpenCounter(offer)}
            className={`${
              isPhone ? 'min-h-12' : 'min-h-11'
            } flex-1 rounded-xl border-2 border-sky-400 bg-sky-50 px-3 text-sm font-extrabold text-sky-900 hover:bg-sky-100 disabled:opacity-40`}
          >
            Counter
          </button>

          <button
            type="button"
            data-testid="offer-accept-btn"
            disabled={!canAccept || disabled}
            onClick={() => onAccept(offer.id)}
            className={`${
              isPhone ? 'min-h-12' : 'min-h-11'
            } flex-1 rounded-xl border-2 px-3 text-sm font-extrabold ${
              myResponse === 'accepted'
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
            } disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-400`}
          >
            Accept
          </button>
        </div>
      )}
    </div>
  );
}
