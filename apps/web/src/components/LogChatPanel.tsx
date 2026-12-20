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
import { ResourceCard } from './ResourceIcon.js';
import { SeatMark } from './SeatMark.js';

interface LogChatPanelProps {
  view: PlayerView;
  room: PublicRoomInfo;
  viewerSeat: number | null;
  isSpectator: boolean;
  manifest: ArtManifest | null;
  colorBlind: boolean;
  activeTab: 'log' | 'chat';
  unreadChat: boolean;
  onTabChange: (tab: 'log' | 'chat') => void;
  onSendChat: (text: string) => boolean;
  onOpenDiceChart: () => void;
  showBankInHeader?: boolean;
}

export function BankStrip({
  view,
  manifest,
}: {
  view: PlayerView;
  manifest: ArtManifest | null;
}) {
  return (
    <div
      data-testid="bank-strip"
      className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2"
      aria-label="Bank supply"
    >
      <div className="flex items-center gap-2">
        {RESOURCES.map((res) => (
          <ResourceCard
            key={res}
            resource={res}
            manifest={manifest}
            count={view.bank[res]}
            size="sm"
            dimmed={view.bank[res] === 0}
            ariaLabel={`Bank ${res}: ${view.bank[res]}`}
          />
        ))}
      </div>
      <div className="border-l border-slate-200 pl-2">
        <ResourceCard
          resource="dev-generic"
          manifest={manifest}
          count={view.devDeckCount}
          size="sm"
          dimmed={view.devDeckCount === 0}
          ariaLabel={`Development deck: ${view.devDeckCount} remaining`}
        />
      </div>
    </div>
  );
}

export function LogChatPanel({
  view,
  room,
  viewerSeat,
  isSpectator,
  manifest,
  colorBlind,
  activeTab,
  unreadChat,
  onTabChange,
  onSendChat,
  onOpenDiceChart,
  showBankInHeader = false,
}: LogChatPanelProps) {
  const [chatText, setChatText] = useState('');
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const chatContainerRef = useRef<HTMLDivElement | null>(null);
  const pinnedToBottomRef = useRef(true);

  const seatMap = useMemo(() => {
    const m = new Map<number, SeatLookupEntry>();
    for (const mem of room.members) {
      if (mem.seat !== null) {
        m.set(mem.seat, { seat: mem.seat, name: mem.name, color: mem.color });
      }
    }
    return m;
  }, [room.members]);

  const memberById = useMemo(() => {
    const m = new Map<string, PublicRoomMember>();
    for (const mem of room.members) m.set(mem.memberId, mem);
    return m;
  }, [room.members]);

  const formattedLines = useMemo(
    () => formatAllLogEntries(view.log, seatMap, viewerSeat),
    [view.log, seatMap, viewerSeat],
  );

  // Auto-scroll log unless user scrolled up
  const handleLogScroll = () => {
    const el = logContainerRef.current;
    if (!el) return;
    pinnedToBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 36;
  };

  useEffect(() => {
    const el = logContainerRef.current;
    if (el && activeTab === 'log' && pinnedToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [formattedLines.length, activeTab]);

  useEffect(() => {
    const el = chatContainerRef.current;
    if (el && activeTab === 'chat') {
      el.scrollTop = el.scrollHeight;
    }
  }, [room.chat.length, activeTab]);

  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = chatText.trim();
    if (!clean) return;
    if (onSendChat(clean)) {
      setChatText('');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showBankInHeader && (
        <div className="border-b border-slate-200 p-2">
          <BankStrip view={view} manifest={manifest} />
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-slate-200 px-2 pt-1.5">
        <div className="flex gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            data-testid="tab-log"
            aria-selected={activeTab === 'log'}
            onClick={() => onTabChange('log')}
            className={`rounded-t-lg px-3 py-1.5 text-xs font-extrabold ${
              activeTab === 'log'
                ? 'border-b-2 border-sky-600 text-sky-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Log
          </button>
          <button
            type="button"
            role="tab"
            data-testid="tab-chat"
            aria-selected={activeTab === 'chat'}
            onClick={() => onTabChange('chat')}
            className={`relative rounded-t-lg px-3 py-1.5 text-xs font-extrabold ${
              activeTab === 'chat'
                ? 'border-b-2 border-sky-600 text-sky-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Chat
            {unreadChat && activeTab !== 'chat' && (
              <span
                data-testid="chat-unread-dot"
                aria-label="Unread chat messages"
                className="ml-1.5 inline-block h-2 w-2 rounded-full bg-red-500"
              />
            )}
          </button>
        </div>

        {activeTab === 'log' && (
          <button
            type="button"
            data-testid="open-dice-chart-btn"
            onClick={onOpenDiceChart}
            className="mb-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-extrabold text-slate-700 hover:bg-slate-200"
          >
            Dice chart
          </button>
        )}
      </div>

      {/* Log feed */}
      {activeTab === 'log' ? (
        <div
          ref={logContainerRef}
          data-testid="game-log-list"
          onScroll={handleLogScroll}
          className="flex-1 space-y-1.5 overflow-y-auto p-2.5 text-xs"
        >
          {formattedLines.map((line) => (
            <div
              key={line.id}
              className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1.5 leading-snug text-slate-800"
            >
              {line.actorColor && (
                <SeatMark
                  color={line.actorColor}
                  colorBlind={colorBlind}
                  size={15}
                />
              )}
              {line.dice && (
                <span className="inline-flex items-center gap-0.5">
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
              <span className="font-semibold">{line.text}</span>
              {line.chips && line.chips.length > 0 && (
                <span className="inline-flex items-center gap-1">
                  {line.chips.map((c) => (
                    <ResourceCard
                      key={c.resource}
                      resource={c.resource}
                      manifest={manifest}
                      count={c.count > 1 ? c.count : undefined}
                      size="xs"
                    />
                  ))}
                </span>
              )}
              {line.secondaryLabel &&
                line.secondaryChips &&
                line.secondaryChips.length > 0 && (
                  <span className="inline-flex items-center gap-1">
                    <span className="text-slate-500">{line.secondaryLabel}</span>
                    {line.secondaryChips.map((c) => (
                      <ResourceCard
                        key={c.resource}
                        resource={c.resource}
                        manifest={manifest}
                        count={c.count > 1 ? c.count : undefined}
                        size="xs"
                      />
                    ))}
                  </span>
                )}
              {line.hiddenCardIcon && (
                <ResourceCard
                  resource="card-back"
                  manifest={manifest}
                  size="xs"
                />
              )}
            </div>
          ))}

          {room.notices.length > 0 && (
            <div className="pt-1 text-[11px] font-semibold text-amber-800">
              {room.notices.slice(-3).map((n) => (
                <div key={n.id} className="rounded bg-amber-50 px-2 py-1">
                  {n.message}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Chat feed (strictly plain text, never HTML) */
        <div className="flex flex-1 min-h-0 flex-col">
          <div
            ref={chatContainerRef}
            data-testid="chat-messages-list"
            className="flex-1 space-y-1.5 overflow-y-auto p-2.5 text-xs"
          >
            {room.chat.length === 0 ? (
              <p className="py-4 text-center text-slate-400">
                No chat messages yet.
              </p>
            ) : (
              room.chat.map((msg: RoomChatMessage) => {
                const mem = memberById.get(msg.memberId);
                return (
                  <div
                    key={msg.id}
                    className="flex items-start gap-1.5 rounded-lg bg-slate-50 px-2 py-1.5"
                  >
                    {mem && (
                      <SeatMark
                        color={mem.color}
                        colorBlind={colorBlind}
                        size={15}
                        className="mt-0.5"
                      />
                    )}
                    <div className="min-w-0 flex-1 break-words">
                      <span className="mr-1.5 font-extrabold text-slate-900">
                        {msg.name}:
                      </span>
                      <span className="font-medium text-slate-700">
                        {msg.text}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {!isSpectator ? (
            <form
              onSubmit={handleChatSubmit}
              className="flex gap-1.5 border-t border-slate-200 p-2"
            >
              <input
                type="text"
                data-testid="chat-input"
                maxLength={MAX_CHAT_TEXT_LENGTH}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Say something…"
                aria-label="Chat message"
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
              />
              <button
                type="submit"
                data-testid="chat-send-btn"
                disabled={!chatText.trim()}
                className="rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-400"
              >
                Send
              </button>
            </form>
          ) : (
            <div className="border-t border-slate-200 p-2 text-center text-[11px] font-semibold text-slate-500">
              Spectators can read chat only.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
