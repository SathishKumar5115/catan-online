import type {
  PlayerView,
  PublicRoomInfo,
  ViewerIdentity,
} from '@catan/shared';
import { getSeatTones } from '../lib/theme.js';

interface SandboxBarProps {
  view: PlayerView;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  colorBlind: boolean;
  followAction: boolean;
  seeAllHands: boolean;
  toolsOpen: boolean;
  isPreviewFrame: boolean;
  onSelectSeat: (seat: number) => void;
  onToggleFollow: (next: boolean) => void;
  onToggleSeeAll: (next: boolean) => void;
  onToggleTools: () => void;
}

/**
 * Computes which seats currently owe an action (active turn, pending discard,
 * or pending trade response).
 */
export function computeSeatsOwingAction(view: PlayerView): Set<number> {
  const set = new Set<number>();
  if (view.phase === 'gameOver') return set;

  if (view.phase === 'discard') {
    for (const s of Object.keys(view.pendingDiscards)) {
      set.add(Number(s));
    }
    return set;
  }

  set.add(view.activeSeat);
  if (view.currentTrade) {
    for (const s of view.currentTrade.toSeats) {
      if (view.currentTrade.responses[s] === 'pending') {
        set.add(s);
      }
    }
  }
  return set;
}

/**
 * Picks the next seat Follow-the-Action should switch to.
 */
export function computeFollowTargetSeat(
  view: PlayerView,
  currentSeat: number | null,
): number | null {
  if (view.phase === 'gameOver') return currentSeat;

  if (view.phase === 'discard') {
    const owed = Object.keys(view.pendingDiscards)
      .map(Number)
      .sort((a, b) => a - b);
    if (owed.length === 0) return view.activeSeat;
    if (currentSeat !== null && owed.includes(currentSeat)) {
      return currentSeat;
    }
    return owed[0]!;
  }

  if (view.currentTrade) {
    const pendingResponders = view.currentTrade.toSeats
      .filter((s) => view.currentTrade!.responses[s] === 'pending')
      .sort((a, b) => a - b);
    if (pendingResponders.length > 0) {
      if (currentSeat !== null && pendingResponders.includes(currentSeat)) {
        return currentSeat;
      }
      return pendingResponders[0]!;
    }
    return view.currentTrade.fromSeat;
  }

  return view.activeSeat;
}

export function SandboxBar({
  view,
  room,
  you,
  colorBlind,
  followAction,
  seeAllHands,
  toolsOpen,
  isPreviewFrame,
  onSelectSeat,
  onToggleFollow,
  onToggleSeeAll,
  onToggleTools,
}: SandboxBarProps) {
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);
  const owing = computeSeatsOwingAction(view);

  return (
    <div
      data-testid="sandbox-bar"
      className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-sky-300/35 bg-[#0A2948] px-2 py-1 text-white"
    >
      {/* Left: Sandbox badge + seat switcher buttons */}
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span className="font-display mr-1 rounded bg-[#FFD54A] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-950">
          Sandbox
        </span>
        {seated.map((m) => {
          const seat = m.seat!;
          const selected = you.seat === seat;
          const mustAct = owing.has(seat);
          const tones = getSeatTones(m.color, colorBlind);
          const lightText = m.color !== 'white' && m.color !== 'orange';
          return (
            <button
              key={m.memberId}
              type="button"
              data-testid={`sandbox-seat-btn-${seat}`}
              onClick={() => onSelectSeat(seat)}
              style={{
                backgroundColor: tones.base,
                borderColor: selected ? '#FFD54A' : tones.dark,
              }}
              className={`font-display inline-flex items-center gap-1.5 rounded-[5px] border-2 px-2 py-0.5 text-[11px] font-extrabold transition ${
                lightText ? 'text-white' : 'text-slate-950'
              } ${selected ? 'ring-2 ring-white/90' : 'opacity-85 hover:opacity-100'}`}
            >
              <span className="max-w-[78px] truncate">{m.name}</span>
              {mustAct && (
                <span
                  data-testid={`sandbox-must-act-${seat}`}
                  title="Must act now"
                  className="inline-block h-2 w-2 rounded-full border border-slate-950 bg-[#FFD54A]"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Right: Follow, See all, Tools */}
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          data-testid="sandbox-follow-toggle"
          aria-pressed={followAction}
          onClick={() => onToggleFollow(!followAction)}
          className={`font-display rounded-[5px] border px-2 py-0.5 text-[11px] font-extrabold ${
            followAction
              ? 'border-[#FFD54A] bg-[#FFD54A] text-slate-950'
              : 'border-white/30 bg-white/10 text-white hover:bg-white/20'
          }`}
        >
          Follow {followAction ? 'ON' : 'OFF'}
        </button>

        {!isPreviewFrame && (
          <>
            <button
              type="button"
              data-testid="sandbox-see-all-toggle"
              aria-pressed={seeAllHands}
              onClick={() => onToggleSeeAll(!seeAllHands)}
              className={`font-display rounded-[5px] border px-2 py-0.5 text-[11px] font-extrabold ${
                seeAllHands
                  ? 'border-[#34D399] bg-[#10B981] text-slate-950'
                  : 'border-white/30 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              See all {seeAllHands ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              data-testid="sandbox-tools-toggle"
              aria-pressed={toolsOpen}
              onClick={onToggleTools}
              className={`font-display rounded-[5px] border px-2.5 py-0.5 text-[11px] font-extrabold ${
                toolsOpen
                  ? 'border-sky-300 bg-sky-200 text-slate-950'
                  : 'border-white/30 bg-white/10 text-white hover:bg-white/20'
              }`}
            >
              Tools {toolsOpen ? '▾' : '▸'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
