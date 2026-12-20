import { useEffect, useState } from 'react';
import {
  DEV_CARD_TYPES,
  RESOURCES,
  type DevCardType,
  type PlayerView,
  type PublicRoomInfo,
  type Resource,
  type SandboxJumpTarget,
  type SandboxStateSnapshot,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { RESOURCE_META } from '../lib/theme.js';
import { IconCross } from './Icons.js';
import { ResourceCard } from './ResourceIcon.js';

export type PreviewViewportSize = '390x844' | '768x1024' | '1280x800';

const PREVIEW_DIMS: Record<PreviewViewportSize, { width: number; height: number; label: string }> = {
  '390x844': { width: 390, height: 844, label: 'Phone 390×844' },
  '768x1024': { width: 768, height: 1024, label: 'Tablet 768×1024' },
  '1280x800': { width: 1280, height: 800, label: 'Laptop 1280×800' },
};

const DEV_CARD_LABELS: Record<DevCardType, string> = {
  knight: 'Knight',
  victoryPoint: 'Victory Point',
  roadBuilding: 'Road Building',
  yearOfPlenty: 'Year of Plenty',
  monopoly: 'Monopoly',
};

const JUMP_TARGETS: readonly { target: SandboxJumpTarget; label: string }[] = [
  { target: 'setupDone', label: 'Setup done' },
  { target: 'discard', label: 'Discard on 7' },
  { target: 'canTradeAndBuild', label: 'Trade & build' },
  { target: 'canBankTrade', label: 'Bank trade' },
  { target: 'hasPlayableDev', label: 'Playable dev' },
  { target: 'nearWin', label: 'Near win' },
  { target: 'gameOver', label: 'Game over' },
];

function splitRollTotal(total: number): [number, number] {
  const clamped = Math.max(2, Math.min(12, Math.round(total)));
  const d1 = Math.max(1, Math.min(6, Math.floor(clamped / 2)));
  const d2 = clamped - d1;
  return [d1, d2];
}

interface SandboxToolsDrawerProps {
  view: PlayerView;
  room: PublicRoomInfo;
  currentSeat: number | null;
  sandboxState: SandboxStateSnapshot | null;
  manifest: ArtManifest | null;
  actionPending: boolean;
  onClose: () => void;
  onGrant: (
    seat: number,
    resource: Resource,
    delta: number,
    bypassBank: boolean,
  ) => void;
  onGiveDevCard: (
    seat: number,
    cardType: DevCardType,
    bypassBank: boolean,
  ) => void;
  onSetNextRoll: (dice: readonly [number, number] | null) => void;
  onMoveRobber: (hexId: string) => void;
  onJumpTo: (target: SandboxJumpTarget) => void;
  onReset: (sameBoard: boolean) => void;
  onOpenPreview: (size: PreviewViewportSize) => void;
}

export function SandboxToolsDrawer({
  view,
  room,
  currentSeat,
  sandboxState,
  manifest,
  actionPending,
  onClose,
  onGrant,
  onGiveDevCard,
  onSetNextRoll,
  onMoveRobber,
  onJumpTo,
  onReset,
  onOpenPreview,
}: SandboxToolsDrawerProps) {
  const seated = room.members
    .filter((m) => m.seat !== null)
    .sort((a, b) => a.seat! - b.seat!);

  const [targetSeat, setTargetSeat] = useState<number>(currentSeat ?? 0);
  const [bypassBank, setBypassBank] = useState(false);
  const [devType, setDevType] = useState<DevCardType>('knight');
  const [die1, setDie1] = useState<number>(3);
  const [die2, setDie2] = useState<number>(4);
  const [localForcedRoll, setLocalForcedRoll] = useState<
    readonly [number, number] | null
  >(null);
  const [robberHex, setRobberHex] = useState<string>(view.robberHexId);

  useEffect(() => {
    if (currentSeat !== null) {
      setTargetSeat(currentSeat);
    }
  }, [currentSeat]);

  useEffect(() => {
    setRobberHex(view.robberHexId);
  }, [view.robberHexId]);

  // Clear local forced roll indicator once a roll is consumed or sandboxState says null
  useEffect(() => {
    if (sandboxState) {
      setLocalForcedRoll(sandboxState.forcedNextRoll);
    }
  }, [sandboxState]);

  useEffect(() => {
    if (view.lastRoll !== null) {
      setLocalForcedRoll(null);
    }
  }, [view.turnNumber, view.lastRoll]);

  const activeForcedRoll = sandboxState
    ? sandboxState.forcedNextRoll
    : localForcedRoll;

  const handleSetRoll = (dA: number, dB: number) => {
    setDie1(dA);
    setDie2(dB);
    setLocalForcedRoll([dA, dB]);
    onSetNextRoll([dA, dB]);
  };

  const handleClearRoll = () => {
    setLocalForcedRoll(null);
    onSetNextRoll(null);
  };

  return (
    <aside
      data-testid="sandbox-tools-panel"
      aria-label="Sandbox tools"
      className="fixed bottom-2 right-2 top-12 z-40 flex w-[328px] max-w-[92vw] flex-col overflow-hidden rounded-[8px] border-2 border-[#C9BD9C] bg-[#F6F1E4] text-slate-900 shadow-2xl"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#C9BD9C] bg-[#0A2948] px-3 py-2 text-white">
        <span className="font-display text-xs font-extrabold uppercase tracking-wider">
          Sandbox Tools
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sandbox tools"
          className="rounded p-1 hover:bg-white/15"
        >
          <IconCross size={14} />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {/* 1. Give cards & dev card */}
        <section className="stone-panel space-y-2 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-[11px] font-extrabold uppercase text-slate-800">
              Give Cards
            </h3>
            <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-slate-700">
              <input
                type="checkbox"
                data-testid="sandbox-bypass-bank"
                checked={bypassBank}
                onChange={(e) => setBypassBank(e.target.checked)}
                className="accent-[#1561A8]"
              />
              Bypass bank
            </label>
          </div>

          <div className="flex flex-wrap gap-1">
            {seated.map((m) => (
              <button
                key={m.memberId}
                type="button"
                data-testid={`sandbox-target-seat-${m.seat}`}
                onClick={() => setTargetSeat(m.seat!)}
                className={`font-display rounded px-2 py-0.5 text-[11px] font-extrabold ${
                  targetSeat === m.seat
                    ? 'bg-[#1561A8] text-white'
                    : 'bg-black/10 text-slate-800 hover:bg-black/15'
                }`}
              >
                {m.name}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            {RESOURCES.map((res) => (
              <div
                key={res}
                className="flex items-center justify-between rounded bg-[#FAF6EC] px-2 py-1"
              >
                <div className="flex items-center gap-1.5">
                  <ResourceCard resource={res} manifest={manifest} size="tiny" />
                  <span className="font-display font-extrabold">
                    {RESOURCE_META[res].label}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-500">
                    (bank {view.bank[res]})
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid={`sandbox-grant-minus-${res}`}
                    onClick={() => onGrant(targetSeat, res, -1, bypassBank)}
                    className="font-display h-6 w-7 rounded bg-[#E6DFCB] text-sm font-extrabold text-slate-900 hover:bg-[#D8D0BA]"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    data-testid={`sandbox-grant-plus-${res}`}
                    onClick={() => onGrant(targetSeat, res, 1, bypassBank)}
                    className="font-display h-6 w-7 rounded bg-[#1561A8] text-sm font-extrabold text-white hover:bg-[#0F4C85]"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <select
              data-testid="sandbox-dev-select"
              value={devType}
              onChange={(e) => setDevType(e.target.value as DevCardType)}
              className="min-w-0 flex-1 rounded border border-[#B1AA98] bg-[#FAF6EC] px-2 py-1 text-xs font-bold"
            >
              {DEV_CARD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {DEV_CARD_LABELS[t]}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="sandbox-give-dev-btn"
              onClick={() => onGiveDevCard(targetSeat, devType, bypassBank)}
              className="font-display rounded bg-[#4338CA] px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#3730A3]"
            >
              Give dev
            </button>
          </div>
        </section>

        {/* 2. Set next roll */}
        <section className="stone-panel space-y-2 p-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-[11px] font-extrabold uppercase text-slate-800">
              Set Next Roll
            </h3>
            {activeForcedRoll && (
              <span
                data-testid="sandbox-forced-roll-badge"
                className="font-display rounded bg-[#FFD54A] px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950"
              >
                Next: {activeForcedRoll[0]}+{activeForcedRoll[1]} ={' '}
                {activeForcedRoll[0] + activeForcedRoll[1]}
              </span>
            )}
          </div>

          <div className="grid grid-cols-6 gap-1">
            {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((tot) => {
              const [a, b] = splitRollTotal(tot);
              return (
                <button
                  key={tot}
                  type="button"
                  data-testid={`sandbox-roll-total-${tot}`}
                  onClick={() => handleSetRoll(a, b)}
                  className={`font-display rounded py-1 text-xs font-extrabold ${
                    tot === 7
                      ? 'bg-[#C62828] text-white hover:bg-[#991B1B]'
                      : tot === 6 || tot === 8
                        ? 'bg-[#FDE68A] text-[#991B1B] hover:bg-[#FCD34D]'
                        : 'bg-[#FAF6EC] text-slate-900 hover:bg-white'
                  }`}
                >
                  {tot}
                </button>
              );
            })}
            <button
              type="button"
              data-testid="sandbox-roll-clear-btn"
              onClick={handleClearRoll}
              className="font-display rounded bg-black/15 py-1 text-[10px] font-extrabold text-slate-800 hover:bg-black/20"
            >
              Clr
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              aria-label="Die 1"
              value={die1}
              onChange={(e) => setDie1(Number(e.target.value))}
              className="rounded border border-[#B1AA98] bg-[#FAF6EC] px-2 py-1 text-xs font-bold"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  D1: {n}
                </option>
              ))}
            </select>
            <select
              aria-label="Die 2"
              value={die2}
              onChange={(e) => setDie2(Number(e.target.value))}
              className="rounded border border-[#B1AA98] bg-[#FAF6EC] px-2 py-1 text-xs font-bold"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  D2: {n}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="sandbox-roll-set-btn"
              onClick={() => handleSetRoll(die1, die2)}
              className="font-display flex-1 rounded bg-[#1561A8] px-2 py-1 text-[11px] font-extrabold text-white hover:bg-[#0F4C85]"
            >
              Set ({die1 + die2})
            </button>
          </div>
        </section>

        {/* 3. Jump to */}
        <section className="stone-panel space-y-2 p-2.5">
          <h3 className="font-display text-[11px] font-extrabold uppercase text-slate-800">
            Jump To (Real Legal Actions)
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            {JUMP_TARGETS.map((item) => (
              <button
                key={item.target}
                type="button"
                disabled={actionPending}
                data-testid={`sandbox-jump-${item.target}`}
                onClick={() => onJumpTo(item.target)}
                className="font-display rounded bg-[#FAF6EC] px-2 py-1.5 text-[11px] font-extrabold text-slate-900 shadow-xs hover:bg-white disabled:opacity-45"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>

        {/* 4. Move robber */}
        <section className="stone-panel space-y-2 p-2.5">
          <h3 className="font-display text-[11px] font-extrabold uppercase text-slate-800">
            Move Robber
          </h3>
          <div className="flex items-center gap-1.5">
            <select
              data-testid="sandbox-robber-hex-select"
              value={robberHex}
              onChange={(e) => setRobberHex(e.target.value)}
              className="min-w-0 flex-1 rounded border border-[#B1AA98] bg-[#FAF6EC] px-2 py-1 text-xs font-bold"
            >
              {view.board.hexes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.id} · {h.terrain}
                  {h.token ? ` (${h.token})` : ''}
                  {h.id === view.robberHexId ? ' [robber]' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="sandbox-robber-move-btn"
              onClick={() => onMoveRobber(robberHex)}
              className="font-display rounded bg-slate-800 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-slate-700"
            >
              Move
            </button>
          </div>
        </section>

        {/* 5. Reset */}
        <section className="stone-panel space-y-2 p-2.5">
          <h3 className="font-display text-[11px] font-extrabold uppercase text-slate-800">
            Reset Board
          </h3>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={actionPending}
              data-testid="sandbox-reset-same"
              onClick={() => onReset(true)}
              className="font-display rounded bg-[#E6DFCB] px-2 py-1.5 text-[11px] font-extrabold text-slate-900 hover:bg-[#D8D0BA]"
            >
              Restart same board
            </button>
            <button
              type="button"
              disabled={actionPending}
              data-testid="sandbox-reset-new"
              onClick={() => onReset(false)}
              className="font-display rounded bg-[#1561A8] px-2 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#0F4C85]"
            >
              New board
            </button>
          </div>
        </section>

        {/* 6. Device preview */}
        <section className="stone-panel space-y-2 p-2.5">
          <h3 className="font-display text-[11px] font-extrabold uppercase text-slate-800">
            Device Preview
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            {(['390x844', '768x1024', '1280x800'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                data-testid={`sandbox-preview-${sz}`}
                onClick={() => onOpenPreview(sz)}
                className="font-display rounded bg-[#0A2948] px-1.5 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#133D6B]"
              >
                {sz.replace('x', '×')}
              </button>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}

export function SandboxDevicePreviewModal({
  roomCode,
  size,
  onChangeSize,
  onClose,
}: {
  roomCode: string;
  size: PreviewViewportSize;
  onChangeSize: (next: PreviewViewportSize) => void;
  onClose: () => void;
}) {
  const dims = PREVIEW_DIMS[size];
  const src = `/r/${encodeURIComponent(roomCode)}?preview=1`;

  const [winSize, setWinSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  useEffect(() => {
    const onResize = () => {
      setWinSize({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Scale preview frame via CSS transform: scale() so the full height + hand + action bar fit in the window
  const availW = Math.max(240, winSize.w - 32);
  const availH = Math.max(240, winSize.h - 68);
  const scale = Math.min(1, availW / (dims.width + 8), availH / (dims.height + 8));
  const scalePct = Math.round(scale * 100);
  const scaledW = Math.round((dims.width + 8) * scale);
  const scaledH = Math.round((dims.height + 8) * scale);

  return (
    <div
      data-testid="sandbox-device-preview-modal"
      className="fixed inset-0 z-50 flex flex-col bg-slate-950/88 p-2.5 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`Device preview ${dims.label}`}
    >
      <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-display rounded bg-[#FFD54A] px-2 py-0.5 text-xs font-extrabold uppercase text-slate-950">
            Device Preview
          </span>
          <span className="font-display text-sm font-extrabold">
            {dims.label}
          </span>
          <div className="ml-1 flex items-center gap-1">
            {(['390x844', '768x1024', '1280x800'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                data-testid={`sandbox-preview-switch-${sz}`}
                onClick={() => onChangeSize(sz)}
                className={`font-display rounded px-2 py-1 text-xs font-extrabold ${
                  sz === size
                    ? 'bg-[#FFD54A] text-slate-950'
                    : 'bg-white/15 text-white hover:bg-white/25'
                }`}
              >
                {sz.replace('x', '×')}
              </button>
            ))}
          </div>
          <span
            data-testid="sandbox-preview-scale"
            className="font-display rounded bg-white/15 px-2 py-0.5 text-xs font-extrabold text-sky-200"
          >
            {scalePct}%
          </span>
        </div>

        <button
          type="button"
          data-testid="sandbox-preview-close"
          onClick={onClose}
          className="font-display inline-flex items-center gap-1 rounded bg-[#C62828] px-3 py-1 text-xs font-extrabold text-white hover:bg-[#991B1B]"
        >
          <IconCross size={12} />
          Close preview
        </button>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <div
          className="relative shrink-0"
          style={{ width: scaledW, height: scaledH }}
        >
          <div
            className="overflow-hidden rounded-[10px] border-4 border-slate-700 bg-[#1E62A8] shadow-2xl"
            style={{
              width: dims.width + 8,
              height: dims.height + 8,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            <iframe
              data-testid="sandbox-preview-iframe"
              title={`Catan sandbox ${dims.label}`}
              src={src}
              width={dims.width}
              height={dims.height}
              className="block border-0"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
