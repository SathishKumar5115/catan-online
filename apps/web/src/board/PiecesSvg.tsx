import type { HarborType, SeatColor } from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import {
  getSeatTones,
  HARBOR_LABELS,
  RESOURCE_META,
  SEAT_STYLES,
} from '../lib/theme.js';
import { ShapeMarkPath } from '../components/SeatMark.js';
import { tokenPips, type Point2D } from './geometry.js';

/**
 * Straight flat-ended polygon road along edge (a -> b):
 * - width 0.20*s, inset 0.20*s from each corner so it never runs under a settlement
 * - 40%-width lighter top face for 3D depth
 * - shadow offset scales at 0.04*s
 * - never uses round line caps and never draws marks/dots inside roads
 */
export function RoadPieceSvg({
  a,
  b,
  hexSize,
  color,
  colorBlind,
  pop = false,
}: {
  a: Point2D;
  b: Point2D;
  hexSize: number;
  color: SeatColor;
  colorBlind: boolean;
  pop?: boolean;
}) {
  const tones = getSeatTones(color, colorBlind);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const inset = 0.2 * hexSize;
  const halfW = (0.2 * hexSize) / 2;
  const x1 = a.x + ux * inset;
  const y1 = a.y + uy * inset;
  const x2 = b.x - ux * inset;
  const y2 = b.y - uy * inset;

  const p1 = `${(x1 + nx * halfW).toFixed(2)},${(y1 + ny * halfW).toFixed(2)}`;
  const p2 = `${(x2 + nx * halfW).toFixed(2)},${(y2 + ny * halfW).toFixed(2)}`;
  const p3 = `${(x2 - nx * halfW).toFixed(2)},${(y2 - ny * halfW).toFixed(2)}`;
  const p4 = `${(x1 - nx * halfW).toFixed(2)},${(y1 - ny * halfW).toFixed(2)}`;

  // Top face strip (40% of width on the lighter side)
  const topOuter = halfW * 0.92;
  const topInner = halfW * 0.12;
  const t1 = `${(x1 + nx * topOuter).toFixed(2)},${(y1 + ny * topOuter).toFixed(2)}`;
  const t2 = `${(x2 + nx * topOuter).toFixed(2)},${(y2 + ny * topOuter).toFixed(2)}`;
  const t3 = `${(x2 + nx * topInner).toFixed(2)},${(y2 + ny * topInner).toFixed(2)}`;
  const t4 = `${(x1 + nx * topInner).toFixed(2)},${(y1 + ny * topInner).toFixed(2)}`;

  const shadowOffY = 0.04 * hexSize;
  const s1 = `${(x1 + nx * halfW).toFixed(2)},${(y1 + ny * halfW + shadowOffY).toFixed(2)}`;
  const s2 = `${(x2 + nx * halfW).toFixed(2)},${(y2 + ny * halfW + shadowOffY).toFixed(2)}`;
  const s3 = `${(x2 - nx * halfW).toFixed(2)},${(y2 - ny * halfW + shadowOffY).toFixed(2)}`;
  const s4 = `${(x1 - nx * halfW).toFixed(2)},${(y1 - ny * halfW + shadowOffY).toFixed(2)}`;

  return (
    <g
      data-piece="road"
      className={pop ? 'catan-build-pop' : undefined}
    >
      <polygon points={`${s1} ${s2} ${s3} ${s4}`} fill="rgba(0,0,0,0.26)" />
      <polygon
        points={`${p1} ${p2} ${p3} ${p4}`}
        fill={tones.base}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      <polygon
        points={`${t1} ${t2} ${t3} ${t4}`}
        fill={tones.light}
        fillOpacity="0.82"
      />
    </g>
  );
}

/**
 * Three-quarter view barn settlement:
 * - Front face pentagon: 0.40*s wide x 0.42*s tall in base tone + arched dark door (0.09*s x 0.12*s)
 * - Right side wall + roof slope parallelogram: 0.15*s deep receding up & right in darker tone
 * - Corner point sits at the middle of the barn's base, 0.12*s above its bottom edge
 * - Dark 1.5px #1A1A1A outline on all seat colours (including white)
 * - Colour-blind shape mark drawn ONLY when `colorBlind === true`
 */
export function SettlementPieceSvg({
  x,
  y,
  hexSize,
  color,
  colorBlind,
  pop = false,
}: {
  x: number;
  y: number;
  hexSize: number;
  color: SeatColor;
  colorBlind: boolean;
  pop?: boolean;
}) {
  const tones = getSeatTones(color, colorBlind);
  const s = hexSize;
  const w = 0.4 * s;
  const h = 0.42 * s;
  const base = 0.12 * s;
  const topY = base - h;
  const eaveY = base - h * 0.58;
  const halfW = w / 2;
  const dx = 0.15 * s;
  const dy = -0.095 * s;
  const doorW = 0.09 * s;
  const doorH = 0.12 * s;
  const shadowOffY = 0.04 * s;

  // Center the 3D silhouette slightly left so the barn sits centred on the corner
  const ox = -dx * 0.35;

  const frontPoints = [
    `${ox.toFixed(2)},${topY.toFixed(2)}`,
    `${(ox + halfW).toFixed(2)},${eaveY.toFixed(2)}`,
    `${(ox + halfW).toFixed(2)},${base.toFixed(2)}`,
    `${(ox - halfW).toFixed(2)},${base.toFixed(2)}`,
    `${(ox - halfW).toFixed(2)},${eaveY.toFixed(2)}`,
  ].join(' ');

  const sideWallPoints = [
    `${(ox + halfW).toFixed(2)},${eaveY.toFixed(2)}`,
    `${(ox + halfW + dx).toFixed(2)},${(eaveY + dy).toFixed(2)}`,
    `${(ox + halfW + dx).toFixed(2)},${(base + dy).toFixed(2)}`,
    `${(ox + halfW).toFixed(2)},${base.toFixed(2)}`,
  ].join(' ');

  const roofSlopePoints = [
    `${ox.toFixed(2)},${topY.toFixed(2)}`,
    `${(ox + dx).toFixed(2)},${(topY + dy).toFixed(2)}`,
    `${(ox + halfW + dx).toFixed(2)},${(eaveY + dy).toFixed(2)}`,
    `${(ox + halfW).toFixed(2)},${eaveY.toFixed(2)}`,
  ].join(' ');

  const mark = SEAT_STYLES[color].mark;
  const markFill = color === 'white' ? '#1E293B' : '#FFFFFF';

  return (
    <g
      data-piece="settlement"
      transform={`translate(${x.toFixed(2)}, ${y.toFixed(2)})`}
      className={pop ? 'catan-build-pop' : undefined}
    >
      {/* Scaled soft shadow ellipse */}
      <ellipse
        cx={(ox + dx * 0.35).toFixed(2)}
        cy={(base + shadowOffY * 0.45).toFixed(2)}
        rx={(w * 0.74).toFixed(2)}
        ry={(0.11 * s).toFixed(2)}
        fill="rgba(0,0,0,0.26)"
      />
      {/* Right side wall (darker) */}
      <polygon
        points={sideWallPoints}
        fill={tones.dark}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Right roof slope (darker) */}
      <polygon
        points={roofSlopePoints}
        fill={tones.dark}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Front pentagon face (base) */}
      <polygon
        points={frontPoints}
        fill={tones.base}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Roof ridge highlight */}
      <line
        x1={ox}
        y1={topY}
        x2={ox + dx}
        y2={topY + dy}
        stroke={tones.light}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      {/* Dark arched door */}
      <path
        d={`M ${(ox - doorW / 2).toFixed(2)} ${base.toFixed(2)} V ${(base - doorH * 0.62).toFixed(2)} A ${(doorW / 2).toFixed(2)} ${(doorW / 2).toFixed(2)} 0 0 1 ${(ox + doorW / 2).toFixed(2)} ${(base - doorH * 0.62).toFixed(2)} V ${base.toFixed(2)} Z`}
        fill="#1E293B"
      />
      {/* Shape mark ONLY when colorBlind is on */}
      {colorBlind && (
        <g
          transform={`translate(${(ox - 0.08 * s).toFixed(2)}, ${(eaveY - 0.03 * s).toFixed(2)}) scale(${((0.16 * s) / 24).toFixed(3)})`}
        >
          <ShapeMarkPath
            mark={mark}
            fill={markFill}
            stroke="#1A1A1A"
            strokeWidth={1.5}
          />
        </g>
      )}
    </g>
  );
}

/**
 * Three-quarter view city (~1.5x scaled to match the larger settlement barn):
 * - Tower on left (0.24*s wide, 0.63*s tall) with gable roof & 2 dark windows
 * - Barn on right (0.33*s wide, 0.38*s tall) with arched dark door
 * - 0.15*s side depth, 1.5px #1A1A1A outline, 0.04*s scaled shadow
 */
export function CityPieceSvg({
  x,
  y,
  hexSize,
  color,
  colorBlind,
  pop = false,
}: {
  x: number;
  y: number;
  hexSize: number;
  color: SeatColor;
  colorBlind: boolean;
  pop?: boolean;
}) {
  const tones = getSeatTones(color, colorBlind);
  const s = hexSize;
  const base = 0.12 * s;
  const dx = 0.145 * s;
  const dy = -0.092 * s;
  const shadowOffY = 0.04 * s;

  const towerW = 0.24 * s;
  const towerH = 0.63 * s;
  const barnW = 0.33 * s;
  const barnH = 0.38 * s;

  const leftX = -(towerW + barnW) / 2 - dx * 0.2;
  const joinX = leftX + towerW;
  const rightX = joinX + barnW;

  const towerTopY = base - towerH;
  const towerEaveY = base - towerH * 0.78;
  const barnTopY = base - barnH;
  const barnEaveY = base - barnH * 0.62;
  const towerMidX = leftX + towerW / 2;
  const barnMidX = joinX + barnW / 2;

  const doorW = 0.085 * s;
  const doorH = 0.115 * s;
  const winW = 0.068 * s;
  const winH = 0.075 * s;

  const mark = SEAT_STYLES[color].mark;
  const markFill = color === 'white' ? '#1E293B' : '#FFFFFF';

  return (
    <g
      data-piece="city"
      transform={`translate(${x.toFixed(2)}, ${y.toFixed(2)})`}
      className={pop ? 'catan-build-pop' : undefined}
    >
      {/* Scaled shadow ellipse */}
      <ellipse
        cx={(leftX + (towerW + barnW + dx) / 2).toFixed(2)}
        cy={(base + shadowOffY * 0.5).toFixed(2)}
        rx={(0.39 * s).toFixed(2)}
        ry={(0.12 * s).toFixed(2)}
        fill="rgba(0,0,0,0.27)"
      />

      {/* Tower right side & roof slope (darker) */}
      <polygon
        points={`${towerMidX},${towerTopY} ${towerMidX + dx},${towerTopY + dy} ${joinX + dx},${towerEaveY + dy} ${joinX},${towerEaveY}`}
        fill={tones.dark}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <polygon
        points={`${joinX},${towerEaveY} ${joinX + dx},${towerEaveY + dy} ${joinX + dx},${barnEaveY + dy} ${joinX},${barnEaveY}`}
        fill={tones.dark}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Barn right side wall & roof slope (darker) */}
      <polygon
        points={`${rightX},${barnEaveY} ${rightX + dx},${barnEaveY + dy} ${rightX + dx},${base + dy} ${rightX},${base}`}
        fill={tones.dark}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <polygon
        points={`${barnMidX},${barnTopY} ${barnMidX + dx},${barnTopY + dy} ${rightX + dx},${barnEaveY + dy} ${rightX},${barnEaveY}`}
        fill={tones.dark}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Combined front facade: tower + barn */}
      <polygon
        points={`${leftX},${base} ${leftX},${towerEaveY} ${towerMidX},${towerTopY} ${joinX},${towerEaveY} ${joinX},${barnEaveY} ${barnMidX},${barnTopY} ${rightX},${barnEaveY} ${rightX},${base}`}
        fill={tones.base}
        stroke="#1A1A1A"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Light roof ridges */}
      <line
        x1={towerMidX}
        y1={towerTopY}
        x2={towerMidX + dx}
        y2={towerTopY + dy}
        stroke={tones.light}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <line
        x1={barnMidX}
        y1={barnTopY}
        x2={barnMidX + dx}
        y2={barnTopY + dy}
        stroke={tones.light}
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* Two dark windows on tower */}
      <rect
        x={(towerMidX - winW / 2).toFixed(2)}
        y={(towerEaveY + 0.06 * s).toFixed(2)}
        width={winW.toFixed(2)}
        height={winH.toFixed(2)}
        rx="1.2"
        fill="#1E293B"
      />
      <rect
        x={(towerMidX - winW / 2).toFixed(2)}
        y={(towerEaveY + 0.195 * s).toFixed(2)}
        width={winW.toFixed(2)}
        height={winH.toFixed(2)}
        rx="1.2"
        fill="#1E293B"
      />

      {/* Arched door on barn */}
      <path
        d={`M ${(barnMidX - doorW / 2).toFixed(2)} ${base.toFixed(2)} V ${(base - doorH * 0.6).toFixed(2)} A ${(doorW / 2).toFixed(2)} ${(doorW / 2).toFixed(2)} 0 0 1 ${(barnMidX + doorW / 2).toFixed(2)} ${(base - doorH * 0.6).toFixed(2)} V ${base.toFixed(2)} Z`}
        fill="#1E293B"
      />

      {/* Shape mark ONLY when colorBlind is on */}
      {colorBlind && (
        <g
          transform={`translate(${(barnMidX - 0.08 * s).toFixed(2)}, ${(barnEaveY - 0.02 * s).toFixed(2)}) scale(${((0.16 * s) / 24).toFixed(3)})`}
        >
          <ShapeMarkPath
            mark={mark}
            fill={markFill}
            stroke="#1A1A1A"
            strokeWidth={1.5}
          />
        </g>
      )}
    </g>
  );
}

/**
 * Rounded-square ivory number token (0.62*s square, corner radius 0.10*s):
 * - 0.42*s extra-bold Nunito number (6 & 8 in #C62828, others #1E4D2B)
 * - Probability pips radius 0.032*s, spacing 0.075*s
 * - Centred 0.14*s below hex centre; dimmed to 60% while robber is on the hex
 */
export function NumberTokenSvg({
  x,
  y,
  hexSize,
  token,
  dimmed = false,
}: {
  x: number;
  y: number;
  hexSize: number;
  token: number;
  dimmed?: boolean;
}) {
  const s = hexSize;
  const size = 0.62 * s;
  const half = size / 2;
  const rx = 0.1 * s;
  const isRed = token === 6 || token === 8;
  const textColor = isRed ? '#C62828' : '#1E4D2B';
  const pips = tokenPips(token);
  const pipR = 0.032 * s;
  const pipSpacing = 0.075 * s;
  const lipOffset = 0.04 * s;

  return (
    <g
      data-testid="number-token"
      transform={`translate(${x.toFixed(2)}, ${(y + 0.14 * s).toFixed(2)})`}
      opacity={dimmed ? 0.6 : 1}
    >
      {/* Darker bottom thickness lip */}
      <rect
        x={(-half).toFixed(2)}
        y={(-half + lipOffset).toFixed(2)}
        width={size.toFixed(2)}
        height={size.toFixed(2)}
        rx={rx.toFixed(2)}
        fill="#B8AA86"
      />
      {/* Main ivory tile */}
      <rect
        x={(-half).toFixed(2)}
        y={(-half).toFixed(2)}
        width={size.toFixed(2)}
        height={size.toFixed(2)}
        rx={rx.toFixed(2)}
        fill="#F4ECDA"
        stroke="#C8BB98"
        strokeWidth="1.2"
      />
      <text
        y={(0.08 * s).toFixed(2)}
        textAnchor="middle"
        fontFamily="Nunito, sans-serif"
        fontWeight="800"
        fontSize={(0.42 * s).toFixed(2)}
        fill={textColor}
      >
        {token}
      </text>
      <g transform={`translate(0, ${(0.205 * s).toFixed(2)})`}>
        {Array.from({ length: pips }).map((_, idx) => {
          const px = (idx - (pips - 1) / 2) * pipSpacing;
          return (
            <circle
              key={idx}
              cx={px.toFixed(2)}
              cy="0"
              r={pipR.toFixed(2)}
              fill={textColor}
            />
          );
        })}
      </g>
    </g>
  );
}

/**
 * Short wooden harbor plank: width 0.09*s, flat ends, wood colour #8B5A2B with 1px darker outline.
 */
function PierPlankSvg({
  start,
  end,
  hexSize,
}: {
  start: Point2D;
  end: Point2D;
  hexSize: number;
}) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const hw = (0.09 * hexSize) / 2;

  const poly = [
    `${(start.x + nx * hw).toFixed(2)},${(start.y + ny * hw).toFixed(2)}`,
    `${(end.x + nx * hw).toFixed(2)},${(end.y + ny * hw).toFixed(2)}`,
    `${(end.x - nx * hw).toFixed(2)},${(end.y - ny * hw).toFixed(2)}`,
    `${(start.x - nx * hw).toFixed(2)},${(start.y - ny * hw).toFixed(2)}`,
  ].join(' ');

  const hi1 = hw * 0.8;
  const hi2 = hw * 0.1;
  const topPoly = [
    `${(start.x + nx * hi1).toFixed(2)},${(start.y + ny * hi1).toFixed(2)}`,
    `${(end.x + nx * hi1).toFixed(2)},${(end.y + ny * hi1).toFixed(2)}`,
    `${(end.x + nx * hi2).toFixed(2)},${(end.y + ny * hi2).toFixed(2)}`,
    `${(start.x + nx * hi2).toFixed(2)},${(start.y + ny * hi2).toFixed(2)}`,
  ].join(' ');

  return (
    <g>
      <polygon
        points={poly}
        fill="#8B5A2B"
        stroke="#3E2712"
        strokeWidth="1"
        strokeLinejoin="miter"
      />
      <polygon points={topPoly} fill="#B27B46" fillOpacity="0.8" />
    </g>
  );
}

/**
 * Harbor (port):
 * - Badge art at 0.62*s across (radius 0.31*s), centred 0.85*s out from coastal edge midpoint along outward normal
 * - White rounded pill under badge with 0.22*s bold dark ratio text ("3:1" or "2:1")
 * - Two short wooden planks, 0.09*s wide, 0.45*s long, starting at each corner towards the badge and stopping in the water before the badge
 */
export function HarborSvg({
  type,
  cornerA,
  cornerB,
  outwardUnit,
  hexSize,
  manifest,
  testId,
}: {
  type: HarborType;
  cornerA: Point2D;
  cornerB: Point2D;
  outwardUnit: Point2D;
  hexSize: number;
  manifest: ArtManifest | null;
  testId?: string;
}) {
  const s = hexSize;
  const mid = {
    x: (cornerA.x + cornerB.x) / 2,
    y: (cornerA.y + cornerB.y) / 2,
  };
  const badgeCenter = {
    x: mid.x + outwardUnit.x * 0.85 * s,
    y: mid.y + outwardUnit.y * 0.85 * s,
  };
  const badgeRadius = (0.62 * s) / 2;

  const makePlank = (corner: Point2D) => {
    const vx = badgeCenter.x - corner.x;
    const vy = badgeCenter.y - corner.y;
    const dist = Math.hypot(vx, vy) || 1;
    // Start at the corner and extend 0.45*s towards the badge, always stopping before the badge rim
    const maxLen = Math.max(0.1 * s, dist - badgeRadius - 0.04 * s);
    const plankLen = Math.min(0.45 * s, maxLen);
    const end = {
      x: corner.x + (vx / dist) * plankLen,
      y: corner.y + (vy / dist) * plankLen,
    };
    return { start: corner, end };
  };

  const plankA = makePlank(cornerA);
  const plankB = makePlank(cornerB);

  const badgeUrl =
    manifest?.harbors[type]?.['192'] ?? manifest?.harbors[type]?.['96'] ?? null;
  const ratioText = HARBOR_LABELS[type];
  const fallbackFill = type === 'generic' ? '#1E5B88' : RESOURCE_META[type].bg;
  const pillW = 0.56 * s;
  const pillH = 0.28 * s;
  const pillY = badgeCenter.y + badgeRadius * 0.72;

  return (
    <g data-testid={testId}>
      <PierPlankSvg start={plankA.start} end={plankA.end} hexSize={s} />
      <PierPlankSvg start={plankB.start} end={plankB.end} hexSize={s} />

      {badgeUrl ? (
        <image
          href={badgeUrl}
          x={(badgeCenter.x - badgeRadius).toFixed(2)}
          y={(badgeCenter.y - badgeRadius).toFixed(2)}
          width={(badgeRadius * 2).toFixed(2)}
          height={(badgeRadius * 2).toFixed(2)}
        />
      ) : (
        <g>
          <circle
            cx={badgeCenter.x.toFixed(2)}
            cy={badgeCenter.y.toFixed(2)}
            r={badgeRadius.toFixed(2)}
            fill={fallbackFill}
            stroke="#5C3A1E"
            strokeWidth="2.5"
          />
          <text
            x={badgeCenter.x.toFixed(2)}
            y={(badgeCenter.y + 0.08 * s).toFixed(2)}
            textAnchor="middle"
            fontFamily="Nunito, sans-serif"
            fontSize={(0.24 * s).toFixed(2)}
            fontWeight="800"
            fill="#FFFFFF"
          >
            {type === 'generic' ? '3:1' : RESOURCE_META[type].short[0]}
          </text>
        </g>
      )}

      {/* White rounded ratio pill under badge */}
      <rect
        x={(badgeCenter.x - pillW / 2).toFixed(2)}
        y={pillY.toFixed(2)}
        width={pillW.toFixed(2)}
        height={pillH.toFixed(2)}
        rx={(pillH / 2).toFixed(2)}
        fill="#FFFFFF"
        stroke="#334155"
        strokeWidth="1.2"
      />
      <text
        x={badgeCenter.x.toFixed(2)}
        y={(pillY + pillH * 0.76).toFixed(2)}
        textAnchor="middle"
        fontFamily="Nunito, sans-serif"
        fontWeight="800"
        fontSize={(0.22 * s).toFixed(2)}
        fill="#1E293B"
      >
        {ratioText}
      </text>
    </g>
  );
}
