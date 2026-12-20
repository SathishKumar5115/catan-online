import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  MAX_CHAT_TEXT_LENGTH,
  RESOURCES,
  type PlayerView,
  type PublicRoomInfo,
  type PublicRoomMember,
  type RoomChatMessage,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import {
  formatAllLogEntries,
  type SeatLookupEntry,
} from '../lib/log-format.js';
import { DieFace } from './DiceWidget.js';
import { IconBank, IconChat, IconDice } from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { ResourceCard } from './ResourceIcon.js';

export function BankStrip({
  view,
  manifest,
  compact = false,
}: {
  view: PlayerView;
  manifest: ArtManifest | null;
  compact?: boolean;
}) {
  return (
    <div
      data-testid="bank-strip"
      className={`parchment-panel flex items-center justify-between gap-1 ${
        compact ? 'px-1.5 py-1' : 'px-2 py-1.5'
      }`}
      aria-label="Bank supply"
    >
      <span
        className="flex shrink-0 items-center justify-center text-slate-800"
        title="Bank"
      >
        <IconBank size={compact ? 16 : 20} />
      </span>
      <div className="flex items-center gap-1">
        {RESOURCES.map((res) => (
          <ResourceCard
            key={res}
            resource={res}
            manifest={manifest}
            count={view.bank[res]}
            size={compact ? 'xs' : 'sm'}
            dimmed={view.bank[res] === 0}
            ariaLabel={`Bank ${res}: ${view.bank[res]}`}
          />
        ))}
      </div>
      <div className="border-l border-[#C9BD9C] pl-1">
        <ResourceCard
          resource="dev-generic"
          manifest={manifest}
          count={view.devDeckCount}
          size={compact ? 'xs' : 'sm'}
          dimmed={view.devDeckCount === 0}
          ariaLabel={`Development deck: ${view.devDeckCount} remaining`}
        />
      </div>
    </div>
  );
}

export function GameLogFeed({
  view,
  room,
  viewerSeat,
  manifest,
  colorBlind,
  onOpenDiceChart,
}: {
  view: PlayerView;
  room: PublicRoomInfo;
  viewerSeat: number | null;
  manifest: ArtManifest | null;
  colorBlind: boolean;
  onOpenDiceChart: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinnedRef = useRef(true);

  const seatMap = useMemo(() => {
    const m = new Map<number, SeatLookupEntry>();
    for (const mem of room.members) {
      if (mem.seat !== null) {
        m.set(mem.seat, { seat: mem.seat, name: mem.name, color: mem.color });
      }
    }
    return m;
  }, [room.members]);

  const lines = useMemo(
    () => formatAllLogEntries(view.log, seatMap, viewerSeat),
    [view.log, seatMap, viewerSeat],
  );

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lines.length]);

  return (
    <div className="parchment-panel flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-[#C9BD9C] px-2.5 py-1">
        <span className="font-display text-xs font-extrabold uppercase tracking-wide text-slate-800">
          Game Log
        </span>
        <button
          type="button"
          data-testid="open-dice-chart-btn"
          onClick={onOpenDiceChart}
          title="Dice roll chart"
          aria-label="Open dice roll chart"
          className="inline-flex items-center gap-1 rounded bg-black/10 px-1.5 py-0.5 text-[11px] font-bold text-slate-800 hover:bg-black/15"
        >
          <IconDice size={14} />
          <span className="font-display">Dice</span>
        </button>
      </div>

      <div
        ref={scrollRef}
        data-testid="game-log-list"
        onScroll={handleScroll}
        className="flex-1 space-y-1 overflow-y-auto px-2 py-1.5 text-[12px] leading-snug text-slate-900"
      >
        {lines.map((line, idx) => {
          const prevTurn = idx > 0 ? lines[idx - 1]!.turn : line.turn;
          const showTurnDivider = idx > 0 && line.turn !== prevTurn;
          return (
            <div key={line.id}>
              {showTurnDivider && (
                <div className="my-1.5 border-t border-[#C9BD9C]" />
              )}
              <div className="block py-0.5 leading-[1.65]">
                {line.actorColor && (
                  <span className="mr-1 inline-flex align-middle">
                    <PlayerAvatar
                      color={line.actorColor}
                      colorBlind={colorBlind}
                      size={16}
                    />
                  </span>
                )}
                {line.dice && (
                  <span className="mr-1 inline-flex items-center gap-0.5 align-middle">
                    <DieFace
                      value={line.dice[0]}
                      size={16}
                      isSeven={line.dice[0] + line.dice[1] === 7}
                    />
                    <DieFace
                      value={line.dice[1]}
                      size={16}
                      isSeven={line.dice[0] + line.dice[1] === 7}
                    />
                  </span>
                )}
                <span className="align-middle">{line.text}</span>
                {line.chips &&
                  line.chips.length > 0 &&
                  line.chips.map((c) => (
                    <span
                      key={c.resource}
                      className="ml-1 inline-flex items-center gap-0.5 align-middle"
                    >
                      {c.count > 1 && (
                        <span className="font-display text-[11px] font-extrabold">
                          {c.count}×
                        </span>
                      )}
                      <ResourceCard
                        resource={c.resource}
                        manifest={manifest}
                        size="tiny"
                      />
                    </span>
                  ))}
                {line.secondaryLabel &&
                  line.secondaryChips &&
                  line.secondaryChips.length > 0 && (
                    <>
                      <span className="ml-1 align-middle text-slate-600">
                        {line.secondaryLabel}
                      </span>
                      {line.secondaryChips.map((c) => (
                        <span
                          key={c.resource}
                          className="ml-0.5 inline-flex items-center align-middle"
                        >
                          <ResourceCard
                            resource={c.resource}
                            manifest={manifest}
                            size="tiny"
                          />
                        </span>
                      ))}
                    </>
                  )}
                {line.hiddenCardIcon && (
                  <span className="ml-1 inline-flex align-middle">
                    <ResourceCard
                      resource="card-back"
                      manifest={manifest}
                      size="tiny"
                    />
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {room.notices.length > 0 && (
          <div className="mt-1 space-y-0.5 border-t border-[#C9BD9C] pt-1 text-[11px] font-semibold text-amber-900">
            {room.notices.slice(-3).map((n) => (
              <div key={n.id}>{n.message}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ChatBox({
  room,
  isSpectator,
  colorBlind,
  onSendChat,
  collapsible = true,
  defaultOpen = false,
  unread = false,
  onToggleOpen,
}: {
  room: PublicRoomInfo;
  isSpectator: boolean;
  colorBlind: boolean;
  onSendChat: (text: string) => boolean;
  collapsible?: boolean;
  defaultOpen?: boolean;
  unread?: boolean;
  onToggleOpen?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  const memberById = useMemo(() => {
    const m = new Map<string, PublicRoomMember>();
    for (const mem of room.members) m.set(mem.memberId, mem);
    return m;
  }, [room.members]);

  useEffect(() => {
    const el = listRef.current;
    if (el && (open || !collapsible)) {
      el.scrollTop = el.scrollHeight;
    }
  }, [room.chat.length, open, collapsible]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    onToggleOpen?.(next);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    if (onSendChat(clean)) setText('');
  };

  const expanded = !collapsible || open;

  return (
    <div
      className={`parchment-panel flex flex-col overflow-hidden ${
        !collapsible ? 'h-full border-0 shadow-none' : ''
      }`}
    >
      {collapsible && (
        <button
          type="button"
          data-testid="tab-chat"
          onClick={handleToggle}
          className="flex w-full items-center justify-between px-2.5 py-1.5 text-xs font-extrabold text-slate-800 hover:bg-black/5"
        >
          <span className="font-display inline-flex items-center gap-1.5 uppercase tracking-wide">
            <IconChat size={14} />
            Chat ({room.chat.length})
            {unread && !open && (
              <span
                data-testid="chat-unread-dot"
                aria-label="Unread chat messages"
                className="inline-block h-2.5 w-2.5 rounded-full bg-[#DC2626]"
              />
            )}
          </span>
          <span>{open ? '▴' : '▾'}</span>
        </button>
      )}

      {expanded && (
        <div
          className={`flex flex-col ${
            collapsible ? 'h-36 border-t border-[#C9BD9C]' : 'flex-1 min-h-0'
          }`}
        >
          <div
            ref={listRef}
            data-testid="chat-messages-list"
            className="flex-1 space-y-1 overflow-y-auto px-2.5 py-1.5 text-xs text-slate-900"
          >
            {room.chat.length === 0 ? (
              <p className="py-2 text-center text-slate-500">No messages yet.</p>
            ) : (
              room.chat.map((msg: RoomChatMessage) => {
                const mem = memberById.get(msg.memberId);
                return (
                  <div
                    key={msg.id}
                    className="flex items-start gap-1.5 break-words"
                  >
                    {mem && (
                      <PlayerAvatar
                        color={mem.color}
                        colorBlind={colorBlind}
                        size={16}
                        className="mt-0.5"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="font-display mr-1 font-extrabold text-slate-900">
                        {msg.name}:
                      </span>
                      <span>{msg.text}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {!isSpectator ? (
            <form
              onSubmit={handleSubmit}
              className="flex gap-1 border-t border-[#C9BD9C] bg-black/5 p-1.5"
            >
              <input
                type="text"
                data-testid="chat-input"
                maxLength={MAX_CHAT_TEXT_LENGTH}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Send a message…"
                aria-label="Chat message"
                className="min-w-0 flex-1 rounded-[5px] border border-[#C9BD9C] bg-[#FAF6EC] px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="chat-send-btn"
                disabled={!text.trim()}
                className="font-display rounded-[5px] bg-[#1561A8] px-2.5 py-1 text-xs font-extrabold text-white hover:bg-[#12528E] disabled:opacity-45"
              >
                Send
              </button>
            </form>
          ) : (
            <div className="border-t border-[#C9BD9C] p-1.5 text-center text-[11px] font-semibold text-slate-600">
              Spectators can read chat only.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
