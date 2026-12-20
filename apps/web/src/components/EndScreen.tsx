import {
  totalResources,
  type PlayerView,
  type PublicRoomInfo,
  type ViewerIdentity,
} from '@catan/shared';
import { DiceChart } from './DiceChartModal.js';
import { SeatMark } from './SeatMark.js';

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
      className="min-h-full overflow-y-auto bg-gradient-to-b from-[#2375ad] to-[#174d73] p-4 sm:p-6"
    >
      <div className="mx-auto max-w-4xl space-y-5 rounded-3xl border-2 border-slate-200 bg-white p-5 shadow-2xl sm:p-7">
        {/* Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            {winnerMember && (
              <SeatMark
                color={winnerMember.color}
                colorBlind={colorBlind}
                size={44}
              />
            )}
            <div>
              <h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
                {endedByHost
                  ? 'Game ended by the host'
                  : winnerMember
                    ? `${winnerMember.name} wins!`
                    : 'Game Over'}
              </h1>
              {view && (
                <p className="text-xs font-semibold text-slate-500">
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
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
              >
                {actionPending ? 'Starting…' : 'Rematch'}
              </button>
            )}
            <button
              type="button"
              data-testid="end-leave-btn"
              onClick={onLeave}
              className="rounded-xl border-2 border-slate-300 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-700 hover:bg-slate-50"
            >
              Leave
            </button>
          </div>
        </div>

        {/* Points breakdown per player with revealed VP cards */}
        {view && (
          <section>
            <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-slate-600">
              Final Standings &amp; Points by Source
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase text-slate-500">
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
                        className={`border-b border-slate-100 font-bold ${
                          view.winner === seat && !endedByHost
                            ? 'bg-amber-50'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <span className="inline-flex items-center gap-2">
                            <SeatMark
                              color={m.color}
                              colorBlind={colorBlind}
                              size={20}
                            />
                            <span className="text-slate-900">{m.name}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-base font-extrabold text-slate-900">
                          {total}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700">
                          {settlements}
                        </td>
                        <td className="py-2.5 px-2 text-right text-slate-700">
                          {cities * 2} ({cities})
                        </td>
                        <td className="py-2.5 px-2 text-right text-purple-700">
                          {vpCards}
                        </td>
                        <td className="py-2.5 px-2 text-right text-amber-700">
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
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-slate-600">
                Dice Distribution
              </h2>
              <DiceChart histogram={view.diceHistogram} />
            </section>

            {view.finalStats && (
              <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <h2 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-slate-600">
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
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 font-semibold"
                      >
                        <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-900">
                          <SeatMark
                            color={m.color}
                            colorBlind={colorBlind}
                            size={16}
                          />
                          {m.name}
                        </span>
                        <span className="text-emerald-700">
                          +{gained} gained (prod {totalResources(st.gainedBySource.production)})
                        </span>
                        <span className="text-red-700">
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
