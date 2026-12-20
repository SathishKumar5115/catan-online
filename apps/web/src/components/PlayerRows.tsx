import {
  RESOURCES,
  type DevCardType,
  type PlayerView,
  type PublicRoomInfo,
  type PublicRoomMember,
  type RoomDeadlineInfo,
  type SandboxStateSnapshot,
  type ViewerIdentity,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { getSeatTones } from '../lib/theme.js';
import {
  IconBot,
  IconFlag,
  IconKnight,
  IconLongestRoad,
  IconPause,
  IconWifiOff,
} from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { ResourceCard } from './ResourceIcon.js';

const SHORT_DEV_LABELS: Record<DevCardType, string> = {
  knight: 'Knight',
  victoryPoint: 'VP',
  roadBuilding: 'Road',
  yearOfPlenty: 'YoP',
  monopoly: 'Mono',
};

interface PlayerRowsProps {
  view: PlayerView;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  deadline: RoomDeadlineInfo | null;
  clockOffsetMs: number;
  manifest: ArtManifest | null;
  colorBlind: boolean;
  sandboxState?: SandboxStateSnapshot | null;
  onTogglePauseOffers: (paused: boolean) => void;
  onToggleAutopilot: (seat: number, enabled: boolean) => void;
}

export function PlayerRowCard({
  member,
  view,
  you,
  deadline,
  clockOffsetMs,
  manifest,
  colorBlind,
  isSelfPanel = false,
  sandboxState = null,
  isSandboxRoom = false,
  onTogglePauseOffers,
  onToggleAutopilot,
}: {
  member: PublicRoomMember;
  view: PlayerView;
  you: ViewerIdentity;
  deadline: RoomDeadlineInfo | null;
  clockOffsetMs: number;
  manifest: ArtManifest | null;
  colorBlind: boolean;
  isSelfPanel?: boolean;
  sandboxState?: SandboxStateSnapshot | null;
  isSandboxRoom?: boolean;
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

  const secret = sandboxState?.seats.find((s) => s.seat === seat) ?? null;
  const pointsDisplay = secret
    ? secret.totalPoints
    : isMe && view.self
      ? view.self.totalPoints
      : p.publicPoints;

  // Compact heights so 6 players (5*64 + 84) + bank + chat + 4+ log lines fit in 720px with no scroll
  const avatarSize = isSelfPanel ? 48 : 34;

  return (
    <div
      data-testid={`player-row-${seat}`}
      className={`${
        isSelfPanel
          ? 'parchment-panel min-h-[84px] px-2 py-1'
          : 'stone-panel min-h-[64px] px-2 py-0.5'
      } relative flex flex-col justify-center overflow-visible transition-all ${
        isActive ? 'ring-2 ring-[#FFD54A]' : ''
      }`}
    >
      <div className="flex items-center gap-2">
        {/* Left: Avatar with 6px ring clearance on every side + VP ribbon underneath */}
        <div className="flex shrink-0 flex-col items-center">
          <PlayerAvatar
            color={member.color}
            colorBlind={colorBlind}
            size={avatarSize}
            ringSpace
            deadlineAt={seatDeadline?.deadlineAt ?? null}
            totalMs={seatDeadline?.totalMs ?? null}
            clockOffsetMs={clockOffsetMs}
            paused={deadline?.paused}
            remainingMsWhenPaused={seatDeadline?.remainingMs}
          />
          <span
            title="Victory Points"
            className="font-display z-10 -mt-2.5 rounded-[4px] border border-[#B5A681] bg-[#F6F1E4] px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-slate-900 shadow-sm"
          >
            {pointsDisplay} VP
          </span>
        </div>

        {/* Middle: Name + Card-back counts + Solid 18px Knight & Road counters */}
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex items-center gap-1">
            <span
              className={`font-display truncate font-extrabold leading-tight text-slate-900 ${
                isSelfPanel ? 'text-[14px]' : 'text-[12px]'
              }`}
            >
              {member.name}
            </span>
            {isP1 && (
              <span className="font-display rounded bg-[#1561A8] px-1 py-0.5 text-[9px] font-extrabold leading-none text-white">
                P1
              </span>
            )}
            {isP2 && (
              <span className="font-display rounded bg-[#4338CA] px-1 py-0.5 text-[9px] font-extrabold leading-none text-white">
                P2
              </span>
            )}
            {p.specialBuildFlag && (
              <span
                data-testid={`special-build-flag-${seat}`}
                title="Special Build flagged"
                className="inline-flex items-center rounded bg-[#C62828] px-1 py-0.5 text-[9px] font-extrabold text-white"
              >
                <IconFlag size={10} />
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Resource card-back art + count badge */}
            <div title={`${p.resourceCount} resource cards`}>
              <ResourceCard
                resource="card-back"
                manifest={manifest}
                count={p.resourceCount}
                alertBadge={p.resourceCount >= 8}
                size="xs"
              />
            </div>

            {/* Dev card art + count badge */}
            <div title={`${p.devCardCount} development cards`}>
              <ResourceCard
                resource="dev-generic"
                manifest={manifest}
                count={p.devCardCount}
                size="xs"
              />
            </div>

            {/* Solid 18px Knight helmet+sword icon + count (gold highlight for Largest Army) */}
            <div
              title={
                hasLargestArmy
                  ? `Largest Army (${p.knightsPlayed} knights)`
                  : `${p.knightsPlayed} knights played`
              }
              className={`flex items-center gap-0.5 rounded px-1 py-0.5 ${
                hasLargestArmy
                  ? 'bg-[#FFD54A]/65 text-[#92400E] ring-1 ring-[#D97706]'
                  : 'text-slate-800'
              }`}
            >
              <IconKnight size={18} />
              <span className="font-display text-[11px] font-extrabold leading-none">
                {p.knightsPlayed}
              </span>
            </div>

            {/* Solid 18px Road bars icon + length (gold highlight for Longest Road) */}
            <div
              title={
                hasLongestRoad
                  ? `Longest Road (${p.longestRoadLength})`
                  : `Road length: ${p.longestRoadLength}`
              }
              className={`flex items-center gap-0.5 rounded px-1 py-0.5 ${
                hasLongestRoad
                  ? 'bg-[#FFD54A]/65 text-[#92400E] ring-1 ring-[#D97706]'
                  : 'text-slate-800'
              }`}
            >
              <IconLongestRoad size={18} />
              <span className="font-display text-[11px] font-extrabold leading-none">
                {p.longestRoadLength}
              </span>
            </div>
          </div>
        </div>

        {/* Right edge: status icons + 32px square self Pause-offers button / host Autopilot toggle */}
        <div className="flex shrink-0 flex-col items-end gap-1">
          {!member.connected && (
            <span
              title="Reconnecting"
              className="rounded bg-[#EA580C] p-1 text-white"
            >
              <IconWifiOff size={13} />
            </span>
          )}
          {member.autopilot && (
            <span
              title="Autopilot enabled"
              className="rounded bg-slate-700 p-1 text-white"
            >
              <IconBot size={13} />
            </span>
          )}
          {!isMe && member.pauseOffers && (
            <span
              title="Offers paused"
              className="rounded bg-slate-600/80 p-1 text-white"
            >
              <IconPause size={12} />
            </span>
          )}

          {isMe && (
            <button
              type="button"
              data-testid="pause-offers-toggle"
              aria-label={
                member.pauseOffers
                  ? 'Trade offers paused (click to resume)'
                  : 'Pause trade offers to me'
              }
              title={
                member.pauseOffers
                  ? 'Trade offers paused (click to resume)'
                  : 'Pause trade offers to me'
              }
              onClick={() => onTogglePauseOffers(!member.pauseOffers)}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border ${
                member.pauseOffers
                  ? 'border-[#D97706] bg-[#FFD54A] text-slate-950'
                  : 'border-[#C9BD9C] bg-black/5 text-slate-800 hover:bg-black/10'
              }`}
            >
              <IconPause size={15} />
            </button>
          )}

          {you.isHost &&
            !isMe &&
            (!member.connected || (isSandboxRoom && member.isDummy)) && (
              <button
                type="button"
                data-testid={`autopilot-toggle-${seat}`}
                onClick={() => onToggleAutopilot(seat, !member.autopilot)}
                title={
                  member.autopilot
                    ? 'Disable autopilot'
                    : 'Switch seat to autopilot'
                }
                className="font-display inline-flex items-center gap-1 rounded-[5px] bg-slate-800 px-1.5 py-1 text-[10px] font-extrabold text-white hover:bg-slate-700"
              >
                <IconBot size={11} />
                <span>{member.autopilot ? 'Stop' : 'Auto'}</span>
              </button>
            )}
        </div>
      </div>

      {/* Sandbox "See all hands" strip: real hand as tiny cards + dev card types */}
      {secret && (
        <div
          data-testid={`sandbox-hand-${seat}`}
          className="mt-1 flex flex-wrap items-center gap-1.5 border-t border-black/10 pt-1"
        >
          {RESOURCES.filter((res) => secret.resources[res] > 0).length === 0 ? (
            <span className="text-[10px] font-semibold italic text-slate-600">
              No resources
            </span>
          ) : (
            RESOURCES.filter((res) => secret.resources[res] > 0).map((res) => (
              <span
                key={res}
                className="inline-flex items-center gap-0.5 rounded bg-black/5 px-1 py-0.5"
              >
                <ResourceCard resource={res} manifest={manifest} size="tiny" />
                <span className="font-display text-[10px] font-extrabold text-slate-900">
                  ×{secret.resources[res]}
                </span>
              </span>
            ))
          )}
          {secret.devCards.length > 0 && (
            <span className="ml-auto flex flex-wrap items-center gap-1">
              {secret.devCards.map((c) => (
                <span
                  key={c.id}
                  title={`${SHORT_DEV_LABELS[c.type]}${c.playableNow ? ' (playable)' : ''}`}
                  className="font-display rounded bg-[#4338CA] px-1.5 py-0.5 text-[9px] font-extrabold text-white"
                >
                  {SHORT_DEV_LABELS[c.type]}
                </span>
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Renders opponents on 64px stone panels and puts your own 84px parchment panel at the bottom.
 */
export function PlayerRows({
  view,
  room,
  you,
  deadline,
  clockOffsetMs,
  manifest,
  colorBlind,
  sandboxState = null,
  onTogglePauseOffers,
  onToggleAutopilot,
}: PlayerRowsProps) {
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);

  const others = seated.filter((m) => m.seat !== you.seat);
  const selfMember = seated.find((m) => m.seat === you.seat) ?? null;

  return (
    <div className="space-y-1">
      {others.map((m) => (
        <PlayerRowCard
          key={m.memberId}
          member={m}
          view={view}
          you={you}
          deadline={deadline}
          clockOffsetMs={clockOffsetMs}
          manifest={manifest}
          colorBlind={colorBlind}
          sandboxState={sandboxState}
          isSandboxRoom={Boolean(room.isSandbox)}
          onTogglePauseOffers={onTogglePauseOffers}
          onToggleAutopilot={onToggleAutopilot}
        />
      ))}
      {selfMember && (
        <PlayerRowCard
          key={selfMember.memberId}
          member={selfMember}
          view={view}
          you={you}
          deadline={deadline}
          clockOffsetMs={clockOffsetMs}
          manifest={manifest}
          colorBlind={colorBlind}
          isSelfPanel
          sandboxState={sandboxState}
          isSandboxRoom={Boolean(room.isSandbox)}
          onTogglePauseOffers={onTogglePauseOffers}
          onToggleAutopilot={onToggleAutopilot}
        />
      )}
    </div>
  );
}

/**
 * Responsive player chip grid for Phone (390px) and Tablet Portrait (768px):
 * - All players visible at once with ZERO sideways scroll and ZERO scrollbar
 * - 5 or 6 players automatically arrange into 2 clean rows (3 columns)
 * - Tablet portrait renders 30% larger chips
 */
export function PhonePlayerStrip({
  view,
  room,
  you,
  manifest,
  colorBlind,
  large = false,
}: {
  view: PlayerView;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  manifest: ArtManifest | null;
  colorBlind: boolean;
  /** True on tablet portrait (768x1024): 30% larger chips */
  large?: boolean;
}) {
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);

  const gridColsClass =
    seated.length === 4
      ? 'grid-cols-4'
      : seated.length <= 3
        ? 'grid-cols-3'
        : 'grid-cols-3';

  return (
    <div
      data-testid={large ? 'tablet-player-strip' : 'phone-player-strip'}
      className={`grid ${gridColsClass} gap-1.5 px-1.5 py-1`}
    >
      {seated.map((m) => {
        const seat = m.seat!;
        const p = view.players.find((pl) => pl.seat === seat);
        if (!p) return null;
        const isMe = you.seat === seat;
        const isActive = view.activeSeat === seat;
        const pts = isMe && view.self ? view.self.totalPoints : p.publicPoints;
        const tones = getSeatTones(m.color, colorBlind);
        const textLight = m.color !== 'white' && m.color !== 'orange';
        const hasLongestRoad = view.longestRoad.holder === seat;
        const hasLargestArmy = view.largestArmy.holder === seat;

        return (
          <div
            key={m.memberId}
            data-testid={`player-row-${seat}`}
            className={`min-w-0 overflow-hidden rounded-[6px] border border-[#B1AA98] shadow ${
              isActive ? 'ring-2 ring-[#FFD54A]' : ''
            }`}
          >
            {/* Coloured top tab with VP circle + name */}
            <div
              className={`flex items-center gap-1.5 ${
                large ? 'px-2 py-1.5' : 'px-1.5 py-0.5'
              }`}
              style={{
                backgroundColor: tones.base,
                color: textLight ? '#FFFFFF' : '#1E293B',
              }}
            >
              <span
                className={`font-display flex shrink-0 items-center justify-center rounded-full bg-[#F6F1E4] font-extrabold text-slate-900 shadow-xs ${
                  large ? 'h-6 w-6 text-xs' : 'h-4.5 w-4.5 text-[10px]'
                }`}
              >
                {pts}
              </span>
              <span
                className={`font-display truncate font-extrabold ${
                  large ? 'text-sm' : 'text-[11px]'
                }`}
              >
                {m.name}
              </span>
            </div>

            {/* Bottom counters row on parchment/stone */}
            <div
              className={`flex items-center justify-between ${
                large ? 'px-2 py-1.5' : 'px-1 py-0.5'
              } ${isMe ? 'bg-[#F3EDE0]' : 'bg-[#D6D0C2]'}`}
            >
              <ResourceCard
                resource="card-back"
                manifest={manifest}
                count={p.resourceCount}
                alertBadge={p.resourceCount >= 8}
                size={large ? 'sm' : 'xs'}
              />
              <ResourceCard
                resource="dev-generic"
                manifest={manifest}
                count={p.devCardCount}
                size={large ? 'sm' : 'xs'}
              />
              <span
                className={`font-display inline-flex flex-col items-center font-extrabold ${
                  large ? 'text-xs' : 'text-[10px]'
                } ${hasLargestArmy ? 'text-[#B45309]' : 'text-slate-800'}`}
              >
                <IconKnight size={large ? 18 : 13} />
                {p.knightsPlayed}
              </span>
              <span
                className={`font-display inline-flex flex-col items-center font-extrabold ${
                  large ? 'text-xs' : 'text-[10px]'
                } ${hasLongestRoad ? 'text-[#B45309]' : 'text-slate-800'}`}
              >
                <IconLongestRoad size={large ? 18 : 13} />
                {p.longestRoadLength}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
