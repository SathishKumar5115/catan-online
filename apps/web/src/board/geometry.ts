import type { BoardState, HarborSlot, HexTile } from '@catan/shared';

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface BoundingBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

const SQRT3_OVER_2 = Math.sqrt(3) / 2;

export const HEX_CORNER_OFFSETS: readonly (readonly [number, number])[] = [
  [0, -2],
  [1, -1],
  [1, 1],
  [0, 2],
  [-1, 1],
  [-1, -1],
];

/**
 * Maps an integer pointy-top grid coordinate `(gx, gy)` to SVG pixels
 * for hex circumradius `hexSize` (centre to corner).
 */
export function gridToPixel(gx: number, gy: number, hexSize: number): Point2D {
  return {
    x: gx * SQRT3_OVER_2 * hexSize,
    y: (gy * hexSize) / 2,
  };
}

export function parseCornerId(cornerId: string): { gx: number; gy: number } {
  const [sx, sy] = cornerId.split(',');
  return { gx: Number(sx), gy: Number(sy) };
}

export function cornerToPixel(cornerId: string, hexSize: number): Point2D {
  const { gx, gy } = parseCornerId(cornerId);
  return gridToPixel(gx, gy, hexSize);
}

export function parseEdgeId(edgeId: string): readonly [string, string] {
  const [a, b] = edgeId.split('|');
  return [a!, b!];
}

export function edgeToPixels(
  edgeId: string,
  hexSize: number,
): { a: Point2D; b: Point2D; mid: Point2D; angleDeg: number } {
  const [cA, cB] = parseEdgeId(edgeId);
  const a = cornerToPixel(cA, hexSize);
  const b = cornerToPixel(cB, hexSize);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const angleDeg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return { a, b, mid, angleDeg };
}

/**
 * Returns the 6 SVG polygon vertices for a hex, optionally inset by `gapPx`
 * so neighbouring tiles keep a clean 1 px gap.
 */
export function hexPolygonPoints(
  hex: Pick<HexTile, 'x' | 'y'>,
  hexSize: number,
  gapPx = 0,
): Point2D[] {
  const center = gridToPixel(hex.x, hex.y, hexSize);
  const effectiveSize = Math.max(1, hexSize - gapPx);
  return HEX_CORNER_OFFSETS.map(([dx, dy]) => {
    const raw = gridToPixel(hex.x + dx, hex.y + dy, hexSize);
    if (gapPx <= 0) return raw;
    const scale = effectiveSize / hexSize;
    return {
      x: center.x + (raw.x - center.x) * scale,
      y: center.y + (raw.y - center.y) * scale,
    };
  });
}

export function pointsToSvgString(points: readonly Point2D[]): string {
  return points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
}

/**
 * Walks the board's ordered `coastalEdges` to produce the closed coastline polygon
 * vertices around the island (used to draw the sand ring and white foam border).
 */
export function buildCoastlinePolygon(
  board: BoardState,
  hexSize: number,
): Point2D[] {
  const coastal = board.topology.coastalEdges;
  if (coastal.length === 0) return [];

  const firstCorners = board.topology.edgeCorners[coastal[0]!]!;
  const secondCorners = board.topology.edgeCorners[coastal[1]!]!;

  // Pick starting orientation so edge 0 flows into edge 1
  const shared =
    firstCorners[1] === secondCorners[0] || firstCorners[1] === secondCorners[1]
      ? firstCorners[1]
      : firstCorners[0];
  let prevCorner =
    shared === firstCorners[1] ? firstCorners[0] : firstCorners[1];
  const orderedCorners: string[] = [prevCorner];
  let current = shared;

  for (let i = 1; i < coastal.length; i++) {
    orderedCorners.push(current);
    const pair = board.topology.edgeCorners[coastal[i]!]!;
    const next = pair[0] === current ? pair[1] : pair[0];
    prevCorner = current;
    current = next;
  }

  return orderedCorners.map((cid) => cornerToPixel(cid, hexSize));
}

export interface HarborGeometry {
  readonly slot: HarborSlot;
  readonly badgeCenter: Point2D;
  readonly cornerA: Point2D;
  readonly cornerB: Point2D;
  readonly outwardUnit: Point2D;
}

/**
 * Computes each harbor badge's sea position just outside its coastal edge midpoint,
 * pushing outward away from the adjacent land hex centre.
 */
export function computeHarborGeometry(
  board: BoardState,
  hexSize: number,
  offsetFactor = 0.68,
): HarborGeometry[] {
  const hexById = new Map(board.hexes.map((h) => [h.id, h]));

  return board.harbors.map((slot) => {
    const cornerA = cornerToPixel(slot.corners[0], hexSize);
    const cornerB = cornerToPixel(slot.corners[1], hexSize);
    const mid = {
      x: (cornerA.x + cornerB.x) / 2,
      y: (cornerA.y + cornerB.y) / 2,
    };

    const adjHexIds = board.topology.edgeHexes[slot.edgeId] ?? [];
    const landHex = adjHexIds[0] ? hexById.get(adjHexIds[0]) : undefined;
    const landCenter = landHex
      ? gridToPixel(landHex.x, landHex.y, hexSize)
      : { x: 0, y: 0 };

    const vx = mid.x - landCenter.x;
    const vy = mid.y - landCenter.y;
    const len = Math.hypot(vx, vy) || 1;
    const outwardUnit = { x: vx / len, y: vy / len };
    const dist = hexSize * offsetFactor;

    return {
      slot,
      badgeCenter: {
        x: mid.x + outwardUnit.x * dist,
        y: mid.y + outwardUnit.y * dist,
      },
      cornerA,
      cornerB,
      outwardUnit,
    };
  });
}

/**
 * Computes the tight SVG viewBox bounding box enclosing all hexes and harbor badges,
 * with generous sea padding.
 */
export function computeBoardBounds(
  board: BoardState,
  hexSize: number,
  paddingFactor = 1.35,
): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const cid of board.topology.cornerIds) {
    const pt = cornerToPixel(cid, hexSize);
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  const harbors = computeHarborGeometry(board, hexSize);
  for (const h of harbors) {
    if (h.badgeCenter.x < minX) minX = h.badgeCenter.x;
    if (h.badgeCenter.y < minY) minY = h.badgeCenter.y;
    if (h.badgeCenter.x > maxX) maxX = h.badgeCenter.x;
    if (h.badgeCenter.y > maxY) maxY = h.badgeCenter.y;
  }

  const pad = hexSize * paddingFactor;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

/**
 * Tight bounds enclosing the island sand ring, foam line, and all outward harbors
 * (badges at `harborOffsetFactor * s` with radius `0.31 * s` plus ratio pill below),
 * padded by `marginFraction` (default 3%) on each side.
 */
export function computeTightBoardBounds(
  board: BoardState,
  hexSize: number,
  harborOffsetFactor = 0.85,
  marginFraction = 0.03,
): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const sandPad = 0.28 * hexSize;
  for (const cid of board.topology.cornerIds) {
    const pt = cornerToPixel(cid, hexSize);
    if (pt.x - sandPad < minX) minX = pt.x - sandPad;
    if (pt.y - sandPad < minY) minY = pt.y - sandPad;
    if (pt.x + sandPad > maxX) maxX = pt.x + sandPad;
    if (pt.y + sandPad > maxY) maxY = pt.y + sandPad;
  }

  const harbors = computeHarborGeometry(board, hexSize, harborOffsetFactor);
  const badgeR = 0.34 * hexSize;
  const pillExtraY = 0.3 * hexSize;
  for (const h of harbors) {
    const cx = h.badgeCenter.x;
    const cy = h.badgeCenter.y;
    if (cx - badgeR < minX) minX = cx - badgeR;
    if (cx + badgeR > maxX) maxX = cx + badgeR;
    if (cy - badgeR < minY) minY = cy - badgeR;
    if (cy + badgeR + pillExtraY > maxY) maxY = cy + badgeR + pillExtraY;
  }

  const rawW = Math.max(1, maxX - minX);
  const rawH = Math.max(1, maxY - minY);
  const mx = rawW * marginFraction;
  const my = rawH * marginFraction;
  minX -= mx;
  maxX += mx;
  minY -= my;
  maxY += my;

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function tokenPips(token: number): number {
  return 6 - Math.abs(7 - token);
}
