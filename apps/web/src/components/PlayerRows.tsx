import { useState } from 'react';
import type {
  PlayerView,
  PublicRoomInfo,
  PublicRoomMember,
  RoomDeadlineInfo,
  ViewerIdentity,
} from '@catan/shared';
import { CountdownRing } from './CountdownRing.js';
import { SeatMark } from './SeatMark.js';

interface PlayerRowsProps {
  view: PlayerView;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  deadline: RoomDeadlineInfo | null;
  clockOffsetMs: number;
  colorBlind: boolean;
  onTogglePauseOffers: (paused: boolean) => void;
  onToggleAutopilot: (seat: number, enabled: boolean) => void;
}

export function PlayerRowCard({
  member,
  view,
  you,
  deadline,
  clockOffsetMs,
  colorBlind,
  onTogglePauseOffers,
  onToggleAutopilot,
}: {
  member: PublicRoomMember;
  view: PlayerView;
  you: ViewerIdentity;
  deadline: RoomDeadlineInfo | null;
  clockOffsetMs: number;
  colorBlind: boolean;
  onTogglePauseOffers: (paused: boolean) => void;
  onToggleAutopilot: (seat: number, enabled: boolean) => void;
}) {
  const seat = member.seat!;
  const p = view.players.find((pl) => pl.seat === seat);
  if (!p) return null;

  const isMe = you.seat === seat;
  const isActive = view.activeSeat === seat && view.phase !== 'gameOver';
  const isP1 =
    view.config.seats >= 5 &&
    view.config.fiveSixRule === 'paired' &&
    view.currentPlayer === seat;
  const isP2 =
    view.config.seats >= 5 &&
    view.config.fiveSixRule === 'paired' &&
    view.player2Seat === seat;
  const hasLongestRoad = view.longestRoad.holder === seat;
  const hasLargestArmy = view.largestArmy.holder === seat;
  const seatDeadline = deadline?.seats.find((d) => d.seat === seat) ?? null;

  const pointsDisplay =
    isMe && view.self ? view.self.totalPoints : p.publicPoints;

  return (
    <div
      data-testid={`player-row-${seat}`}
      className={`rounded-xl border-2 px-2.5 py-2 text-xs transition-colors ${
        isActive
          ? 'border-amber-400 bg-amber-50/90 shadow-sm'
          : isMe
            ? 'border-sky-300 bg-sky-50/60'
            : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <SeatMark color={member.color} colorBlind={colorBlind} size={24} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1">
              <span className="truncate font-extrabold text-slate-900">
                {member.name}
              </span>
              {isMe && (
                <span className="text-[10px] font-bold text-sky-700">(You)</span>
              )}
              {isP1 && (
                <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                  P1
                </span>
              )}
              {isP2 && (
                <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                  P2
                </span>
              )}
              {p.specialBuildFlag && (
                <span
                  data-testid={`special-build-flag-${seat}`}
                  className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white"
                >
                  ⚑ Build
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] font-bold">
              {hasLongestRoad && (
                <span className="rounded bg-amber-200 px-1.5 py-0.5 text-amber-950">
                  Longest Road
                </span>
              )}
              {hasLargestArmy && (
                <span className="rounded bg-purple-200 px-1.5 py-0.5 text-purple-950">
                  Largest Army
                </span>
              )}
              {!member.connected && (
                <span className="rounded bg-orange-100 px-1.5 py-0.5 text-orange-800">
                  Reconnecting
                </span>
              )}
              {member.autopilot && (
                <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                  Autopilot
                </span>
              )}
              {member.pauseOffers && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                  Offers paused
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {seatDeadline && (
            <CountdownRing
              deadlineAt={seatDeadline.deadlineAt}
              clockOffsetMs={clockOffsetMs}
              paused={deadline?.paused}
              remainingMsWhenPaused={seatDeadline.remainingMs}
              compact
            />
          )}
          <span
            title="Victory Points"
            className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-slate-900 px-1.5 font-mono text-xs font-extrabold text-amber-300"
          >
            {pointsDisplay}
          </span>
        </div>
      </div>

      {/* Stat counters */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-1.5 text-[11px] font-bold text-slate-600">
        <div className="flex items-center gap-2.5">
          <span title="Resource cards" className="inline-flex items-center gap-1">
            <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true">
              <rect x="1" y="1" width="10" height="12" rx="2" fill="#FEF3C7" stroke="#475569" strokeWidth="1.4" />
            </svg>
            <span
              className={
                p.resourceCount >= 8 ? 'font-extrabold text-red-600' : 'text-slate-900'
              }
            >
              {p.resourceCount}
            </span>
          </span>
          <span title="Development cards" className="inline-flex items-center gap-1">
            <svg width="12" height="14" viewBox="0 0 12 14" aria-hidden="true">
              <rect x="1" y="1" width="10" height="12" rx="2" fill="#EDE9FE" stroke="#6D28D9" strokeWidth="1.4" />
              <circle cx="6" cy="7" r="2" fill="#6D28D9" />
            </svg>
            <span className="text-slate-900">{p.devCardCount}</span>
          </span>
          <span title="Knights played" className="inline-flex items-center gap-1">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 10L9 3M7 2l3 3M2 8l2 2" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <span className="text-slate-900">{p.knightsPlayed}</span>
          </span>
          <span title="Longest road length" className="inline-flex items-center gap-1">
            <svg width="14" height="10" viewBox="0 0 14 10" aria-hidden="true">
              <path d="M1 7L5 3L9 7L13 3" fill="none" stroke="#92400E" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="text-slate-900">{p.longestRoadLength}</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isMe && (
            <button
              type="button"
              data-testid="pause-offers-toggle"
              onClick={() => onTogglePauseOffers(!member.pauseOffers)}
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                member.pauseOffers
                  ? 'bg-amber-200 text-amber-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {member.pauseOffers ? 'Offers paused' : 'Pause offers'}
            </button>
          )}
          {you.isHost && !member.connected && !isMe && (
            <button
              type="button"
              onClick={() => onToggleAutopilot(seat, !member.autopilot)}
              className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-extrabold text-white hover:bg-slate-700"
            >
              {member.autopilot ? 'Stop auto' : 'Autopilot'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function PlayerRows({
  view,
  room,
  you,
  deadline,
  clockOffsetMs,
  colorBlind,
  onTogglePauseOffers,
  onToggleAutopilot,
}: PlayerRowsProps) {
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);

  return (
    <div className="space-y-1.5">
      {seated.map((m) => (
        <PlayerRowCard
          key={m.memberId}
          member={m}
          view={view}
          you={you}
          deadline={deadline}
          clockOffsetMs={clockOffsetMs}
          colorBlind={colorBlind}
          onTogglePauseOffers={onTogglePauseOffers}
          onToggleAutopilot={onToggleAutopilot}
        />
      ))}
    </div>
  );
}

/** Compact top strip of player chips for phones; tapping a chip inspects their full row. */
export function PhonePlayerStrip({
  view,
  room,
  you,
  deadline,
  clockOffsetMs,
  colorBlind,
  onTogglePauseOffers,
  onToggleAutopilot,
}: PlayerRowsProps) {
  const [inspectedSeat, setInspectedSeat] = useState<number | null>(null);
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);

  const inspectedMember =
    inspectedSeat !== null
      ? seated.find((m) => m.seat === inspectedSeat) ?? null
      : null;

  return (
    <div className="relative">
      <div className="flex gap-1.5 overflow-x-auto bg-white px-2 py-1.5 shadow-sm">
        {seated.map((m) => {
          const seat = m.seat!;
          const p = view.players.find((pl) => pl.seat === seat);
          if (!p) return null;
          const isMe = you.seat === seat;
          const isActive = view.activeSeat === seat;
          const pts = isMe && view.self ? view.self.totalPoints : p.publicPoints;
          const isP2 = view.player2Seat === seat;

          return (
            <button
              key={m.memberId}
              type="button"
              onClick={() =>
                setInspectedSeat((cur) => (cur === seat ? null : seat))
              }
              aria-label={`Inspect ${m.name}: ${pts} points, ${p.resourceCount} cards`}
              className={`flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-2 py-1 text-xs font-extrabold ${
                isActive
                  ? 'border-amber-400 bg-amber-50'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <SeatMark color={m.color} colorBlind={colorBlind} size={20} />
              <span className="max-w-14 truncate text-slate-900">{m.name}</span>
              <span className="rounded bg-slate-900 px-1 font-mono text-[11px] text-amber-300">
                {pts}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 text-[11px] ${
                  p.resourceCount >= 8 ? 'text-red-600' : 'text-slate-600'
                }`}
              >
                <svg width="10" height="12" viewBox="0 0 12 14" aria-hidden="true">
                  <rect x="1" y="1" width="10" height="12" rx="2" fill="#FEF3C7" stroke="#475569" strokeWidth="1.5" />
                </svg>
                {p.resourceCount}
              </span>
              {isP2 && (
                <span className="rounded bg-indigo-600 px-1 text-[9px] text-white">
                  P2
                </span>
              )}
              {p.specialBuildFlag && (
                <span className="text-rose-600" aria-label="Special build flagged">
                  ⚑
                </span>
              )}
            </button>
          );
        })}
      </div>

      {inspectedMember && (
        <div className="absolute left-2 right-2 top-full z-30 mt-1 shadow-2xl">
          <div className="rounded-2xl border-2 border-slate-300 bg-white p-2">
            <div className="mb-1 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectedSeat(null)}
                className="rounded px-2 py-0.5 text-xs font-bold text-slate-500 hover:bg-slate-100"
              >
                Close ×
              </button>
            </div>
            <PlayerRowCard
              member={inspectedMember}
              view={view}
              you={you}
              deadline={deadline}
              clockOffsetMs={clockOffsetMs}
              colorBlind={colorBlind}
              onTogglePauseOffers={onTogglePauseOffers}
              onToggleAutopilot={onToggleAutopilot}
            />
          </div>
        </div>
      )}
    </div>
  );
}
