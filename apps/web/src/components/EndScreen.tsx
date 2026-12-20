import {
  totalResources,
  type PlayerView,
  type PublicRoomInfo,
  type ViewerIdentity,
} from '@catan/shared';
import { DiceChart } from './DiceChartModal.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface EndScreenProps {
  view: PlayerView | null;
  room: PublicRoomInfo;
  you: ViewerIdentity;
  colorBlind: boolean;
  actionPending: boolean;
  onRematch: () => void;
  onLeave: () => void;
}

export function EndScreen({
  view,
  room,
  you,
  colorBlind,
  actionPending,
  onRematch,
  onLeave,
}: EndScreenProps) {
  const endedByHost = room.stage === 'ENDED_BY_HOST';
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => {
      const pa = view?.players.find((p) => p.seat === a.seat);
      const pb = view?.players.find((p) => p.seat === b.seat);
      const ptsA = pa?.totalPoints ?? pa?.publicPoints ?? 0;
      const ptsB = pb?.totalPoints ?? pb?.publicPoints ?? 0;
      return ptsB - ptsA;
    });

  const winnerMember =
    !endedByHost && view && view.winner !== null
      ? room.members.find((m) => m.seat === view.winner) ?? null
      : null;

  return (
    <div
      data-testid="end-screen"
      className="sea-surface min-h-full overflow-y-auto p-4 sm:p-6"
    >
      <div className="parchment-panel mx-auto max-w-4xl space-y-5 p-5 shadow-2xl sm:p-7">
        {/* Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#C9BD9C] pb-4">
          <div className="flex items-center gap-3">
            {winnerMember && (
              <PlayerAvatar
                color={winnerMember.color}
                colorBlind={colorBlind}
                size={52}
              />
            )}
            <div>
              <h1 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl">
                {endedByHost
                  ? 'Game ended by the host'
                  : winnerMember
                    ? `${winnerMember.name} wins!`
                    : 'Game Over'}
              </h1>
              {view && (
                <p className="font-display text-xs font-bold text-slate-600">
                  {view.turnNumber} turns ·{' '}
                  {view.config.layout === 'ext56' ? '5–6 board' : 'Base board'}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {you.isHost && (
              <button
                type="button"
                data-testid="end-rematch-btn"
                disabled={actionPending}
                onClick={onRematch}
                className="tile-btn tile-btn-green font-display h-11 px-5 text-sm font-extrabold"
              >
                {actionPending ? 'Starting…' : 'Rematch'}
              </button>
            )}
            <button
              type="button"
              data-testid="end-leave-btn"
              onClick={onLeave}
              className="tile-btn font-display h-11 px-4 text-sm font-extrabold"
            >
              Leave
            </button>
          </div>
        </div>

        {/* Standings by source with revealed VP cards */}
        {view && (
          <section>
            <h2 className="font-display mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
              Final Standings &amp; Points by Source
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="font-display border-b border-[#C9BD9C] text-[11px] font-extrabold uppercase text-slate-600">
                    <th className="py-2 pr-3">Player</th>
                    <th className="py-2 px-2 text-right">Total VP</th>
                    <th className="py-2 px-2 text-right">Settlements</th>
                    <th className="py-2 px-2 text-right">Cities</th>
                    <th className="py-2 px-2 text-right">VP Cards</th>
                    <th className="py-2 px-2 text-right">Awards</th>
                  </tr>
                </thead>
                <tbody>
                  {seated.map((m) => {
                    const seat = m.seat!;
                    const p = view.players.find((pl) => pl.seat === seat);
                    if (!p) return null;
                    const settlements = 5 - p.piecesLeft.settlements;
                    const cities = 4 - p.piecesLeft.cities;
                    const vpCards = p.victoryPointCards ?? 0;
                    const lr = view.longestRoad.holder === seat ? 2 : 0;
                    const la = view.largestArmy.holder === seat ? 2 : 0;
                    const total = p.totalPoints ?? p.publicPoints;
                    return (
                      <tr
                        key={m.memberId}
                        className={`border-b border-[#D5CAAE] font-bold ${
                          view.winner === seat && !endedByHost
                            ? 'bg-[#FFD54A]/25'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-2">
                            <PlayerAvatar
                              color={m.color}
                              colorBlind={colorBlind}
                              size={24}
                            />
                            <span className="font-display font-extrabold text-slate-900">
                              {m.name}
                            </span>
                          </span>
                        </td>
                        <td className="font-display py-2.5 px-2 text-right text-base font-extrabold text-slate-900">
                          {total}
                        </td>
                        <td className="font-display py-2.5 px-2 text-right text-slate-800">
                          {settlements}
                        </td>
                        <td className="font-display py-2.5 px-2 text-right text-slate-800">
                          {cities * 2} ({cities})
                        </td>
                        <td className="font-display py-2.5 px-2 text-right text-[#6D28D9]">
                          {vpCards}
                        </td>
                        <td className="font-display py-2.5 px-2 text-right text-[#92400E]">
                          {lr + la > 0
                            ? [
                                lr > 0 ? 'Road +2' : null,
                                la > 0 ? 'Army +2' : null,
                              ]
                                .filter(Boolean)
                                .join(', ')
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Dice chart + Final stats */}
        {view && (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="stone-panel p-4">
              <h2 className="font-display mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                Dice Distribution
              </h2>
              <DiceChart histogram={view.diceHistogram} />
            </section>

            {view.finalStats && (
              <section className="stone-panel p-4">
                <h2 className="font-display mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Resources Gained &amp; Lost
                </h2>
                <div className="space-y-2 text-xs">
                  {seated.map((m) => {
                    const st = view.finalStats?.[m.seat!];
                    if (!st) return null;
                    const gained =
                      totalResources(st.gainedBySource.setup) +
                      totalResources(st.gainedBySource.production) +
                      totalResources(st.gainedBySource.bankTrade) +
                      totalResources(st.gainedBySource.playerTrade) +
                      totalResources(st.gainedBySource.steal) +
                      totalResources(st.gainedBySource.monopoly) +
                      totalResources(st.gainedBySource.yearOfPlenty);
                    const lost =
                      totalResources(st.lostToDiscard) +
                      totalResources(st.lostToSteal);
                    return (
                      <div
                        key={m.memberId}
                        className="parchment-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2 font-semibold"
                      >
                        <span className="font-display inline-flex items-center gap-1.5 font-extrabold text-slate-900">
                          <PlayerAvatar
                            color={m.color}
                            colorBlind={colorBlind}
                            size={20}
                          />
                          {m.name}
                        </span>
                        <span className="font-display font-extrabold text-[#15803D]">
                          +{gained} gained (prod{' '}
                          {totalResources(st.gainedBySource.production)})
                        </span>
                        <span className="font-display font-extrabold text-[#C62828]">
                          −{lost} lost
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
