import { useState } from 'react';
import { RESOURCES, SEAT_COLORS, type HarborType } from '@catan/shared';
import {
  CityPieceSvg,
  HarborSvg,
  NumberTokenSvg,
  RoadPieceSvg,
  SettlementPieceSvg,
} from '../board/PiecesSvg.js';
import type { ArtManifest } from '../lib/art.js';
import { DieFace } from './DiceWidget.js';
import {
  IconBank,
  IconBot,
  IconBuildMenu,
  IconChat,
  IconCheck,
  IconCity,
  IconCross,
  IconCrown,
  IconDevCard,
  IconDice,
  IconEndTurn,
  IconFlag,
  IconFullscreen,
  IconInfo,
  IconKnight,
  IconLog,
  IconLongestRoad,
  IconPause,
  IconPencil,
  IconRoad,
  IconRules,
  IconSettings,
  IconSettlement,
  IconTrade,
  IconTrophy,
  IconUser,
  IconWifiOff,
} from './Icons.js';
import { PlayerAvatar } from './PlayerAvatar.js';
import { ResourceCard } from './ResourceIcon.js';
import { TileButton } from './TileButton.js';

const HARBOR_TYPES: readonly HarborType[] = [
  'generic',
  'lumber',
  'brick',
  'wool',
  'grain',
  'ore',
];
const TOKENS = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12] as const;
const ICON_LIST = [
  ['Settings', IconSettings],
  ['Rules', IconRules],
  ['Fullscreen', IconFullscreen],
  ['Info', IconInfo],
  ['Bank', IconBank],
  ['Trade', IconTrade],
  ['DevCard', IconDevCard],
  ['Road', IconRoad],
  ['Settlement', IconSettlement],
  ['City', IconCity],
  ['Dice', IconDice],
  ['EndTurn', IconEndTurn],
  ['Knight', IconKnight],
  ['LongestRoad', IconLongestRoad],
  ['Chat', IconChat],
  ['Log', IconLog],
  ['Check', IconCheck],
  ['Cross', IconCross],
  ['Pencil', IconPencil],
  ['Flag', IconFlag],
  ['Crown', IconCrown],
  ['Trophy', IconTrophy],
  ['User', IconUser],
  ['Pause', IconPause],
  ['Bot', IconBot],
  ['WifiOff', IconWifiOff],
  ['Build', IconBuildMenu],
] as const;

/**
 * Dev-only Piece & Icon Gallery (`/dev/gallery`).
 * Excluded from production builds via `import.meta.env.DEV`.
 */
export function DevGallery({ manifest }: { manifest: ArtManifest | null }) {
  const [colorBlind, setColorBlind] = useState(false);

  return (
    <div
      data-testid="dev-gallery"
      className="sea-surface min-h-full overflow-y-auto p-6 text-slate-900"
    >
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="parchment-panel flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h1 className="font-display text-2xl font-extrabold">
              Catan Piece, Harbor &amp; Icon Gallery (Dev Only)
            </h1>
            <p className="text-xs font-semibold text-slate-700">
              All SVG pieces, number tokens, harbor piers, solid icons, cards, tile buttons &amp; dice.
            </p>
          </div>
          <label className="font-display flex cursor-pointer items-center gap-2 text-sm font-extrabold">
            <input
              type="checkbox"
              checked={colorBlind}
              onChange={(e) => setColorBlind(e.target.checked)}
              className="h-4 w-4"
            />
            Colour-blind marks
          </label>
        </div>

        {/* 1. Pieces in all 6 colours at 1x and 2x on sea and parchment */}
        <section className="grid gap-4 lg:grid-cols-2">
          {(['sea', 'parchment'] as const).map((bg) => (
            <div
              key={bg}
              className={
                bg === 'parchment'
                  ? 'parchment-panel p-4'
                  : 'rounded-[6px] border border-white/30 bg-[#1561A8]/90 p-4 text-white'
              }
            >
              <h2 className="font-display mb-2 text-sm font-extrabold uppercase">
                Pieces (1× &amp; 2×) on {bg}
              </h2>
              <svg viewBox="0 0 560 220" className="w-full">
                {SEAT_COLORS.map((color, idx) => {
                  const x = 48 + idx * 90;
                  return (
                    <g key={color}>
                      {/* 1x row */}
                      <RoadPieceSvg
                        a={{ x: x - 26, y: 38 }}
                        b={{ x: x + 26, y: 18 }}
                        hexSize={58}
                        color={color}
                        colorBlind={colorBlind}
                      />
                      <SettlementPieceSvg
                        x={x - 16}
                        y={82}
                        hexSize={58}
                        color={color}
                        colorBlind={colorBlind}
                      />
                      <CityPieceSvg
                        x={x + 18}
                        y={84}
                        hexSize={58}
                        color={color}
                        colorBlind={colorBlind}
                      />
                      {/* 2x row */}
                      <g transform={`translate(${x}, 158) scale(1.75)`}>
                        <SettlementPieceSvg
                          x={-11}
                          y={0}
                          hexSize={58}
                          color={color}
                          colorBlind={colorBlind}
                        />
                        <CityPieceSvg
                          x={11}
                          y={0}
                          hexSize={58}
                          color={color}
                          colorBlind={colorBlind}
                        />
                      </g>
                    </g>
                  );
                })}
              </svg>
            </div>
          ))}
        </section>

        {/* 2. Number tokens 2..12 + Harbors on sample coast */}
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="parchment-panel p-4">
            <h2 className="font-display mb-2 text-sm font-extrabold uppercase">
              Number Tokens (2–12)
            </h2>
            <svg viewBox="0 0 460 110" className="w-full">
              {TOKENS.map((t, i) => (
                <NumberTokenSvg
                  key={t}
                  x={28 + (i % 5) * 88}
                  y={i < 5 ? 24 : 74}
                  hexSize={66}
                  token={t}
                  dimmed={t === 12}
                />
              ))}
            </svg>
          </div>

          <div className="rounded-[6px] border border-white/30 bg-[#1561A8] p-4 text-white">
            <h2 className="font-display mb-2 text-sm font-extrabold uppercase">
              Harbors &amp; Wooden Plank Piers
            </h2>
            <svg viewBox="0 0 540 130" className="w-full">
              {/* Sample sand beach strip at bottom */}
              <rect x="0" y="96" width="540" height="34" fill="#EAD9A8" />
              <line
                x1="0"
                y1="94"
                x2="540"
                y2="94"
                stroke="#DFF3FA"
                strokeWidth="3"
                strokeDasharray="10 4"
              />
              {HARBOR_TYPES.map((ht, i) => {
                const cx = 48 + i * 88;
                return (
                  <HarborSvg
                    key={ht}
                    type={ht}
                    cornerA={{ x: cx - 24, y: 98 }}
                    cornerB={{ x: cx + 24, y: 98 }}
                    outwardUnit={{ x: 0, y: -1 }}
                    hexSize={58}
                    manifest={manifest}
                  />
                );
              })}
            </svg>
          </div>
        </section>

        {/* 3. Cards with badges, Tile Buttons (normal/disabled/selected), Avatars & Dice */}
        <section className="grid gap-4 lg:grid-cols-2">
          <div className="parchment-panel space-y-4 p-4">
            <h2 className="font-display text-sm font-extrabold uppercase">
              Cards &amp; Badges
            </h2>
            <div className="flex flex-wrap items-end gap-2">
              {RESOURCES.map((r, i) => (
                <ResourceCard
                  key={r}
                  resource={r}
                  manifest={manifest}
                  count={i + 2}
                  size="hand"
                />
              ))}
              <ResourceCard
                resource="dev-generic"
                manifest={manifest}
                count={3}
                size="hand"
              />
              <ResourceCard
                resource="card-back"
                manifest={manifest}
                count={9}
                alertBadge
                size="hand"
              />
            </div>

            <h2 className="font-display text-sm font-extrabold uppercase">
              Avatars &amp; Dice
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              {SEAT_COLORS.map((c) => (
                <PlayerAvatar
                  key={c}
                  color={c}
                  colorBlind={colorBlind}
                  size={40}
                />
              ))}
              <div className="ml-2 flex items-center gap-1.5">
                {[1, 2, 3, 4, 5, 6].map((v) => (
                  <DieFace key={v} value={v} size={42} />
                ))}
              </div>
            </div>
          </div>

          <div className="parchment-panel space-y-4 p-4">
            <h2 className="font-display text-sm font-extrabold uppercase">
              Tile Buttons (Normal · Selected · Disabled)
            </h2>
            <div className="flex flex-wrap items-center gap-2.5">
              <TileButton label="Trade" icon={<IconTrade size={28} />} />
              <TileButton
                label="Dev card"
                badge={25}
                icon={<IconDevCard size={28} />}
              />
              <TileButton
                label="Road (selected)"
                badge={13}
                active
                icon={<IconRoad size={28} />}
              />
              <TileButton
                label="Settlement (disabled)"
                badge={5}
                disabled
                icon={<IconSettlement size={28} />}
              />
              <TileButton
                label="City"
                badge={4}
                icon={<IconCity size={28} />}
              />
              <TileButton
                label="End turn"
                tone="green"
                icon={<IconEndTurn size={28} />}
              />
            </div>
          </div>
        </section>

        {/* 4. Solid icons at 16, 20, 24 and 32 px */}
        <section className="parchment-panel p-4">
          <h2 className="font-display mb-3 text-sm font-extrabold uppercase">
            Solid Icons (16 · 20 · 24 · 32 px)
          </h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {ICON_LIST.map(([name, Comp]) => (
              <div
                key={name}
                className="stone-panel flex flex-col items-center gap-1.5 p-2"
              >
                <div className="flex items-end gap-1.5 text-slate-900">
                  <Comp size={16} />
                  <Comp size={20} />
                  <Comp size={24} />
                  <Comp size={32} />
                </div>
                <span className="font-display text-[10px] font-extrabold text-slate-700">
                  {name}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
