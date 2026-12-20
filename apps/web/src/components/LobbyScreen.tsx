import { useEffect, useState, type FormEvent } from 'react';
import {
  SEAT_COLORS,
  type AuthUser,
  type PublicRoomInfo,
  type SeatColor,
  type UpdateRoomSettings,
  type ViewerIdentity,
} from '@catan/shared';
import { buildJoinLink } from '../lib/session.js';
import { SEAT_STYLES } from '../lib/theme.js';
import { SeatMark } from './SeatMark.js';

interface LobbyScreenProps {
  room: PublicRoomInfo;
  you: ViewerIdentity;
  user: AuthUser | null;
  guestName: string;
  preferredGuestColor: SeatColor | null;
  colorBlind: boolean;
  actionPending: boolean;
  onGuestNameChange: (name: string) => void;
  onJoin: (name: string, color: SeatColor) => void;
  onLeave: () => void;
  onKick: (memberId: string) => void;
  onUpdateSettings: (patch: UpdateRoomSettings) => void;
  onToggleReady: () => void;
  onStart: () => void;
  onClaimRejoinCode: (code: string) => void;
  onOpenSettings: () => void;
}

export function LobbyScreen({
  room,
  you,
  user,
  guestName,
  preferredGuestColor,
  colorBlind,
  actionPending,
  onGuestNameChange,
  onJoin,
  onLeave,
  onKick,
  onUpdateSettings,
  onToggleReady,
  onStart,
  onClaimRejoinCode,
  onOpenSettings,
}: LobbyScreenProps) {
  const me = room.members.find((m) => m.memberId === you.memberId) ?? null;
  const takenColors = new Set(
    room.members
      .filter((m) => m.memberId !== you.memberId)
      .map((m) => m.color),
  );

  const firstFreeColor =
    SEAT_COLORS.find((c) => !takenColors.has(c)) ?? 'red';
  const defaultColor: SeatColor =
    me?.color ??
    (user && !takenColors.has(user.preferredColor)
      ? user.preferredColor
      : preferredGuestColor && !takenColors.has(preferredGuestColor)
        ? preferredGuestColor
        : firstFreeColor);

  const [nameInput, setNameInput] = useState(
    me?.name ?? user?.displayName ?? guestName,
  );
  const [selectedColor, setSelectedColor] = useState<SeatColor>(defaultColor);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedRejoin, setCopiedRejoin] = useState(false);
  const [rejoinInput, setRejoinInput] = useState('');

  useEffect(() => {
    if (me) {
      setNameInput(me.name);
      setSelectedColor(me.color);
    } else if (takenColors.has(selectedColor)) {
      setSelectedColor(firstFreeColor);
    }
  }, [me?.name, me?.color, firstFreeColor]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(buildJoinLink(room.roomCode));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleCopyRejoin = async () => {
    if (!you.rejoinCode) return;
    try {
      await navigator.clipboard.writeText(you.rejoinCode);
      setCopiedRejoin(true);
      window.setTimeout(() => setCopiedRejoin(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) return;
    if (!user) onGuestNameChange(clean);
    onJoin(clean, selectedColor);
  };

  const handlePickColor = (c: SeatColor) => {
    if (takenColors.has(c)) return;
    setSelectedColor(c);
    if (me) {
      onJoin(me.name, c);
    }
  };

  const handleRejoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = rejoinInput.trim().toUpperCase();
    if (clean.length >= 4) {
      onClaimRejoinCode(clean);
      setRejoinInput('');
    }
  };

  return (
    <div className="flex min-h-full flex-col bg-[#e8f1f8]">
      <header className="border-b border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-sky-600 px-3 py-1 font-mono text-lg font-extrabold tracking-widest text-white">
              {room.roomCode}
            </span>
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="rounded-xl border-2 border-slate-300 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-800 hover:bg-slate-50"
            >
              {copiedLink ? 'Link copied!' : 'Copy link'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSettings}
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Settings
            </button>
            <button
              type="button"
              onClick={onLeave}
              className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-extrabold text-red-700 hover:bg-red-100"
            >
              Leave
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-5xl flex-1 gap-5 p-4 lg:grid-cols-12">
        {/* Left: Players + Join/Colour */}
        <section className="space-y-4 lg:col-span-7">
          {!me && (
            <form
              onSubmit={handleJoinSubmit}
              className="rounded-2xl border-2 border-sky-300 bg-white p-5 shadow-sm"
            >
              <h2 className="text-lg font-extrabold text-slate-900">
                Take a seat in {room.roomCode}
              </h2>
              <div className="mt-3 space-y-3">
                <div>
                  <label
                    htmlFor="lobby-name"
                    className="mb-1 block text-xs font-bold uppercase text-slate-600"
                  >
                    Your name
                  </label>
                  <input
                    id="lobby-name"
                    data-testid="lobby-name-input"
                    type="text"
                    required
                    maxLength={32}
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Display name"
                    className="w-full rounded-xl border-2 border-slate-300 px-3 py-2 text-sm font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-bold uppercase text-slate-600">
                    Choose colour
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {SEAT_COLORS.map((c) => {
                      const disabled = takenColors.has(c);
                      const active = selectedColor === c;
                      return (
                        <button
                          key={c}
                          type="button"
                          disabled={disabled}
                          data-testid={`pick-color-${c}`}
                          onClick={() => handlePickColor(c)}
                          className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-xs font-extrabold ${
                            active
                              ? 'border-sky-600 bg-sky-50 text-slate-900'
                              : disabled
                                ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-50'
                                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <SeatMark color={c} colorBlind={colorBlind} size={20} />
                          <span>{SEAT_STYLES[c].label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="submit"
                  data-testid="lobby-join-submit"
                  className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-extrabold text-white shadow hover:bg-emerald-700"
                >
                  Join Table
                </button>
              </div>
            </form>
          )}

          <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-slate-900">
                Players ({room.members.length}/6)
              </h2>
              <span className="text-xs font-semibold text-slate-500">
                {room.members.length >= 5
                  ? '5–6 Player Board (30 hexes)'
                  : 'Base Board (19 hexes)'}
              </span>
            </div>

            <div className="space-y-2">
              {room.members.map((m) => (
                <div
                  key={m.memberId}
                  data-testid={`lobby-member-${m.name}`}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-2.5">
                    <SeatMark
                      color={m.color}
                      colorBlind={colorBlind}
                      size={26}
                    />
                    <div>
                      <div className="flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
                        <span>{m.name}</span>
                        {m.isHost && (
                          <span
                            title="Host"
                            className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-950"
                          >
                            ★ Host
                          </span>
                        )}
                        {m.memberId === you.memberId && (
                          <span className="text-xs font-bold text-sky-700">
                            (You)
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            m.connected ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                        />
                        <span>{m.connected ? 'Connected' : 'Reconnecting'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${
                        m.ready
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {m.ready ? '✓ Ready' : 'Not ready'}
                    </span>
                    {you.isHost && !m.isHost && (
                      <button
                        type="button"
                        onClick={() => onKick(m.memberId)}
                        aria-label={`Kick ${m.name}`}
                        className="rounded-lg border border-red-200 bg-white px-2 py-1 text-xs font-bold text-red-700 hover:bg-red-50"
                      >
                        Kick
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {me && (
              <div className="mt-4 border-t border-slate-200 pt-4">
                <span className="mb-2 block text-xs font-bold uppercase text-slate-600">
                  Your seat colour
                </span>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {SEAT_COLORS.map((c) => {
                    const taken = takenColors.has(c);
                    const active = me.color === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={taken}
                        data-testid={`lobby-color-${c}`}
                        onClick={() => handlePickColor(c)}
                        aria-label={`Choose ${SEAT_STYLES[c].label}`}
                        className={`flex flex-col items-center gap-1 rounded-xl border-2 py-2 text-[11px] font-extrabold ${
                          active
                            ? 'border-sky-600 bg-sky-50 text-slate-900'
                            : taken
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 opacity-45'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <SeatMark color={c} colorBlind={colorBlind} size={22} />
                        <span>{SEAT_STYLES[c].label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Settings + Actions + Rejoin code */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-extrabold text-slate-900">
              Room Settings{' '}
              {!you.isHost && (
                <span className="text-xs font-semibold text-slate-500">
                  (Host controls)
                </span>
              )}
            </h2>

            <div className="space-y-3 text-sm">
              {room.showFiveSixRule && (
                <div>
                  <label
                    htmlFor="setting-56-rule"
                    className="mb-1 block text-xs font-bold uppercase text-slate-600"
                  >
                    5–6 Player Turn Rule
                  </label>
                  <select
                    id="setting-56-rule"
                    data-testid="setting-56-rule"
                    disabled={!you.isHost}
                    value={room.settings.fiveSixRule}
                    onChange={(e) =>
                      onUpdateSettings({
                        fiveSixRule: e.target.value as 'paired' | 'specialBuild',
                      })
                    }
                    className="w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 disabled:bg-slate-100"
                  >
                    <option value="paired">
                      Paired Players (Official 2021+)
                    </option>
                    <option value="specialBuild">
                      Special Build Phase (Classic / Colonist)
                    </option>
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="setting-turn-timer"
                  className="mb-1 block text-xs font-bold uppercase text-slate-600"
                >
                  Turn Timer
                </label>
                <select
                  id="setting-turn-timer"
                  disabled={!you.isHost}
                  value={
                    room.settings.turnTimer === null
                      ? 'off'
                      : String(room.settings.turnTimer)
                  }
                  onChange={(e) =>
                    onUpdateSettings({
                      turnTimer:
                        e.target.value === 'off'
                          ? null
                          : (Number(e.target.value) as 60 | 90 | 120),
                    })
                  }
                  className="w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 disabled:bg-slate-100"
                >
                  <option value="off">Off (casual friends)</option>
                  <option value="60">60 seconds (30s quick phases)</option>
                  <option value="90">90 seconds (30s quick phases)</option>
                  <option value="120">120 seconds (30s quick phases)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="setting-setup-timer"
                  className="mb-1 block text-xs font-bold uppercase text-slate-600"
                >
                  Setup Placement Timer
                </label>
                <select
                  id="setting-setup-timer"
                  disabled={!you.isHost}
                  value={
                    room.settings.setupTimer === null
                      ? 'off'
                      : String(room.settings.setupTimer)
                  }
                  onChange={(e) =>
                    onUpdateSettings({
                      setupTimer:
                        e.target.value === 'off' ? null : 90,
                    })
                  }
                  className="w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 disabled:bg-slate-100"
                >
                  <option value="off">Off</option>
                  <option value="90">90 seconds per piece</option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
                <span className="text-xs font-bold text-slate-700">
                  Pause trade offers by default
                </span>
                <input
                  type="checkbox"
                  disabled={!you.isHost}
                  checked={room.settings.pauseOffersDefault}
                  onChange={(e) =>
                    onUpdateSettings({ pauseOffersDefault: e.target.checked })
                  }
                  className="h-4 w-4 accent-sky-600"
                />
              </label>
            </div>

            {me && (
              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  data-testid="lobby-ready-btn"
                  onClick={onToggleReady}
                  className={`w-full rounded-xl py-3 text-sm font-extrabold shadow ${
                    me.ready
                      ? 'border-2 border-emerald-600 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-sky-600 text-white hover:bg-sky-700'
                  }`}
                >
                  {me.ready ? '✓ Ready (click to unready)' : 'I am Ready'}
                </button>

                {you.isHost && (
                  <div>
                    <button
                      type="button"
                      data-testid="lobby-start-btn"
                      disabled={!room.canStart || actionPending}
                      onClick={onStart}
                      className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white shadow hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
                    >
                      {actionPending ? 'Starting…' : 'Start Game'}
                    </button>
                    {!room.canStart && room.startDisabledReason && (
                      <p className="mt-1.5 text-center text-xs font-bold text-amber-800">
                        {room.startDisabledReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {you.rejoinCode && (
            <div className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold uppercase text-slate-500">
                    Your rejoin code
                  </div>
                  <div className="font-mono text-base font-extrabold tracking-widest text-slate-900">
                    {you.rejoinCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyRejoin()}
                  className="rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
                >
                  {copiedRejoin ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Save this code if you switch devices mid-game.
              </p>
            </div>
          )}

          {!me && (
            <form
              onSubmit={handleRejoinSubmit}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <label
                htmlFor="rejoin-code-input"
                className="mb-1 block text-xs font-bold uppercase text-slate-500"
              >
                Reclaim seat from another device
              </label>
              <div className="flex gap-2">
                <input
                  id="rejoin-code-input"
                  type="text"
                  maxLength={10}
                  value={rejoinInput}
                  onChange={(e) => setRejoinInput(e.target.value.toUpperCase())}
                  placeholder="Rejoin code"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 font-mono text-sm font-bold"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-slate-700"
                >
                  Rejoin
                </button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
