import { useEffect, useState, type FormEvent } from 'react';
import {
  SEAT_COLORS,
  SHARED_ACCOUNT_NOTICE,
  type AuthUser,
  type MyStatsResponse,
  type SeatColor,
} from '@catan/shared';
import {
  ApiError,
  fetchMyStats,
  logoutAccount,
  updateMyProfile,
} from '../lib/api.js';
import { SEAT_STYLES } from '../lib/theme.js';
import { SeatMark } from './SeatMark.js';

interface ProfileModalProps {
  user: AuthUser;
  colorBlind: boolean;
  onUpdated: (user: AuthUser) => void;
  onLoggedOut: () => void;
  onClose: () => void;
}

export function ProfileModal({
  user,
  colorBlind,
  onUpdated,
  onLoggedOut,
  onClose,
}: ProfileModalProps) {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [preferredColor, setPreferredColor] = useState<SeatColor>(
    user.preferredColor,
  );
  const [statsData, setStatsData] = useState<MyStatsResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchMyStats()
      .then((res) => {
        if (active) setStatsData(res);
      })
      .catch(() => {
        // Stats optional if DB unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const updated = await updateMyProfile({
        displayName: displayName.trim(),
        preferredColor,
      });
      onUpdated(updated);
      setStatusMsg('Profile saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutAccount();
    } finally {
      onLoggedOut();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Player profile"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border-2 border-slate-300 bg-white p-6 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-slate-900">Your Profile</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        <p className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900">
          {SHARED_ACCOUNT_NOTICE}
        </p>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label
              htmlFor="profile-display-name"
              className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-600"
            >
              Display name
            </label>
            <input
              id="profile-display-name"
              type="text"
              required
              maxLength={32}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-600">
              Preferred Catan colour
            </span>
            <div className="grid grid-cols-3 gap-2">
              {SEAT_COLORS.map((c) => {
                const selected = preferredColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setPreferredColor(c)}
                    className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-xs font-bold ${
                      selected
                        ? 'border-sky-600 bg-sky-50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <SeatMark color={c} colorBlind={colorBlind} size={20} />
                    <span>{SEAT_STYLES[c].label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
              {error}
            </p>
          )}
          {statusMsg && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
              {statusMsg}
            </p>
          )}

          <div className="flex items-center justify-between gap-3">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-extrabold text-white shadow hover:bg-sky-700 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save profile'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border-2 border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100"
            >
              Sign out
            </button>
          </div>
        </form>

        {statsData && (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <h3 className="mb-2 text-sm font-extrabold uppercase tracking-wide text-slate-600">
              Catan Career Stats
            </h3>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-slate-100 p-2.5">
                <div className="text-lg font-extrabold text-slate-900">
                  {statsData.stats.gamesPlayed}
                </div>
                <div className="text-[11px] font-semibold text-slate-600">
                  Games
                </div>
              </div>
              <div className="rounded-xl bg-slate-100 p-2.5">
                <div className="text-lg font-extrabold text-emerald-700">
                  {statsData.stats.wins}
                </div>
                <div className="text-[11px] font-semibold text-slate-600">
                  Wins ({statsData.stats.winRate}%)
                </div>
              </div>
              <div className="rounded-xl bg-slate-100 p-2.5">
                <div className="text-lg font-extrabold text-amber-700">
                  {statsData.stats.totalPoints}
                </div>
                <div className="text-[11px] font-semibold text-slate-600">
                  Total VP
                </div>
              </div>
            </div>

            {statsData.recentMatches.length > 0 && (
              <div className="mt-4 space-y-1.5">
                <div className="text-xs font-bold text-slate-500">
                  Recent matches
                </div>
                {statsData.recentMatches.slice(0, 5).map((m) => (
                  <div
                    key={m.matchId}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  >
                    <span className="font-bold text-slate-800">
                      {m.won ? 'Win' : 'Played'} · {m.finalPoints} VP ({m.seats}p)
                    </span>
                    <span className="text-slate-500">
                      {m.turns} turns · {new Date(m.playedAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
