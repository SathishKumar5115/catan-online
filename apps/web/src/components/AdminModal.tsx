import { useEffect, useState, type FormEvent } from 'react';
import { MIN_PASSWORD_LENGTH, type AdminRoomInfo } from '@catan/shared';
import {
  adminResetPassword,
  ApiError,
  closeAdminRoom,
  fetchAdminRooms,
} from '../lib/api.js';

interface AdminModalProps {
  onClose: () => void;
}

export function AdminModal({ onClose }: AdminModalProps) {
  const [rooms, setRooms] = useState<AdminRoomInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [username, setUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRooms = async () => {
    setLoading(true);
    try {
      const list = await fetchAdminRooms();
      setRooms(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load rooms.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRooms();
  }, []);

  const handleCloseRoom = async (code: string) => {
    setError(null);
    try {
      await closeAdminRoom(code);
      setFeedback(`Closed room ${code}.`);
      await loadRooms();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not close room.');
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      await adminResetPassword(username.trim(), newPassword);
      setFeedback(`Password reset for ${username.trim()}.`);
      setUsername('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset failed.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Admin panel"
    >
      <div className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl border-2 border-slate-300 bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-extrabold text-slate-900">Admin Tools</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin panel"
            className="rounded-lg px-2.5 py-1 text-lg font-bold text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        {error && (
          <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
            {error}
          </p>
        )}
        {feedback && (
          <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700">
            {feedback}
          </p>
        )}

        <section className="mb-6">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
              Active Rooms
            </h3>
            <button
              type="button"
              onClick={() => void loadRooms()}
              className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
            >
              Refresh
            </button>
          </div>
          {loading ? (
            <p className="text-xs text-slate-500">Loading…</p>
          ) : rooms.length === 0 ? (
            <p className="text-xs text-slate-500">No open rooms.</p>
          ) : (
            <div className="space-y-2">
              {rooms.map((r) => (
                <div
                  key={r.roomCode}
                  className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <div className="font-mono font-extrabold text-slate-900">
                      {r.roomCode}{' '}
                      {r.sandbox && (
                        <span className="mr-1 rounded bg-amber-200 px-1.5 py-0.5 font-sans text-[10px] font-extrabold uppercase text-amber-900">
                          sandbox
                        </span>
                      )}
                      <span className="font-sans font-semibold text-slate-500">
                        ({r.status}, {r.playerCount} players, turn {r.turnNumber})
                      </span>
                    </div>
                    <div className="mt-0.5 text-slate-600">
                      {r.players.map((p) => p.name).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCloseRoom(r.roomCode)}
                    className="rounded-lg bg-red-600 px-3 py-1.5 font-bold text-white hover:bg-red-700"
                  >
                    Close
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="border-t border-slate-200 pt-4">
          <h3 className="mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-600">
            Reset Account Password (shared with Night of the Ninja)
          </h3>
          <form onSubmit={handleReset} className="space-y-2.5">
            <input
              type="text"
              required
              placeholder="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-semibold"
            />
            <input
              type="password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              placeholder={`New password (${MIN_PASSWORD_LENGTH}+ chars)`}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-semibold"
            />
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
            >
              Reset password
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
