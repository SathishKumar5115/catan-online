import type { SeatColor } from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { ResourceCard } from './ResourceIcon.js';

export interface StealCandidateInfo {
  readonly seat: number;
  readonly name: string;
  readonly color: SeatColor;
  readonly resourceCount: number;
}

interface StealPickerProps {
  candidates: readonly StealCandidateInfo[];
  manifest: ArtManifest | null;
  colorBlind: boolean;
  disabled: boolean;
  isPhone: boolean;
  onSteal: (victimSeat: number) => void;
}

export function StealPicker({
  candidates,
  manifest,
  colorBlind,
  disabled,
  isPhone,
  onSteal,
}: StealPickerProps) {
  return (
    <div
      data-testid="steal-picker"
      className={`fixed inset-0 z-40 flex bg-slate-950/45 ${
        isPhone ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Choose a player to steal from"
    >
      <div
        className={`parchment-panel w-full p-5 shadow-2xl ${
          isPhone ? 'rounded-t-2xl' : 'max-w-sm'
        }`}
      >
        <h2 className="font-display text-lg font-extrabold text-slate-900">
          Steal a random card
        </h2>
        <p className="mt-0.5 text-xs font-semibold text-slate-700">
          Pick a player adjacent to the robber.
        </p>

        <div className="mt-4 space-y-2">
          {candidates.map((c) => (
            <button
              key={c.seat}
              type="button"
              data-testid={`steal-victim-${c.seat}`}
              disabled={disabled}
              onClick={() => onSteal(c.seat)}
              className="stone-panel flex min-h-12 w-full items-center justify-between px-3.5 py-2 text-left hover:brightness-105 disabled:opacity-50"
            >
              <span className="flex items-center gap-2.5">
                <PlayerAvatar
                  color={c.color}
                  colorBlind={colorBlind}
                  size={34}
                />
                <span className="font-display text-sm font-extrabold text-slate-900">
                  {c.name}
                </span>
              </span>
              <ResourceCard
                resource="card-back"
                manifest={manifest}
                count={c.resourceCount}
                size="xs"
                ariaLabel={`${c.resourceCount} cards`}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
