import { useEffect, useState } from 'react';
import type { LeaderboardResponse, LeaderboardSort } from '@catan/shared';
import { fetchLeaderboard } from '../lib/api.js';
import { SeatMark } from './SeatMark.js';

interface LeaderboardModalProps {
  colorBlind: boolean;
  onClose: () => void;
}

export function LeaderboardModal({
  colorBlind,
  onClose,
}: LeaderboardModalProps) {
  const [sort, setSort] = useState<LeaderboardSort>('wins');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void fetchLeaderboard(sort)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active)
          setError(err instanceof Error ? err.message : 'Failed to load.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sort]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Leaderboard"
    >
      <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border-2 border-slate-300 bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-slate-900">
            Catan Leaderboard
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboard"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        <div className="mb-4 flex gap-2">
          <button
            type="button"
            onClick={() => setSort('wins')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold ${
              sort === 'wins'
                ? 'bg-sky-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Most Wins
          </button>
          <button
            type="button"
            onClick={() => setSort('winRate')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-extrabold ${
              sort === 'winRate'
                ? 'bg-sky-600 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Win Rate (5+ games)
          </button>
        </div>

        {loading && (
          <p className="py-6 text-center text-sm text-slate-500">Loading…</p>
        )}
        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
            {error}
          </p>
        )}

        {!loading && !error && data && data.entries.length === 0 && (
          <p className="py-6 text-center text-sm text-slate-500">
            No completed games recorded yet.
          </p>
        )}

        {!loading && !error && data && data.entries.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
                <th className="py-2 pr-2">#</th>
                <th className="py-2">Player</th>
                <th className="py-2 text-right">Wins</th>
                <th className="py-2 text-right">Games</th>
                <th className="py-2 text-right">Win %</th>
                <th className="py-2 text-right">VP</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((row, idx) => (
                <tr
                  key={row.profileId}
                  className="border-b border-slate-100 font-semibold text-slate-800"
                >
                  <td className="py-2 pr-2 font-mono text-xs text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="py-2">
                    <span className="inline-flex items-center gap-2">
                      <SeatMark
                        color={row.preferredColor}
                        colorBlind={colorBlind}
                        size={18}
                      />
                      <span>{row.displayName}</span>
                    </span>
                  </td>
                  <td className="py-2 text-right font-extrabold text-emerald-700">
                    {row.wins}
                  </td>
                  <td className="py-2 text-right">{row.gamesPlayed}</td>
                  <td className="py-2 text-right">{row.winRate}%</td>
                  <td className="py-2 text-right text-amber-700">
                    {row.totalPoints}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
