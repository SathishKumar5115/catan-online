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

const SHORT_DEV_LABELS: Record<DevCardType, string> = {
  knight: 'Knight',
  victoryPoint: 'VP',
  roadBuilding: 'Road',
  yearOfPlenty: 'YoP',
  monopoly: 'Mono',
};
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
  const avatarSize = isSelfPanel ? 58 : 40;

  return (
    <div
      data-testid={`player-row-${seat}`}
      className={`${isSelfPanel ? 'parchment-panel p-2.5' : 'stone-panel px-2.5 py-2'} relative transition-all ${
        isActive ? 'ring-2 ring-[#FFD54A]' : ''
      }`}
    >
      <div className="flex items-center gap-2.5">
        {/* Left: Avatar + VP ribbon underneath */}
        <div className="flex shrink-0 flex-col items-center">
          <PlayerAvatar
            color={member.color}
            colorBlind={colorBlind}
            size={avatarSize}
            deadlineAt={seatDeadline?.deadlineAt ?? null}
            clockOffsetMs={clockOffsetMs}
            paused={deadline?.paused}
            remainingMsWhenPaused={seatDeadline?.remainingMs}
          />
          <span
            title="Victory Points"
            className="font-display -mt-2 z-10 rounded-[4px] border border-[#B5A681] bg-[#F6F1E4] px-2 py-0.5 text-[11px] font-extrabold leading-none text-slate-900 shadow-sm"
          >
            {pointsDisplay} VP
          </span>
        </div>

        {/* Middle: Name + Card-back counts + Solid Knight & Road counters */}
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-1.5">
            <span
              className={`font-display truncate font-extrabold text-slate-900 ${
                isSelfPanel ? 'text-[15px]' : 'text-[13px]'
              }`}
            >
              {member.name}
            </span>
            {isP1 && (
              <span className="font-display rounded bg-[#1561A8] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                P1
              </span>
            )}
            {isP2 && (
              <span className="font-display rounded bg-[#4338CA] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                P2
              </span>
            )}
            {p.specialBuildFlag && (
              <span
                data-testid={`special-build-flag-${seat}`}
                title="Special Build flagged"
                className="inline-flex items-center gap-0.5 rounded bg-[#C62828] px-1.5 py-0.5 text-[9px] font-extrabold text-white"
              >
                <IconFlag size={10} />
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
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

            {/* Solid Knight icon + count under it (gold glow if Largest Army) */}
            <div
              title={
                hasLargestArmy
                  ? `Largest Army (${p.knightsPlayed} knights)`
                  : `${p.knightsPlayed} knights played`
              }
              className={`flex flex-col items-center rounded px-1 py-0.5 ${
                hasLargestArmy
                  ? 'bg-[#FFD54A]/45 text-[#92400E] ring-1 ring-[#D97706]'
                  : 'text-slate-800'
              }`}
            >
              <IconKnight size={16} />
              <span className="font-display text-[11px] font-extrabold leading-none">
                {p.knightsPlayed}
              </span>
            </div>

            {/* Solid Road icon + longest road length under it (gold glow if Longest Road) */}
            <div
              title={
                hasLongestRoad
                  ? `Longest Road (${p.longestRoadLength})`
                  : `Road length: ${p.longestRoadLength}`
              }
              className={`flex flex-col items-center rounded px-1 py-0.5 ${
                hasLongestRoad
                  ? 'bg-[#FFD54A]/45 text-[#92400E] ring-1 ring-[#D97706]'
                  : 'text-slate-800'
              }`}
            >
              <IconLongestRoad size={16} />
              <span className="font-display text-[11px] font-extrabold leading-none">
                {p.longestRoadLength}
              </span>
            </div>
          </div>
        </div>

        {/* Right edge: status icons + self Pause-offers toggle / host Autopilot toggle */}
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
              title={
                member.pauseOffers
                  ? 'Trade offers paused (click to resume)'
                  : 'Pause trade offers to me'
              }
              onClick={() => onTogglePauseOffers(!member.pauseOffers)}
              className={`font-display inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-1 text-[10px] font-extrabold ${
                member.pauseOffers
                  ? 'border-[#D97706] bg-[#FFD54A] text-slate-950'
                  : 'border-[#C9BD9C] bg-black/5 text-slate-700 hover:bg-black/10'
              }`}
            >
              <IconPause size={11} />
              <span>{member.pauseOffers ? 'Paused' : 'Pause'}</span>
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
          className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-black/10 pt-1.5"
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
 * Renders opponents on stone panels and puts your own taller parchment panel at the bottom.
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
    <div className="space-y-1.5">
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
 * Colonist-style phone player strip: coloured tab on top with VP circle & name,
 * and card-back count, dev card count, solid knights & road length underneath.
 */
export function PhonePlayerStrip({
  view,
  room,
  you,
  manifest,
  colorBlind,
}: {
  view: PlayerView;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  manifest: ArtManifest | null;
  colorBlind: boolean;
}) {
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);

  return (
    <div className="flex gap-1.5 overflow-x-auto px-1.5 py-1">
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
            className={`w-[116px] shrink-0 overflow-hidden rounded-[6px] border border-[#B1AA98] shadow ${
              isActive ? 'ring-2 ring-[#FFD54A]' : ''
            }`}
          >
            {/* Coloured top tab with VP circle + name */}
            <div
              className="flex items-center gap-1.5 px-1.5 py-1"
              style={{
                backgroundColor: tones.base,
                color: textLight ? '#FFFFFF' : '#1E293B',
              }}
            >
              <span className="font-display flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F6F1E4] text-[11px] font-extrabold text-slate-900 shadow-xs">
                {pts}
              </span>
              <span className="font-display truncate text-xs font-extrabold">
                {m.name}
              </span>
            </div>

            {/* Bottom counters row on parchment/stone */}
            <div
              className={`flex items-center justify-between px-1.5 py-1 ${
                isMe ? 'bg-[#F3EDE0]' : 'bg-[#D6D0C2]'
              }`}
            >
              <ResourceCard
                resource="card-back"
                manifest={manifest}
                count={p.resourceCount}
                alertBadge={p.resourceCount >= 8}
                size="xs"
              />
              <ResourceCard
                resource="dev-generic"
                manifest={manifest}
                count={p.devCardCount}
                size="xs"
              />
              <span
                className={`font-display inline-flex flex-col items-center text-[10px] font-extrabold ${
                  hasLargestArmy ? 'text-[#B45309]' : 'text-slate-800'
                }`}
              >
                <IconKnight size={12} />
                {p.knightsPlayed}
              </span>
              <span
                className={`font-display inline-flex flex-col items-center text-[10px] font-extrabold ${
                  hasLongestRoad ? 'text-[#B45309]' : 'text-slate-800'
                }`}
              >
                <IconLongestRoad size={12} />
                {p.longestRoadLength}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
