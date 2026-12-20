import { useState, type FormEvent } from 'react';
import { SHARED_ACCOUNT_NOTICE, type AuthUser } from '@catan/shared';
import {
  IconCrown,
  IconDice,
  IconSettings,
  IconSettlement,
  IconTrophy,
  IconUser,
} from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';

interface HomeScreenProps {
  user: AuthUser | null;
  canSandbox: boolean;
  guestName: string;
  onGuestNameChange: (name: string) => void;
  activeRoomCode: string | null;
  colorBlind: boolean;
  creatingRoom: boolean;
  error: string | null;
  onCreateRoom: () => void;
  onCreateSandbox: () => void;
  onJoinRoom: (code: string) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenProfile: () => void;
  onOpenLeaderboard: () => void;
  onOpenAdmin: () => void;
  onOpenSettings: () => void;
}

export function HomeScreen({
  user,
  canSandbox,
  guestName,
  onGuestNameChange,
  activeRoomCode,
  colorBlind,
  creatingRoom,
  error,
  onCreateRoom,
  onCreateSandbox,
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
    <div className="sea-surface flex min-h-full flex-col text-slate-900">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4">
        <div className="flex items-center gap-3">
          <span
            className="parchment-panel flex h-11 w-11 items-center justify-center text-[#D92B2B]"
            aria-hidden="true"
          >
            <IconSettlement size={26} />
          </span>
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-white drop-shadow">
              Catan Online
            </h1>
            <p className="font-display text-xs font-bold text-sky-100">
              3–6 Players · Base &amp; 5–6 Extension
            </p>
          </div>
        </div>

        <nav className="flex items-center gap-2.5" aria-label="Main menu">
          <button
            type="button"
            onClick={onOpenLeaderboard}
            title="Leaderboard"
            aria-label="Leaderboard"
            className="round-icon-btn h-11 w-11"
          >
            <IconTrophy size={20} />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Settings"
            className="round-icon-btn h-11 w-11"
          >
            <IconSettings size={20} />
          </button>
          {user ? (
            <>
              <button
                type="button"
                onClick={onOpenProfile}
                title={`Profile (${user.displayName})`}
                aria-label={`Profile (${user.displayName})`}
                className="round-icon-btn h-11 w-11 overflow-hidden !p-0"
              >
                <PlayerAvatar
                  color={user.preferredColor}
                  colorBlind={colorBlind}
                  size={40}
                />
              </button>
              {user.isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  title="Admin tools"
                  aria-label="Admin"
                  className="round-icon-btn h-11 w-11 !bg-[#FFD54A]"
                >
                  <IconCrown size={20} />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              title="Sign in or sign up"
              aria-label="Sign in / Sign up"
              className="round-icon-btn h-11 w-11"
            >
              <IconUser size={20} />
            </button>
          )}
        </nav>
      </header>

      <main
        className={`mx-auto flex w-full flex-1 flex-col justify-center px-4 py-6 ${
          canSandbox ? 'max-w-3xl' : 'max-w-2xl'
        }`}
      >
        <div className="parchment-panel p-6 sm:p-7">
          <div className="mb-5 text-center">
            <h2 className="font-display text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Trade. Build. Settle.
            </h2>
            <p className="mt-1 text-xs font-semibold text-slate-700">
              Private rooms for 3 to 6 friends on laptop, tablet or phone.
            </p>
          </div>

          {activeRoomCode && (
            <div className="stone-panel mb-4 flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <span className="font-display text-sm font-extrabold text-slate-900">
                Active room: {activeRoomCode}
              </span>
              <button
                type="button"
                onClick={() => onJoinRoom(activeRoomCode)}
                className="tile-btn tile-btn-amber font-display h-9 px-4 text-xs font-extrabold"
              >
                Rejoin Room
              </button>
            </div>
          )}

          {!user && (
            <div className="stone-panel mb-5 p-3.5">
              <label
                htmlFor="guest-name-input"
                className="font-display mb-1 block text-xs font-extrabold uppercase tracking-wide text-slate-700"
              >
                Guest display name
              </label>
              <input
                id="guest-name-input"
                data-testid="guest-name-input"
                type="text"
                maxLength={32}
                value={guestName}
                onChange={(e) => onGuestNameChange(e.target.value)}
                placeholder="Enter your name"
                className="w-full rounded-[6px] border border-[#B1AA98] bg-[#FAF6EC] px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-slate-700">
                <span>{SHARED_ACCOUNT_NOTICE}</span>
                <button
                  type="button"
                  onClick={() => onOpenAuth('signup')}
                  className="font-display font-extrabold text-[#1561A8] underline"
                >
                  Sign in / Sign up
                </button>
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="mb-4 rounded-[6px] border border-[#C62828] bg-[#FDECEC] px-3 py-2 text-xs font-bold text-[#991B1B]"
            >
              {error}
            </p>
          )}

          {/* Big square tiles for Create Room, Join Room, and admin-only Sandbox */}
          <div
            className={`grid gap-4 ${canSandbox ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}
          >
            <button
              type="button"
              data-testid="create-room-btn"
              disabled={creatingRoom}
              onClick={onCreateRoom}
              className="tile-btn tile-btn-green flex h-44 w-full flex-col items-center justify-center gap-3 p-5"
            >
              <IconDice size={44} />
              <span className="font-display text-lg font-extrabold">
                {creatingRoom ? 'Creating…' : 'Create Room'}
              </span>
              <span className="text-xs font-semibold opacity-85">
                3–6 players · Host a private table
              </span>
            </button>

            <form
              onSubmit={handleJoinSubmit}
              className="stone-panel flex h-44 flex-col items-center justify-between p-4"
            >
              <label
                htmlFor="join-code-input"
                className="font-display text-base font-extrabold text-slate-900"
              >
                Join Room
              </label>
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
                className="font-display w-full rounded-[6px] border border-[#B1AA98] bg-[#FAF6EC] px-3 py-2 text-center text-xl font-extrabold tracking-widest text-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="join-room-btn"
                disabled={joinCode.trim().length !== 6}
                className="tile-btn font-display h-11 w-full text-sm font-extrabold"
              >
                Join Table
              </button>
            </form>

            {canSandbox && (
              <button
                type="button"
                data-testid="create-sandbox-btn"
                disabled={creatingRoom}
                onClick={onCreateSandbox}
                className="tile-btn tile-btn-amber flex h-44 w-full flex-col items-center justify-center gap-3 p-5"
              >
                <IconCrown size={44} />
                <span className="font-display text-lg font-extrabold">
                  Sandbox
                </span>
                <span className="text-xs font-semibold opacity-90">
                  Admin test table · Control all seats
                </span>
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
