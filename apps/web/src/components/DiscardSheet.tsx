import { useEffect, useState } from 'react';
import {
  emptyResources,
  RESOURCES,
  totalResources,
  type Resource,
  type ResourceMap,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import { RESOURCE_META } from '../lib/theme.js';
import { validateDiscardSelection } from '../lib/trade-logic.js';
import { IconCheck } from './Icons.js';
import { ResourceCard } from './ResourceIcon.js';

interface DiscardSheetProps {
  hand: ResourceMap;
  mustDiscard: number;
  manifest: ArtManifest | null;
  disabled: boolean;
  isPhone: boolean;
  onConfirm: (cards: ResourceMap) => void;
}

export function DiscardSheet({
  hand,
  mustDiscard,
  manifest,
  disabled,
  isPhone,
  onConfirm,
}: DiscardSheetProps) {
  const [selected, setSelected] = useState<ResourceMap>(() => emptyResources());
  const handTotal = totalResources(hand);

  useEffect(() => {
    setSelected(emptyResources());
  }, [mustDiscard, handTotal]);

  const check = validateDiscardSelection(selected, hand, mustDiscard);

  const adjust = (res: Resource, delta: number) => {
    setSelected((prev) => {
      const nextVal = Math.max(0, Math.min(hand[res], prev[res] + delta));
      return { ...prev, [res]: nextVal };
    });
  };

  return (
    <div
      data-testid="discard-sheet"
      className={`fixed inset-0 z-40 flex bg-slate-950/45 ${
        isPhone ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={`Discard ${mustDiscard} of ${handTotal} cards`}
    >
      <div
        className={`parchment-panel w-full p-5 shadow-2xl ${
          isPhone ? 'rounded-t-2xl' : 'max-w-md'
        }`}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Discard {mustDiscard} of {handTotal}
            </h2>
            <p className="text-xs font-semibold text-slate-700">
              A 7 was rolled. Return {mustDiscard} cards to the bank.
            </p>
          </div>
          <span
            className={`font-display rounded-[5px] px-2.5 py-1 text-xs font-extrabold ${
              check.canConfirm
                ? 'bg-[#16A34A] text-white'
                : 'bg-[#C62828] text-white'
            }`}
          >
            {check.selectedTotal}/{mustDiscard}
          </span>
        </div>

        <div className="space-y-2">
          {RESOURCES.map((res) => {
            const held = hand[res];
            const picked = selected[res];
            return (
              <div
                key={res}
                className="stone-panel flex items-center justify-between px-3 py-1.5"
              >
                <div className="flex items-center gap-2.5">
                  <ResourceCard
                    resource={res}
                    manifest={manifest}
                    count={held}
                    size="sm"
                    dimmed={held === 0}
                  />
                  <span className="font-display text-sm font-extrabold text-slate-900">
                    {RESOURCE_META[res].label}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid={`discard-minus-${res}`}
                    aria-label={`Remove ${res} from discard`}
                    disabled={picked <= 0 || disabled}
                    onClick={() => adjust(res, -1)}
                    className="tile-btn font-display h-10 w-10 text-lg font-extrabold"
                  >
                    −
                  </button>
                  <span
                    data-testid={`discard-count-${res}`}
                    className="font-display w-6 text-center text-base font-extrabold text-slate-900"
                  >
                    {picked}
                  </span>
                  <button
                    type="button"
                    data-testid={`discard-plus-${res}`}
                    aria-label={`Add ${res} to discard`}
                    disabled={
                      picked >= held ||
                      check.selectedTotal >= mustDiscard ||
                      disabled
                    }
                    onClick={() => adjust(res, 1)}
                    className="tile-btn font-display h-10 w-10 text-lg font-extrabold"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="discard-confirm-btn"
          disabled={!check.canConfirm || disabled}
          onClick={() => onConfirm(selected)}
          className="tile-btn tile-btn-green font-display mt-4 flex h-12 w-full items-center justify-center gap-2 text-sm font-extrabold"
        >
          <IconCheck size={18} />
          <span>
            {check.canConfirm
              ? `Discard ${mustDiscard} Cards`
              : `Select ${check.remaining} more`}
          </span>
        </button>
      </div>
    </div>
  );
}
