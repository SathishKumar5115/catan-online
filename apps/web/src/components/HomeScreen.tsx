import { useState, type FormEvent } from 'react';
import { SHARED_ACCOUNT_NOTICE, type AuthUser } from '@catan/shared';
import { SeatMark } from './SeatMark.js';

interface HomeScreenProps {
  user: AuthUser | null;
  guestName: string;
  onGuestNameChange: (name: string) => void;
  activeRoomCode: string | null;
  colorBlind: boolean;
  creatingRoom: boolean;
  error: string | null;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenProfile: () => void;
  onOpenLeaderboard: () => void;
  onOpenAdmin: () => void;
  onOpenSettings: () => void;
}

export function HomeScreen({
  user,
  guestName,
  onGuestNameChange,
  activeRoomCode,
  colorBlind,
  creatingRoom,
  error,
  onCreateRoom,
  onJoinRoom,
  onOpenAuth,
  onOpenProfile,
  onOpenLeaderboard,
  onOpenAdmin,
  onOpenSettings,
}: HomeScreenProps) {
  const [joinCode, setJoinCode] = useState('');

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = joinCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length === 6) {
      onJoinRoom(clean);
    }
  };

  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-[#2a86c2] via-[#2272a8] to-[#1a5682] text-slate-900">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-amber-300 bg-amber-400 text-lg font-black text-slate-950 shadow"
            aria-hidden="true"
          >
            ⬡
          </span>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-white">
              Catan Online
            </h1>
            <p className="text-xs font-semibold text-sky-100">
              3–6 players · Official Base &amp; 5–6 Extension
            </p>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-2" aria-label="Main menu">
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="rounded-xl border border-white/30 bg-white/15 px-3 py-2 text-xs font-extrabold text-white backdrop-blur hover:bg-white/25"
          >
            Leaderboard
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-xl border border-white/30 bg-white/15 px-3 py-2 text-xs font-extrabold text-white backdrop-blur hover:bg-white/25"
          >
            Settings
          </button>
          {user ? (
            <>
              <button
                type="button"
                onClick={onOpenProfile}
                className="inline-flex items-center gap-2 rounded-xl border-2 border-white bg-white px-3 py-1.5 text-xs font-extrabold text-slate-900 shadow hover:bg-sky-50"
              >
                <SeatMark
                  color={user.preferredColor}
                  colorBlind={colorBlind}
                  size={18}
                />
                <span>{user.displayName}</span>
              </button>
              {user.isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="rounded-xl bg-amber-400 px-3 py-2 text-xs font-extrabold text-slate-950 shadow hover:bg-amber-300"
                >
                  Admin
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-extrabold text-slate-950 shadow hover:bg-amber-300"
            >
              Sign in / Sign up
            </button>
          )}
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-4 py-6">
        <div className="rounded-3xl border-2 border-slate-200 bg-white p-6 shadow-2xl sm:p-8">
          <div className="mb-6 text-center">
            <h2 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Trade. Build. Settle.
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-600">
              Create a private room for 3 to 6 friends or join with a 6-letter code.
            </p>
          </div>

          {activeRoomCode && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 py-3">
              <div className="text-sm font-bold text-amber-950">
                You are already in room{' '}
                <span className="font-mono font-extrabold">{activeRoomCode}</span>
              </div>
              <button
                type="button"
                onClick={() => onJoinRoom(activeRoomCode)}
                className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
              >
                Rejoin room
              </button>
            </div>
          )}

          {!user && (
            <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <label
                htmlFor="guest-name-input"
                className="mb-1 block text-xs font-extrabold uppercase tracking-wide text-slate-600"
              >
                Play as guest
              </label>
              <input
                id="guest-name-input"
                data-testid="guest-name-input"
                type="text"
                maxLength={32}
                value={guestName}
                onChange={(e) => onGuestNameChange(e.target.value)}
                placeholder="Enter your display name"
                className="w-full rounded-xl border-2 border-slate-300 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>{SHARED_ACCOUNT_NOTICE}</span>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="font-extrabold text-sky-700 underline hover:text-sky-900"
                >
                  Create account
                </button>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-bold text-red-700"
            >
              {error}
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col justify-between rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-4">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Start a new table
                </h3>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Supports 3–4 base board and 5–6 extension (Paired Players or Special Build).
                </p>
              </div>
              <button
                type="button"
                data-testid="create-room-btn"
                disabled={creatingRoom}
                onClick={onCreateRoom}
                className="mt-4 w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white shadow hover:bg-emerald-700 disabled:opacity-60"
              >
                {creatingRoom ? 'Creating room…' : 'Create Room'}
              </button>
            </div>

            <form
              onSubmit={handleJoinSubmit}
              className="flex flex-col justify-between rounded-2xl border-2 border-slate-200 bg-slate-50 p-4"
            >
              <div>
                <label
                  htmlFor="join-code-input"
                  className="text-base font-extrabold text-slate-900"
                >
                  Join with code
                </label>
                <p className="mt-1 text-xs font-medium text-slate-600">
                  Enter the 6-character code shared by your host.
                </p>
                <input
                  id="join-code-input"
                  data-testid="join-code-input"
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                    )
                  }
                  placeholder="ABCDEF"
                  className="mt-3 w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-center font-mono text-lg font-extrabold tracking-widest text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                data-testid="join-room-btn"
                disabled={joinCode.trim().length !== 6}
                className="mt-3 w-full rounded-xl bg-sky-600 px-4 py-3 text-sm font-extrabold text-white shadow hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500"
              >
                Join Room
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
