import { useState } from 'react';
import {
  RESOURCES,
  totalResources,
  type LegalActionsResult,
  type PlayerView,
  type Resource,
  type ViewerDevCard,
} from '@catan/shared';
import { getDevCardUrl, type ArtManifest } from '../lib/art.js';
import { DEV_CARD_META, RESOURCE_META } from '../lib/theme.js';
import { hasActionType } from '../board/legal-spots.js';
import { IconCross } from './Icons.js';
import { ResourceCard } from './ResourceIcon.js';

interface DevCardsSheetProps {
  view: PlayerView;
  legal: LegalActionsResult | null;
  manifest: ArtManifest | null;
  disabled: boolean;
  isPhone: boolean;
  onPlayKnight: () => void;
  onPlayRoadBuilding: () => void;
  onPlayYearOfPlenty: (resources: Resource[]) => void;
  onPlayMonopoly: (resource: Resource) => void;
  onClose: () => void;
}

export function DevCardsSheet({
  view,
  legal,
  manifest,
  disabled,
  isPhone,
  onPlayKnight,
  onPlayRoadBuilding,
  onPlayYearOfPlenty,
  onPlayMonopoly,
  onClose,
}: DevCardsSheetProps) {
  const [subPicker, setSubPicker] = useState<'yearOfPlenty' | 'monopoly' | null>(
    null,
  );
  const [yopPicks, setYopPicks] = useState<Resource[]>([]);

  const devCards = view.self?.devCards ?? [];
  const vpCards = devCards.filter((c) => c.type === 'victoryPoint');
  const playableTypes = devCards.filter((c) => c.type !== 'victoryPoint');

  const isMyActivePhase =
    view.self !== null &&
    view.activeSeat === view.self.seat &&
    (view.phase === 'beforeRoll' ||
      view.phase === 'main' ||
      view.phase === 'pairedAction');

  const anyPlayableLegal =
    hasActionType(legal, 'PLAY_KNIGHT') ||
    hasActionType(legal, 'PLAY_ROAD_BUILDING') ||
    hasActionType(legal, 'PLAY_YEAR_OF_PLENTY') ||
    hasActionType(legal, 'PLAY_MONOPOLY');

  const disabledReason = (card: ViewerDevCard): string | null => {
    if (card.type === 'victoryPoint') return 'Kept (+1 VP)';
    if (!isMyActivePhase) return 'Not your turn';
    if (!card.playableNow) {
      if (card.boughtTurn === view.turnNumber) return 'Bought this turn';
      return 'Already played a card this turn';
    }
    if (card.type === 'knight' && !hasActionType(legal, 'PLAY_KNIGHT')) {
      return anyPlayableLegal
        ? 'Cannot play right now'
        : 'Already played a card this turn';
    }
    if (
      card.type === 'roadBuilding' &&
      !hasActionType(legal, 'PLAY_ROAD_BUILDING')
    ) {
      return 'No legal road spot or pieces left';
    }
    if (
      card.type === 'yearOfPlenty' &&
      !hasActionType(legal, 'PLAY_YEAR_OF_PLENTY')
    ) {
      return 'Bank is empty';
    }
    if (card.type === 'monopoly' && !hasActionType(legal, 'PLAY_MONOPOLY')) {
      return 'Already played a card this turn';
    }
    return null;
  };

  const bankTotal = totalResources(view.bank);
  const yopNeed = Math.min(2, bankTotal);

  const canAddYopResource = (res: Resource): boolean => {
    if (yopPicks.length >= yopNeed) return false;
    const alreadyPicked = yopPicks.filter((r) => r === res).length;
    return view.bank[res] > alreadyPicked;
  };

  return (
    <div
      data-testid="dev-cards-sheet"
      className={`fixed inset-0 z-40 flex bg-slate-950/50 ${
        isPhone ? 'items-end justify-center' : 'items-center justify-center p-4'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label="Development cards"
    >
      <div
        className={`parchment-panel max-h-[85vh] w-full overflow-y-auto p-5 shadow-2xl ${
          isPhone ? 'rounded-t-2xl' : 'max-w-lg'
        }`}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-extrabold text-slate-900">
              Development Cards ({devCards.length})
            </h2>
            {vpCards.length > 0 && (
              <p className="text-xs font-bold text-[#6D28D9]">
                Includes {vpCards.length} hidden Victory Point{' '}
                {vpCards.length === 1 ? 'card' : 'cards'}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close development cards"
            className="flex h-8 w-8 items-center justify-center rounded-[6px] bg-black/10 text-slate-800 hover:bg-black/20"
          >
            <IconCross size={16} />
          </button>
        </div>

        {subPicker === 'yearOfPlenty' && (
          <div className="stone-panel mb-4 p-3.5">
            <h3 className="font-display text-sm font-extrabold text-slate-900">
              Year of Plenty: Pick {yopNeed}{' '}
              {yopNeed === 1 ? 'resource' : 'resources'} from bank
            </h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {RESOURCES.map((res) => {
                const ok = canAddYopResource(res);
                const countPicked = yopPicks.filter((r) => r === res).length;
                return (
                  <button
                    key={res}
                    type="button"
                    data-testid={`yop-pick-${res}`}
                    disabled={!ok}
                    onClick={() => setYopPicks((p) => [...p, res])}
                    className="parchment-panel flex flex-col items-center gap-1 p-2 disabled:opacity-40"
                  >
                    <ResourceCard
                      resource={res}
                      manifest={manifest}
                      size="sm"
                      count={countPicked > 0 ? countPicked : undefined}
                    />
                    <span className="font-display text-[11px] font-extrabold text-slate-800">
                      {RESOURCE_META[res].short} ({view.bank[res]})
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setYopPicks([]);
                  setSubPicker(null);
                }}
                className="font-display rounded-[6px] bg-black/10 px-3 py-1.5 text-xs font-extrabold text-slate-800"
              >
                Back
              </button>
              <div className="flex gap-2">
                {yopPicks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setYopPicks([])}
                    className="font-display rounded-[6px] bg-black/10 px-3 py-1.5 text-xs font-extrabold text-slate-800"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  data-testid="yop-confirm-btn"
                  disabled={yopPicks.length !== yopNeed || disabled}
                  onClick={() => {
                    onPlayYearOfPlenty(yopPicks);
                    setYopPicks([]);
                    setSubPicker(null);
                    onClose();
                  }}
                  className="tile-btn tile-btn-green font-display h-9 px-4 text-xs font-extrabold"
                >
                  Take {yopPicks.length}/{yopNeed}
                </button>
              </div>
            </div>
          </div>
        )}

        {subPicker === 'monopoly' && (
          <div className="stone-panel mb-4 p-3.5">
            <h3 className="font-display text-sm font-extrabold text-slate-900">
              Monopoly: Name a resource to take from every opponent
            </h3>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {RESOURCES.map((res) => (
                <button
                  key={res}
                  type="button"
                  data-testid={`monopoly-pick-${res}`}
                  disabled={disabled}
                  onClick={() => {
                    onPlayMonopoly(res);
                    setSubPicker(null);
                    onClose();
                  }}
                  className="parchment-panel flex flex-col items-center gap-1 p-2 hover:brightness-105"
                >
                  <ResourceCard resource={res} manifest={manifest} size="sm" />
                  <span className="font-display text-[11px] font-extrabold text-slate-900">
                    {RESOURCE_META[res].short}
                  </span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSubPicker(null)}
              className="font-display mt-3 rounded-[6px] bg-black/10 px-3 py-1.5 text-xs font-extrabold text-slate-800"
            >
              Back
            </button>
          </div>
        )}

        {devCards.length === 0 ? (
          <p className="py-8 text-center text-sm font-semibold text-slate-600">
            You do not hold any development cards yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {playableTypes.map((card) => {
              const reason = disabledReason(card);
              const artUrl = getDevCardUrl(manifest, card.type, card.id, '320');
              const meta = DEV_CARD_META[card.type];
              return (
                <div
                  key={card.id}
                  data-testid={`dev-card-${card.type}`}
                  className="stone-panel flex items-center gap-3 p-3"
                >
                  {artUrl ? (
                    <img
                      src={artUrl}
                      alt={meta.title}
                      className="h-16 w-12 shrink-0 rounded-[5px] object-contain shadow"
                    />
                  ) : (
                    <div className="font-display flex h-16 w-12 shrink-0 items-center justify-center rounded-[5px] bg-[#6D28D9] text-center text-[10px] font-extrabold text-amber-200 shadow">
                      {meta.title}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="font-display text-sm font-extrabold text-slate-900">
                      {meta.title}
                    </div>
                    <p className="text-xs text-slate-700">{meta.summary}</p>
                    {reason && (
                      <p className="font-display mt-1 text-[11px] font-extrabold text-[#92400E]">
                        {reason}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    data-testid={`play-dev-${card.type}`}
                    disabled={reason !== null || disabled}
                    onClick={() => {
                      if (card.type === 'knight') {
                        onPlayKnight();
                        onClose();
                      } else if (card.type === 'roadBuilding') {
                        onPlayRoadBuilding();
                        onClose();
                      } else if (card.type === 'yearOfPlenty') {
                        setYopPicks([]);
                        setSubPicker('yearOfPlenty');
                      } else if (card.type === 'monopoly') {
                        setSubPicker('monopoly');
                      }
                    }}
                    className="tile-btn tile-btn-green font-display h-11 shrink-0 px-4 text-xs font-extrabold"
                  >
                    Play
                  </button>
                </div>
              );
            })}

            {vpCards.length > 0 && (
              <div className="stone-panel p-3">
                <div className="font-display mb-2 text-xs font-extrabold uppercase text-[#6D28D9]">
                  Victory Point Cards (Kept · +{vpCards.length} VP)
                </div>
                <div className="flex flex-wrap gap-2">
                  {vpCards.map((card) => {
                    const artUrl = getDevCardUrl(
                      manifest,
                      'victoryPoint',
                      card.id,
                      '320',
                    );
                    return artUrl ? (
                      <img
                        key={card.id}
                        src={artUrl}
                        alt="Victory Point card"
                        className="h-16 w-12 rounded-[5px] object-contain shadow"
                      />
                    ) : (
                      <div
                        key={card.id}
                        className="font-display flex h-16 w-12 items-center justify-center rounded-[5px] bg-[#6D28D9] text-xs font-extrabold text-amber-300 shadow"
                      >
                        +1 VP
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
