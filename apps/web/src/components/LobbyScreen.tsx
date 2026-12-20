import { useEffect, useState, type FormEvent } from 'react';
import {
  SEAT_COLORS,
  TURN_TIMER_OPTIONS,
  type AuthUser,
  type PublicRoomInfo,
  type SeatColor,
  type TurnTimerOption,
  type UpdateRoomSettings,
  type ViewerIdentity,
} from '@catan/shared';
import { buildJoinLink } from '../lib/session.js';
import { SEAT_STYLES } from '../lib/theme.js';
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCrown,
  IconFlag,
  IconSettings,
  IconSettlement,
  IconUser,
} from './Icons.js';
import { ChatBox } from './LogChatPanel.js';
import { PlayerAvatar } from './PlayerAvatar.js';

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
  onSendChat: (text: string) => boolean;
  onClaimRejoinCode: (code: string) => void;
  onOpenSettings: () => void;
  onSandboxAddDummy?: () => void;
  onSandboxRemoveDummy?: (memberId: string) => void;
  onSandboxSetKeepOrder?: (keepLobbyOrder: boolean) => void;
}

function formatTimerOption(v: TurnTimerOption): string {
  return v === null ? 'Off' : `${v}s`;
}

/**
 * Colonist-style 3-column room lobby on blue sea surface:
 * Left: Players (n/6) + colour picker + READY tags
 * Centre: Room code + Copy link + picture-tile Settings (5-6 rule & Turn Timer stepper) + green Start button
 * Right: Room chat
 */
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
  onSendChat,
  onClaimRejoinCode,
  onOpenSettings,
  onSandboxAddDummy,
  onSandboxRemoveDummy,
  onSandboxSetKeepOrder,
}: LobbyScreenProps) {
  const me = room.members.find((m) => m.memberId === you.memberId) ?? null;
  const takenColors = new Set(
    room.members
      .filter((m) => m.memberId !== you.memberId)
      .map((m) => m.color),
  );

  const firstFreeColor = SEAT_COLORS.find((c) => !takenColors.has(c)) ?? 'red';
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

  const timerIdx = Math.max(
    0,
    TURN_TIMER_OPTIONS.indexOf(room.settings.turnTimer),
  );
  const stepTimer = (delta: number) => {
    if (!you.isHost) return;
    const nextIdx = Math.max(
      0,
      Math.min(TURN_TIMER_OPTIONS.length - 1, timerIdx + delta),
    );
    onUpdateSettings({ turnTimer: TURN_TIMER_OPTIONS[nextIdx]! });
  };

  return (
    <div className="sea-surface flex min-h-full flex-col text-slate-900">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="parchment-panel flex h-9 w-9 items-center justify-center text-[#D92B2B]">
            <IconSettlement size={22} />
          </span>
          <span className="font-display text-lg font-extrabold text-white drop-shadow">
            Catan Room Lobby
          </span>
          {room.isSandbox && (
            <span
              data-testid="sandbox-ribbon"
              className="font-display rounded-[5px] border border-[#92400E] bg-[#FFD54A] px-2.5 py-0.5 text-xs font-extrabold uppercase tracking-wider text-slate-950 shadow"
            >
              Sandbox
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Settings"
            className="round-icon-btn h-10 w-10"
          >
            <IconSettings size={18} />
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="tile-btn tile-btn-red font-display h-10 px-4 text-xs font-extrabold"
          >
            Leave
          </button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-4 px-4 pb-6 lg:grid-cols-12">
        {/* LEFT COLUMN: Players (n/6) + Join form / Colour picker */}
        <section className="flex flex-col gap-3 lg:col-span-4">
          {!me && (
            <form
              onSubmit={handleJoinSubmit}
              className="parchment-panel space-y-3 p-4"
            >
              <h2 className="font-display text-base font-extrabold text-slate-900">
                Take a seat
              </h2>
              <input
                id="lobby-name"
                data-testid="lobby-name-input"
                type="text"
                required
                maxLength={32}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Your display name"
                className="w-full rounded-[6px] border border-[#B1AA98] bg-[#FAF6EC] px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none"
              />
              <div className="grid grid-cols-3 gap-1.5">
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
                      className={`stone-panel flex items-center gap-1.5 px-2 py-1.5 text-xs font-extrabold ${
                        active ? 'ring-2 ring-[#FFD54A]' : ''
                      } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
                    >
                      <PlayerAvatar color={c} colorBlind={colorBlind} size={20} />
                      <span className="font-display">{SEAT_STYLES[c].label}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="submit"
                data-testid="lobby-join-submit"
                className="tile-btn tile-btn-green font-display h-11 w-full text-sm font-extrabold"
              >
                Join Table
              </button>
            </form>
          )}

          <div className="parchment-panel flex-1 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-extrabold text-slate-900">
                Players ({room.members.length}/6)
              </h2>
              <span className="font-display text-[11px] font-extrabold text-slate-600">
                {room.members.length >= 5 ? '5–6 Board' : 'Base Board'}
              </span>
            </div>

            <div className="space-y-2">
              {room.members.map((m) => (
                <div
                  key={m.memberId}
                  data-testid={`lobby-member-${m.name}`}
                  className={`${
                    m.memberId === you.memberId ? 'parchment-panel' : 'stone-panel'
                  } flex items-center justify-between px-2.5 py-2`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <PlayerAvatar
                      color={m.color}
                      colorBlind={colorBlind}
                      size={34}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="font-display truncate text-sm font-extrabold text-slate-900">
                          {m.name}
                        </span>
                        {m.isHost && (
                          <span title="Host" className="text-[#D97706]">
                            <IconCrown size={14} />
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] font-bold text-slate-600">
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            m.connected ? 'bg-[#16A34A]' : 'bg-[#EA580C]'
                          }`}
                        />
                        <span>{m.connected ? 'Online' : 'Reconnecting'}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {m.ready && (
                      <span className="font-display inline-flex items-center gap-0.5 rounded-[4px] bg-[#16A34A] px-2 py-0.5 text-[10px] font-extrabold uppercase text-white">
                        <IconCheck size={11} />
                        READY
                      </span>
                    )}
                    {room.isSandbox && m.isDummy && onSandboxRemoveDummy ? (
                      <button
                        type="button"
                        data-testid={`sandbox-remove-dummy-${m.name}`}
                        onClick={() => onSandboxRemoveDummy(m.memberId)}
                        aria-label={`Remove ${m.name}`}
                        className="font-display rounded bg-[#C62828] px-2 py-0.5 text-[10px] font-extrabold text-white hover:bg-[#991B1B]"
                      >
                        Remove
                      </button>
                    ) : (
                      you.isHost &&
                      !m.isHost && (
                        <button
                          type="button"
                          onClick={() => onKick(m.memberId)}
                          aria-label={`Kick ${m.name}`}
                          className="font-display rounded bg-[#C62828] px-2 py-0.5 text-[10px] font-extrabold text-white hover:bg-[#991B1B]"
                        >
                          Kick
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>

            {room.isSandbox && you.isSandboxOwner && onSandboxAddDummy && (
              <div className="mt-3">
                <button
                  type="button"
                  data-testid="sandbox-add-dummy-btn"
                  disabled={room.members.length >= 6}
                  onClick={onSandboxAddDummy}
                  className="tile-btn tile-btn-amber font-display h-10 w-full text-xs font-extrabold"
                >
                  + Add test player ({room.members.length}/6)
                </button>
              </div>
            )}

            {me && (
              <div className="mt-4 border-t border-[#C9BD9C] pt-3">
                <div className="font-display mb-1.5 text-[11px] font-extrabold uppercase text-slate-700">
                  Your Colour
                </div>
                <div className="grid grid-cols-6 gap-1.5">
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
                        title={SEAT_STYLES[c].label}
                        aria-label={`Choose ${SEAT_STYLES[c].label}`}
                        className={`flex items-center justify-center rounded-full p-1 ${
                          active
                            ? 'ring-3 ring-[#FFD54A]'
                            : taken
                              ? 'cursor-not-allowed opacity-35'
                              : 'hover:scale-105'
                        }`}
                      >
                        <PlayerAvatar
                          color={c}
                          colorBlind={colorBlind}
                          size={28}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {you.rejoinCode && (
              <div className="stone-panel mt-4 flex items-center justify-between px-3 py-2">
                <div>
                  <div className="font-display text-[10px] font-extrabold uppercase text-slate-600">
                    Rejoin Code
                  </div>
                  <div className="font-display text-sm font-extrabold tracking-widest text-slate-900">
                    {you.rejoinCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyRejoin()}
                  className="tile-btn font-display h-8 px-3 text-[11px] font-extrabold"
                >
                  {copiedRejoin ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}

            {!me && (
              <form onSubmit={handleRejoinSubmit} className="mt-3 flex gap-1.5">
                <input
                  type="text"
                  maxLength={10}
                  value={rejoinInput}
                  onChange={(e) => setRejoinInput(e.target.value.toUpperCase())}
                  placeholder="Rejoin code"
                  className="font-display min-w-0 flex-1 rounded-[5px] border border-[#B1AA98] bg-[#FAF6EC] px-2.5 py-1.5 text-xs font-extrabold"
                />
                <button
                  type="submit"
                  className="tile-btn font-display h-8 px-3 text-xs font-extrabold"
                >
                  Rejoin
                </button>
              </form>
            )}
          </div>
        </section>

        {/* CENTRE COLUMN: Room Code + Picture-tile Settings + Start Button */}
        <section className="flex flex-col gap-3 lg:col-span-4">
          <div className="parchment-panel flex flex-1 flex-col justify-between p-4">
            <div className="space-y-4">
              {/* Room Code + Copy link */}
              <div className="stone-panel flex items-center justify-between gap-2 p-3">
                <div>
                  <div className="font-display text-[10px] font-extrabold uppercase tracking-wide text-slate-600">
                    Room Code
                  </div>
                  <div className="font-display text-2xl font-extrabold tracking-widest text-[#1561A8]">
                    {room.roomCode}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="tile-btn font-display h-10 px-3.5 text-xs font-extrabold"
                >
                  {copiedLink ? 'Copied!' : 'Copy link'}
                </button>
              </div>

              {/* 5-6 Player Rule picture tiles (only when 5 or 6 seated) */}
              {room.showFiveSixRule && (
                <div>
                  <h3 className="font-display mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    5–6 Player Rule
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      data-testid="setting-56-paired"
                      disabled={!you.isHost}
                      onClick={() =>
                        onUpdateSettings({ fiveSixRule: 'paired' })
                      }
                      className={`tile-btn flex h-24 flex-col gap-1.5 p-2 text-center ${
                        room.settings.fiveSixRule === 'paired'
                          ? 'tile-btn-active'
                          : ''
                      }`}
                    >
                      <IconUser size={24} />
                      <span className="font-display text-xs font-extrabold leading-tight">
                        Paired Players
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="setting-56-specialBuild"
                      disabled={!you.isHost}
                      onClick={() =>
                        onUpdateSettings({ fiveSixRule: 'specialBuild' })
                      }
                      className={`tile-btn flex h-24 flex-col gap-1.5 p-2 text-center ${
                        room.settings.fiveSixRule === 'specialBuild'
                          ? 'tile-btn-active'
                          : ''
                      }`}
                    >
                      <IconFlag size={24} />
                      <span className="font-display text-xs font-extrabold leading-tight">
                        Special Build
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Advanced settings: Turn Timer stepper (Off, 15s, 30s, 60s, 120s) */}
              <div>
                <h3 className="font-display mb-2 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  Advanced Settings
                </h3>
                <div className="stone-panel p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-extrabold text-slate-900">
                      Turn timer
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="turn-timer-prev"
                        aria-label="Decrease turn timer"
                        disabled={!you.isHost || timerIdx <= 0}
                        onClick={() => stepTimer(-1)}
                        className="tile-btn h-9 w-9"
                      >
                        <IconChevronLeft size={16} />
                      </button>
                      <span
                        data-testid="turn-timer-value"
                        className="font-display min-w-[48px] text-center text-base font-extrabold text-slate-900"
                      >
                        {formatTimerOption(room.settings.turnTimer)}
                      </span>
                      <button
                        type="button"
                        data-testid="turn-timer-next"
                        aria-label="Increase turn timer"
                        disabled={
                          !you.isHost ||
                          timerIdx >= TURN_TIMER_OPTIONS.length - 1
                        }
                        onClick={() => stepTimer(1)}
                        className="tile-btn h-9 w-9"
                      >
                        <IconChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] font-semibold text-slate-700">
                    Each player gets this long for their turn; other steps scale from it.
                  </p>
                </div>

                {room.isSandbox &&
                  you.isSandboxOwner &&
                  onSandboxSetKeepOrder && (
                    <label className="stone-panel mt-2 flex cursor-pointer items-center justify-between gap-2 p-3">
                      <div>
                        <div className="font-display text-sm font-extrabold text-slate-900">
                          Keep lobby order
                        </div>
                        <div className="text-[11px] font-semibold text-slate-700">
                          Skip seat shuffle so lobby order determines who goes first.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        data-testid="sandbox-keep-order-toggle"
                        checked={Boolean(room.keepLobbyOrder)}
                        onChange={(e) =>
                          onSandboxSetKeepOrder(e.target.checked)
                        }
                        className="h-5 w-5 accent-[#1561A8]"
                      />
                    </label>
                  )}
              </div>
            </div>

            {/* Ready + Start buttons */}
            {me && (
              <div className="mt-5 space-y-2.5">
                <button
                  type="button"
                  data-testid="lobby-ready-btn"
                  onClick={onToggleReady}
                  className={`tile-btn font-display h-11 w-full text-sm font-extrabold ${
                    me.ready ? 'tile-btn-active' : ''
                  }`}
                >
                  {me.ready ? '✓ Ready (Click to Unready)' : 'I am Ready'}
                </button>

                {you.isHost && (
                  <div>
                    <button
                      type="button"
                      data-testid="lobby-start-btn"
                      disabled={!room.canStart || actionPending}
                      onClick={onStart}
                      className="tile-btn tile-btn-green font-display h-13 w-full text-base font-extrabold"
                    >
                      {actionPending ? 'Starting…' : 'Start Game'}
                    </button>
                    {!room.canStart && room.startDisabledReason && (
                      <p className="font-display mt-1.5 text-center text-xs font-extrabold text-[#92400E]">
                        {room.startDisabledReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Room Chat */}
        <section className="flex min-h-[300px] flex-col lg:col-span-4">
          <div className="parchment-panel flex h-full min-h-[360px] flex-col overflow-hidden">
            <div className="border-b border-[#C9BD9C] px-3 py-2">
              <h2 className="font-display text-sm font-extrabold uppercase tracking-wide text-slate-900">
                Room Chat
              </h2>
            </div>
            <div className="min-h-0 flex-1">
              <ChatBox
                room={room}
                isSpectator={!me}
                colorBlind={colorBlind}
                onSendChat={onSendChat}
                collapsible={false}
                defaultOpen
              />
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
