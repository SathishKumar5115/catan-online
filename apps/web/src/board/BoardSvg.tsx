import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react';
import type {
  PlayerView,
  Resource,
  SeatColor,
  Terrain,
} from '@catan/shared';
import type { ArtManifest } from '../lib/art.js';
import {
  getSeatHex,
  HARBOR_LABELS,
  RESOURCE_META,
  SEAT_STYLES,
  TERRAIN_COLORS,
} from '../lib/theme.js';
import { ShapeMarkPath } from '../components/SeatMark.js';
import {
  buildCoastlinePolygon,
  computeBoardBounds,
  computeHarborGeometry,
  cornerToPixel,
  edgeToPixels,
  gridToPixel,
  hexPolygonPoints,
  pointsToSvgString,
  tokenPips,
  type Point2D,
} from './geometry.js';
import type { BoardActionMode, LegalBoardSpots } from './legal-spots.js';

export interface PendingSpotSelection {
  readonly kind: 'settlement' | 'road' | 'city' | 'robber';
  readonly targetId: string;
}

export interface FlyingCardAnim {
  readonly id: string;
  readonly from: Point2D;
  readonly resource: Resource;
  readonly seat: number;
}

interface BoardSvgProps {
  view: PlayerView;
  seatColors: ReadonlyMap<number, SeatColor>;
  viewerColor: SeatColor;
  colorBlind: boolean;
  reduceMotion: boolean;
  isTouch: boolean;
  isPhone: boolean;
  manifest: ArtManifest | null;
  legalSpots: LegalBoardSpots;
  activeMode: BoardActionMode;
  pendingSpot: PendingSpotSelection | null;
  flashingHexIds: ReadonlySet<string>;
  recentPieceIds: ReadonlySet<string>;
  flyingCards: readonly FlyingCardAnim[];
  fitNonce: number;
  disabled: boolean;
  onSelectSpot: (spot: PendingSpotSelection | null) => void;
  onConfirmSpot: (spot: PendingSpotSelection) => void;
}

const HEX_SIZE = 58;

function FallbackTerrainIcon({ terrain, x, y }: { terrain: Terrain; x: number; y: number }) {
  switch (terrain) {
    case 'forest':
      return (
        <g transform={`translate(${x - 10}, ${y - 34})`} opacity="0.9">
          <polygon points="10,2 3,12 7,12 2,19 18,19 13,12 17,12" fill="#FFFFFF" stroke="#14532D" strokeWidth="1.2" />
        </g>
      );
    case 'pasture':
      return (
        <g transform={`translate(${x - 10}, ${y - 32})`} opacity="0.95">
          <circle cx="7" cy="9" r="3.5" fill="#FFFFFF" />
          <circle cx="12" cy="8.5" r="4" fill="#FFFFFF" />
          <circle cx="10" cy="11.5" r="3.5" fill="#FFFFFF" />
          <circle cx="5.5" cy="9.5" r="2" fill="#334155" />
        </g>
      );
    case 'fields':
      return (
        <g transform={`translate(${x - 10}, ${y - 34})`} opacity="0.9">
          <path d="M10 3v15M10 6l-3-2M10 6l3-2M10 10l-3.5-2M10 10l3.5-2M10 14l-3-2M10 14l3-2" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        </g>
      );
    case 'hills':
      return (
        <g transform={`translate(${x - 11}, ${y - 32})`} opacity="0.95">
          <rect x="2" y="10" width="8" height="4.5" rx="0.8" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="1" />
          <rect x="11" y="10" width="8" height="4.5" rx="0.8" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="1" />
          <rect x="6.5" y="4.5" width="8" height="4.5" rx="0.8" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="1" />
        </g>
      );
    case 'mountains':
      return (
        <g transform={`translate(${x - 11}, ${y - 32})`} opacity="0.95">
          <polygon points="2,16 8,5 13,11 16,7 21,16" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      );
    case 'desert':
      return (
        <g transform={`translate(${x - 9}, ${y - 30})`} opacity="0.85">
          <path d="M9 17V5M9 11H5V8M9 9h4V6.5" stroke="#4D7C0F" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </g>
      );
  }
}

function PieceSettlement({
  x,
  y,
  color,
  colorBlind,
  pop,
}: {
  x: number;
  y: number;
  color: SeatColor;
  colorBlind: boolean;
  pop?: boolean;
}) {
  const fill = getSeatHex(color, colorBlind);
  const mark = SEAT_STYLES[color].mark;
  const markFill = color === 'white' ? '#1E293B' : '#FFFFFF';
  return (
    <g
      transform={`translate(${x}, ${y})`}
      className={pop ? 'catan-build-pop' : undefined}
    >
      <polygon
        points="0,-13 11,-4 11,10 -11,10 -11,-4"
        fill={fill}
        stroke="#0F172A"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <g transform="translate(-6, -4.5) scale(0.5)">
        <ShapeMarkPath mark={mark} fill={markFill} stroke="#0F172A" strokeWidth={1.1} />
      </g>
    </g>
  );
}

function PieceCity({
  x,
  y,
  color,
  colorBlind,
  pop,
}: {
  x: number;
  y: number;
  color: SeatColor;
  colorBlind: boolean;
  pop?: boolean;
}) {
  const fill = getSeatHex(color, colorBlind);
  const mark = SEAT_STYLES[color].mark;
  const markFill = color === 'white' ? '#1E293B' : '#FFFFFF';
  return (
    <g
      transform={`translate(${x}, ${y})`}
      className={pop ? 'catan-build-pop' : undefined}
    >
      <polygon
        points="-14,11 -14,-2 -4,-2 -4,-13 4,-17 12,-13 12,11"
        fill={fill}
        stroke="#0F172A"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <g transform="translate(-4.5, -4) scale(0.52)">
        <ShapeMarkPath mark={mark} fill={markFill} stroke="#0F172A" strokeWidth={1.1} />
      </g>
    </g>
  );
}

function PieceRoad({
  a,
  b,
  color,
  colorBlind,
  pop,
}: {
  a: Point2D;
  b: Point2D;
  color: SeatColor;
  colorBlind: boolean;
  pop?: boolean;
}) {
  const fill = getSeatHex(color, colorBlind);
  const mark = SEAT_STYLES[color].mark;
  const markFill = color === 'white' ? '#1E293B' : '#FFFFFF';
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  // Slightly inset from corners so buildings sit neatly over junctions
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const x1 = a.x + dx * 0.16;
  const y1 = a.y + dy * 0.16;
  const x2 = b.x - dx * 0.16;
  const y2 = b.y - dy * 0.16;

  return (
    <g className={pop ? 'catan-build-pop' : undefined}>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke="#0F172A"
        strokeWidth="12.5"
        strokeLinecap="round"
      />
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={fill}
        strokeWidth="8.2"
        strokeLinecap="round"
      />
      <g transform={`translate(${midX - 4.2}, ${midY - 4.2}) scale(0.35)`}>
        <ShapeMarkPath mark={mark} fill={markFill} stroke="#0F172A" strokeWidth={1.2} />
      </g>
    </g>
  );
}

export function BoardSvg({
  view,
  seatColors,
  viewerColor,
  colorBlind,
  reduceMotion,
  isTouch,
  isPhone,
  manifest,
  legalSpots,
  activeMode,
  pendingSpot,
  flashingHexIds,
  recentPieceIds,
  flyingCards,
  fitNonce,
  disabled,
  onSelectSpot,
  onConfirmSpot,
}: BoardSvgProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, Point2D>>(new Map());
  const pinchStartRef = useRef<{ dist: number; scale: number; mid: Point2D; pan: Point2D } | null>(
    null,
  );
  const dragStartRef = useRef<{ ptr: Point2D; pan: Point2D; moved: boolean } | null>(null);
  const lastTapRef = useRef<number>(0);

  const bounds = useMemo(() => computeBoardBounds(view.board, HEX_SIZE, 1.35), [view.board]);
  const coastline = useMemo(() => buildCoastlinePolygon(view.board, HEX_SIZE), [view.board]);
  const harbors = useMemo(() => computeHarborGeometry(view.board, HEX_SIZE, 0.72), [view.board]);

  const resetFit = useCallback(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetFit();
  }, [fitNonce, view.board.layout, resetFit]);

  // On 30-hex board on phone, auto zoom-in one step when a placement starts and return to fit after
  const wasPlacingRef = useRef(false);
  useEffect(() => {
    const isPlacing = activeMode !== null;
    if (isPhone && view.board.layout === 'ext56') {
      if (isPlacing && !wasPlacingRef.current) {
        setScale((s) => (s < 1.3 ? 1.35 : s));
      } else if (!isPlacing && wasPlacingRef.current) {
        resetFit();
      }
    }
    wasPlacingRef.current = isPlacing;
  }, [activeMode, isPhone, view.board.layout, resetFit]);

  const clampPan = useCallback(
    (nx: number, ny: number, nextScale: number): Point2D => {
      if (nextScale <= 1.02) return { x: 0, y: 0 };
      const maxX = (bounds.width * (nextScale - 1)) / 2;
      const maxY = (bounds.height * (nextScale - 1)) / 2;
      return {
        x: Math.max(-maxX, Math.min(maxX, nx)),
        y: Math.max(-maxY, Math.min(maxY, ny)),
      };
    },
    [bounds.width, bounds.height],
  );

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const nextScale = Math.max(1, Math.min(2.8, scale * factor));
    if (nextScale <= 1.02) {
      resetFit();
      return;
    }
    const relX = (e.clientX - rect.left) / rect.width - 0.5;
    const relY = (e.clientY - rect.top) / rect.height - 0.5;
    const scaleDelta = nextScale / scale;
    const nextPan = clampPan(
      pan.x - relX * bounds.width * (scaleDelta - 1) * 0.45,
      pan.y - relY * bounds.height * (scaleDelta - 1) * 0.45,
      nextScale,
    );
    setScale(nextScale);
    setPan(nextPan);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    if (target.closest('[data-board-interactive="true"]')) {
      return;
    }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2!.x - p1!.x, p2!.y - p1!.y) || 1;
      pinchStartRef.current = {
        dist,
        scale,
        mid: { x: (p1!.x + p2!.x) / 2, y: (p1!.y + p2!.y) / 2 },
        pan,
      };
      dragStartRef.current = null;
      return;
    }

    // Double-tap empty sea resets zoom
    const now = Date.now();
    if (now - lastTapRef.current < 300) {
      resetFit();
      onSelectSpot(null);
      lastTapRef.current = 0;
      return;
    }
    lastTapRef.current = now;

    // Only allow drag-pan when zoomed in (stops accidental board drag on phones)
    if (scale > 1.02) {
      dragStartRef.current = {
        ptr: { x: e.clientX, y: e.clientY },
        pan,
        moved: false,
      };
    } else if (pendingSpot) {
      onSelectSpot(null);
    }
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2!.x - p1!.x, p2!.y - p1!.y) || 1;
      const ratio = dist / pinchStartRef.current.dist;
      const nextScale = Math.max(1, Math.min(2.8, pinchStartRef.current.scale * ratio));
      if (nextScale <= 1.02) {
        resetFit();
      } else {
        const mid = { x: (p1!.x + p2!.x) / 2, y: (p1!.y + p2!.y) / 2 };
        const rect = containerRef.current?.getBoundingClientRect();
        const pxToSvg = rect ? bounds.width / rect.width / nextScale : 1;
        const dx = (mid.x - pinchStartRef.current.mid.x) * pxToSvg;
        const dy = (mid.y - pinchStartRef.current.mid.y) * pxToSvg;
        setScale(nextScale);
        setPan(
          clampPan(
            pinchStartRef.current.pan.x + dx,
            pinchStartRef.current.pan.y + dy,
            nextScale,
          ),
        );
      }
      return;
    }

    if (dragStartRef.current && scale > 1.02) {
      const rect = containerRef.current?.getBoundingClientRect();
      const pxToSvg = rect ? bounds.width / rect.width / scale : 1;
      const dx = (e.clientX - dragStartRef.current.ptr.x) * pxToSvg;
      const dy = (e.clientY - dragStartRef.current.ptr.y) * pxToSvg;
      if (Math.hypot(dx, dy) > 4) {
        dragStartRef.current.moved = true;
      }
      setPan(
        clampPan(
          dragStartRef.current.pan.x + dx,
          dragStartRef.current.pan.y + dy,
          scale,
        ),
      );
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (dragStartRef.current && !dragStartRef.current.moved && pendingSpot) {
      onSelectSpot(null);
    }
    dragStartRef.current = null;
  };

  const viewBox = useMemo(() => {
    const w = bounds.width / scale;
    const h = bounds.height / scale;
    const cx = bounds.minX + bounds.width / 2 - pan.x;
    const cy = bounds.minY + bounds.height / 2 - pan.y;
    return `${(cx - w / 2).toFixed(2)} ${(cy - h / 2).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)}`;
  }, [bounds, scale, pan]);

  const hitRadius = isTouch ? 18 : 15;
  const robberHex = view.board.hexes.find((h) => h.id === view.robberHexId);
  const robberPos = robberHex
    ? gridToPixel(robberHex.x, robberHex.y, HEX_SIZE)
    : { x: 0, y: 0 };

  const seaUrl = manifest?.sea?.['1920'] ?? null;
  const robberUrl = manifest?.robber?.['256'] ?? manifest?.robber?.['128'] ?? null;

  const activateTarget = (kind: PendingSpotSelection['kind'], targetId: string) => {
    if (disabled) return;
    if (pendingSpot && pendingSpot.kind === kind && pendingSpot.targetId === targetId) {
      onConfirmSpot(pendingSpot);
    } else {
      onSelectSpot({ kind, targetId });
    }
  };

  const onSpotKeyDown = (
    e: KeyboardEvent<SVGGElement>,
    kind: PendingSpotSelection['kind'],
    targetId: string,
  ) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      activateTarget(kind, targetId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onSelectSpot(null);
    }
  };

  // Compute confirm bubble position for pendingSpot
  const confirmAnchor = useMemo((): Point2D | null => {
    if (!pendingSpot) return null;
    if (pendingSpot.kind === 'settlement' || pendingSpot.kind === 'city') {
      return cornerToPixel(pendingSpot.targetId, HEX_SIZE);
    }
    if (pendingSpot.kind === 'road') {
      return edgeToPixels(pendingSpot.targetId, HEX_SIZE).mid;
    }
    const hex = view.board.hexes.find((h) => h.id === pendingSpot.targetId);
    return hex ? gridToPixel(hex.x, hex.y, HEX_SIZE) : null;
  }, [pendingSpot, view.board.hexes]);

  const showSettlementSpots = activeMode === 'settlement';
  const showCitySpots = activeMode === 'city';
  const showRoadSpots = activeMode === 'road';
  const showRobberSpots = activeMode === 'robber';

  return (
    <div
      ref={containerRef}
      data-testid="catan-board-container"
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="relative h-full w-full select-none overflow-hidden bg-[#2b87c3] touch-none"
    >
      <svg
        data-testid="catan-board-svg"
        viewBox={viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="h-full w-full"
        role="img"
        aria-label={`Catan ${view.board.layout === 'ext56' ? '5-6 player' : 'base'} island board`}
      >
        <defs>
          {view.board.hexes.map((hex) => {
            const pts = pointsToSvgString(hexPolygonPoints(hex, HEX_SIZE, 1.1));
            return (
              <clipPath key={`clip-${hex.id}`} id={`hex-clip-${hex.id}`}>
                <polygon points={pts} />
              </clipPath>
            );
          })}
          <filter id="catan-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0f172a" floodOpacity="0.35" />
          </filter>
        </defs>

        {/* Sea backdrop */}
        <rect
          x={bounds.minX - 400}
          y={bounds.minY - 400}
          width={bounds.width + 800}
          height={bounds.height + 800}
          fill="#2b87c3"
        />
        {seaUrl && (
          <image
            href={seaUrl}
            x={bounds.minX - 180}
            y={bounds.minY - 180}
            width={bounds.width + 360}
            height={bounds.height + 360}
            preserveAspectRatio="xMidYMid slice"
            opacity="0.92"
          />
        )}

        {/* Coastal white foam + warm sand ring around the island */}
        {coastline.length > 0 && (
          <g aria-hidden="true">
            <polygon
              points={pointsToSvgString(coastline)}
              fill="none"
              stroke="#FFFFFF"
              strokeOpacity="0.45"
              strokeWidth="26"
              strokeLinejoin="round"
            />
            <polygon
              points={pointsToSvgString(coastline)}
              fill="#EAD7A7"
              stroke="#EAD7A7"
              strokeWidth="14"
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Harbors: piers + badge + ratio label */}
        <g aria-label="Harbors">
          {harbors.map((h) => {
            const badgeUrl =
              manifest?.harbors[h.slot.type]?.['192'] ??
              manifest?.harbors[h.slot.type]?.['96'] ??
              null;
            const ratioText = HARBOR_LABELS[h.slot.type];
            const fallbackColor =
              h.slot.type === 'generic'
                ? '#1E5B88'
                : RESOURCE_META[h.slot.type].bg;

            return (
              <g key={h.slot.edgeId} data-testid={`harbor-${h.slot.edgeId}`}>
                <line
                  x1={h.badgeCenter.x}
                  y1={h.badgeCenter.y}
                  x2={h.cornerA.x}
                  y2={h.cornerA.y}
                  stroke="#8B5A2B"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                <line
                  x1={h.badgeCenter.x}
                  y1={h.badgeCenter.y}
                  x2={h.cornerB.x}
                  y2={h.cornerB.y}
                  stroke="#8B5A2B"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                {badgeUrl ? (
                  <image
                    href={badgeUrl}
                    x={h.badgeCenter.x - 20}
                    y={h.badgeCenter.y - 20}
                    width="40"
                    height="40"
                    filter="url(#catan-shadow)"
                  />
                ) : (
                  <g>
                    <circle
                      cx={h.badgeCenter.x}
                      cy={h.badgeCenter.y}
                      r="17"
                      fill={fallbackColor}
                      stroke="#78350F"
                      strokeWidth="3"
                    />
                    <text
                      x={h.badgeCenter.x}
                      y={h.badgeCenter.y + 4}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      {h.slot.type === 'generic' ? '?' : RESOURCE_META[h.slot.type].short[0]}
                    </text>
                  </g>
                )}
                <rect
                  x={h.badgeCenter.x - 14}
                  y={h.badgeCenter.y + 15}
                  width="28"
                  height="13"
                  rx="4"
                  fill="#0F172A"
                  fillOpacity="0.86"
                />
                <text
                  x={h.badgeCenter.x}
                  y={h.badgeCenter.y + 24.5}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="800"
                  fill="#FFFFFF"
                >
                  {ratioText}
                </text>
              </g>
            );
          })}
        </g>

        {/* Hex tiles */}
        <g aria-label="Terrain tiles">
          {view.board.hexes.map((hex) => {
            const center = gridToPixel(hex.x, hex.y, HEX_SIZE);
            const pts = hexPolygonPoints(hex, HEX_SIZE, 1.1);
            const ptsStr = pointsToSvgString(pts);
            const tileUrl =
              manifest?.tiles[hex.terrain]?.['512'] ??
              manifest?.tiles[hex.terrain]?.['256'] ??
              null;
            const hexWidth = Math.sqrt(3) * HEX_SIZE;
            const hexHeight = 2 * HEX_SIZE;
            const hasRobber = hex.id === view.robberHexId;
            const isFlashing = flashingHexIds.has(hex.id);
            const isLegalRobber =
              showRobberSpots && legalSpots.robberHexes.includes(hex.id);
            const isRedNum = hex.token === 6 || hex.token === 8;

            return (
              <g key={hex.id} data-testid={`hex-${hex.id}`}>
                <polygon
                  points={ptsStr}
                  fill={TERRAIN_COLORS[hex.terrain]}
                  stroke="#D6C291"
                  strokeWidth="1.2"
                />
                {tileUrl ? (
                  <image
                    href={tileUrl}
                    x={center.x - hexWidth / 2}
                    y={center.y - hexHeight / 2}
                    width={hexWidth}
                    height={hexHeight}
                    preserveAspectRatio="xMidYMid slice"
                    clipPath={`url(#hex-clip-${hex.id})`}
                  />
                ) : (
                  <FallbackTerrainIcon
                    terrain={hex.terrain}
                    x={center.x}
                    y={center.y}
                  />
                )}

                {isFlashing && !reduceMotion && (
                  <polygon
                    points={ptsStr}
                    fill="#FEF08A"
                    className="catan-hex-flash pointer-events-none"
                  />
                )}

                {/* Number token (never on desert) */}
                {hex.token !== null && (
                  <g transform={`translate(${center.x}, ${center.y + 8})`}>
                    <circle
                      r="17"
                      fill="#FDF6E3"
                      stroke="#78350F"
                      strokeWidth="1.8"
                      filter="url(#catan-shadow)"
                    />
                    <text
                      y={hasRobber ? 5 : 2}
                      textAnchor="middle"
                      fontSize="15"
                      fontWeight="800"
                      fill={isRedNum ? '#DC2626' : '#0F172A'}
                    >
                      {hex.token}
                    </text>
                    {/* Robber hides the token's probability dots, keeping the number visible */}
                    {!hasRobber && (
                      <g transform="translate(0, 9.5)">
                        {Array.from({ length: tokenPips(hex.token) }).map(
                          (_, idx, arr) => {
                            const spacing = 4.2;
                            const startX = -((arr.length - 1) * spacing) / 2;
                            return (
                              <circle
                                key={idx}
                                cx={startX + idx * spacing}
                                cy={0}
                                r="1.4"
                                fill={isRedNum ? '#DC2626' : '#334155'}
                              />
                            );
                          },
                        )}
                      </g>
                    )}
                  </g>
                )}

                {/* Legal robber target glow */}
                {isLegalRobber && (() => {
                  const corners = view.board.topology.hexCorners[hex.id] ?? [];
                  const victimSeats = new Set<number>();
                  for (const cid of corners) {
                    const b = view.buildings[cid];
                    if (!b || b.seat === view.self?.seat) continue;
                    const pl = view.players.find((p) => p.seat === b.seat);
                    if (pl && pl.resourceCount > 0) victimSeats.add(b.seat);
                  }
                  return (
                    <g
                      data-board-interactive="true"
                      data-testid={`legal-robber-${hex.id}`}
                      data-victim-count={String(victimSeats.size)}
                      role="button"
                      tabIndex={0}
                      aria-label={`Move robber to ${hex.terrain} ${hex.token ?? 'desert'}`}
                      className="cursor-pointer"
                      onClick={() => activateTarget('robber', hex.id)}
                      onKeyDown={(e) => onSpotKeyDown(e, 'robber', hex.id)}
                    >
                      <polygon
                        points={ptsStr}
                        fill="#F59E0B"
                        fillOpacity="0.24"
                        stroke="#FEF08A"
                        strokeWidth="3.5"
                        className={reduceMotion ? undefined : 'catan-legal-pulse'}
                      />
                    </g>
                  );
                })()}
              </g>
            );
          })}
        </g>

        {/* Built roads */}
        <g aria-label="Roads">
          {Object.entries(view.roads).map(([edgeId, seat]) => {
            const { a, b } = edgeToPixels(edgeId, HEX_SIZE);
            const color = seatColors.get(seat) ?? 'red';
            return (
              <PieceRoad
                key={edgeId}
                a={a}
                b={b}
                color={color}
                colorBlind={colorBlind}
                pop={!reduceMotion && recentPieceIds.has(edgeId)}
              />
            );
          })}
        </g>

        {/* Legal road spots */}
        {showRoadSpots && (
          <g aria-label="Legal road spots">
            {legalSpots.roadEdges.map((edgeId) => {
              const { a, b, mid, angleDeg } = edgeToPixels(edgeId, HEX_SIZE);
              const selected =
                pendingSpot?.kind === 'road' && pendingSpot.targetId === edgeId;
              const len = Math.hypot(b.x - a.x, b.y - a.y) * 0.68;
              return (
                <g
                  key={`legal-road-${edgeId}`}
                  data-board-interactive="true"
                  data-testid={`legal-road-${edgeId}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`Place road at edge ${edgeId}`}
                  className="cursor-pointer"
                  onClick={() => activateTarget('road', edgeId)}
                  onKeyDown={(e) => onSpotKeyDown(e, 'road', edgeId)}
                >
                  {/* Generous invisible hit area */}
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="transparent"
                    strokeWidth={hitRadius * 2}
                  />
                  <rect
                    x={mid.x - len / 2}
                    y={mid.y - 5.5}
                    width={len}
                    height={11}
                    rx={5.5}
                    transform={`rotate(${angleDeg.toFixed(1)} ${mid.x.toFixed(1)} ${mid.y.toFixed(1)})`}
                    fill={selected ? '#FACC15' : '#FEF9C3'}
                    fillOpacity={selected ? 0.95 : 0.8}
                    stroke="#0F172A"
                    strokeWidth="2"
                    className={
                      !selected && !reduceMotion ? 'catan-legal-pulse' : undefined
                    }
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Built settlements and cities */}
        <g aria-label="Buildings">
          {Object.entries(view.buildings).map(([cornerId, b]) => {
            const pt = cornerToPixel(cornerId, HEX_SIZE);
            const color = seatColors.get(b.seat) ?? 'red';
            const pop = !reduceMotion && recentPieceIds.has(cornerId);
            return b.kind === 'city' ? (
              <PieceCity
                key={cornerId}
                x={pt.x}
                y={pt.y}
                color={color}
                colorBlind={colorBlind}
                pop={pop}
              />
            ) : (
              <PieceSettlement
                key={cornerId}
                x={pt.x}
                y={pt.y}
                color={color}
                colorBlind={colorBlind}
                pop={pop}
              />
            );
          })}
        </g>

        {/* Legal settlement / city spots */}
        {(showSettlementSpots || showCitySpots) && (
          <g aria-label="Legal building spots">
            {(showSettlementSpots
              ? legalSpots.settlementCorners
              : legalSpots.cityCorners
            ).map((cornerId) => {
              const pt = cornerToPixel(cornerId, HEX_SIZE);
              const kind = showSettlementSpots ? 'settlement' : 'city';
              const selected =
                pendingSpot?.kind === kind && pendingSpot.targetId === cornerId;
              return (
                <g
                  key={`legal-${kind}-${cornerId}`}
                  data-board-interactive="true"
                  data-testid={`legal-${kind}-${cornerId}`}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    kind === 'settlement'
                      ? `Place settlement at ${cornerId}`
                      : `Upgrade city at ${cornerId}`
                  }
                  className="cursor-pointer"
                  onClick={() => activateTarget(kind, cornerId)}
                  onKeyDown={(e) => onSpotKeyDown(e, kind, cornerId)}
                >
                  <circle cx={pt.x} cy={pt.y} r={hitRadius} fill="transparent" />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={selected ? 13 : 11}
                    fill={selected ? '#FACC15' : '#FEF9C3'}
                    fillOpacity={selected ? 0.96 : 0.85}
                    stroke="#0F172A"
                    strokeWidth="2.4"
                    className={
                      !selected && !reduceMotion ? 'catan-legal-pulse' : undefined
                    }
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Robber standing slightly above hex centre so number token stays legible */}
        <g
          data-testid="board-robber"
          style={{
            transform: `translate(${robberPos.x.toFixed(1)}px, ${(robberPos.y - 16).toFixed(1)}px)`,
            transition: reduceMotion ? 'none' : 'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
          }}
          className="pointer-events-none"
        >
          {robberUrl ? (
            <image
              href={robberUrl}
              x="-21"
              y="-34"
              width="42"
              height="48"
              filter="url(#catan-shadow)"
            />
          ) : (
            <g filter="url(#catan-shadow)">
              <ellipse cx="0" cy="8" rx="12" ry="5" fill="#1E293B" stroke="#FFFFFF" strokeWidth="1.5" />
              <path
                d="M-11,8 C-11,-6 -6,-15 0,-18 C6,-15 11,-6 11,8 Z"
                fill="#1E293B"
                stroke="#FFFFFF"
                strokeWidth="2"
              />
              <circle cx="0" cy="-21" r="7.5" fill="#1E293B" stroke="#FFFFFF" strokeWidth="2" />
              <circle cx="-2.5" cy="-21" r="1.4" fill="#FDE047" />
              <circle cx="2.5" cy="-21" r="1.4" fill="#FDE047" />
            </g>
          )}
        </g>

        {/* Flying resource card particles on production / Monopoly */}
        {!reduceMotion &&
          flyingCards.map((fc) => (
            <g
              key={fc.id}
              transform={`translate(${fc.from.x}, ${fc.from.y})`}
              className="pointer-events-none"
            >
              <rect
                x="-8"
                y="-11"
                width="16"
                height="22"
                rx="3"
                fill={RESOURCE_META[fc.resource].bg}
                stroke="#0F172A"
                strokeWidth="1.5"
              >
                <animateTransform
                  attributeName="transform"
                  type="translate"
                  from="0 0"
                  to="0 -48"
                  dur="1.4s"
                  fill="freeze"
                />
                <animate
                  attributeName="opacity"
                  from="1"
                  to="0"
                  dur="1.4s"
                  fill="freeze"
                />
              </rect>
            </g>
          ))}

        {/* Two-click confirm bubble over selected spot */}
        {pendingSpot && confirmAnchor && (
          <g
            data-board-interactive="true"
            data-testid="board-confirm-bubble"
            role="button"
            tabIndex={0}
            aria-label={`Confirm ${pendingSpot.kind} placement`}
            transform={`translate(${confirmAnchor.x}, ${confirmAnchor.y - 34})`}
            className="cursor-pointer"
            onClick={() => onConfirmSpot(pendingSpot)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onConfirmSpot(pendingSpot);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onSelectSpot(null);
              }
            }}
          >
            <polygon
              points="-7,16 7,16 0,26"
              fill="#10B981"
              stroke="#0F172A"
              strokeWidth="2"
            />
            <rect
              x="-38"
              y="-18"
              width="76"
              height="36"
              rx="18"
              fill="#10B981"
              stroke="#0F172A"
              strokeWidth="2.2"
              filter="url(#catan-shadow)"
            />
            <g transform="translate(-17, 0) scale(0.75)">
              {pendingSpot.kind === 'settlement' && (
                <PieceSettlement x={0} y={0} color={viewerColor} colorBlind={colorBlind} />
              )}
              {pendingSpot.kind === 'city' && (
                <PieceCity x={0} y={0} color={viewerColor} colorBlind={colorBlind} />
              )}
              {pendingSpot.kind === 'road' && (
                <PieceRoad
                  a={{ x: -12, y: 4 }}
                  b={{ x: 12, y: -4 }}
                  color={viewerColor}
                  colorBlind={colorBlind}
                />
              )}
              {pendingSpot.kind === 'robber' && (
                <circle cx="0" cy="0" r="9" fill="#1E293B" stroke="#FFFFFF" strokeWidth="2" />
              )}
            </g>
            <text
              x="12"
              y="5"
              textAnchor="middle"
              fontSize="12"
              fontWeight="800"
              fill="#FFFFFF"
            >
              Place
            </text>
          </g>
        )}
      </svg>

      {/* Fit / zoom controls bottom-right of board */}
      <div className="pointer-events-auto absolute bottom-3 right-3 z-10 flex items-center gap-1.5">
        {scale > 1.05 && (
          <button
            type="button"
            data-testid="board-fit-btn"
            onClick={resetFit}
            aria-label="Fit board to view"
            className="rounded-xl border-2 border-slate-900/20 bg-white/95 px-3 py-1.5 text-xs font-extrabold text-slate-900 shadow-md hover:bg-white"
          >
            Fit
          </button>
        )}
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(2.8, s * 1.25))}
          aria-label="Zoom in"
          className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-slate-900/20 bg-white/95 text-base font-extrabold text-slate-900 shadow-md hover:bg-white"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => {
            const next = scale / 1.25;
            if (next <= 1.05) resetFit();
            else {
              setScale(next);
              setPan((p) => clampPan(p.x, p.y, next));
            }
          }}
          aria-label="Zoom out"
          className="flex h-8 w-8 items-center justify-center rounded-xl border-2 border-slate-900/20 bg-white/95 text-base font-extrabold text-slate-900 shadow-md hover:bg-white"
        >
          −
        </button>
      </div>
    </div>
  );
}
