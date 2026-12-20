export const RESOURCES = ['lumber', 'brick', 'wool', 'grain', 'ore'] as const;
export type Resource = (typeof RESOURCES)[number];

export const TERRAINS = [
  'forest',
  'hills',
  'pasture',
  'fields',
  'mountains',
  'desert',
] as const;
export type Terrain = (typeof TERRAINS)[number];

export const TERRAIN_TO_RESOURCE: Readonly<Record<Exclude<Terrain, 'desert'>, Resource>> = {
  forest: 'lumber',
  hills: 'brick',
  pasture: 'wool',
  fields: 'grain',
  mountains: 'ore',
};

export const DEV_CARD_TYPES = [
  'knight',
  'victoryPoint',
  'roadBuilding',
  'yearOfPlenty',
  'monopoly',
] as const;
export type DevCardType = (typeof DEV_CARD_TYPES)[number];

export type HarborType = 'generic' | Resource;
export type BoardLayout = 'base' | 'ext56';
export type FiveSixRule = 'paired' | 'specialBuild';

export type ResourceMap = Record<Resource, number>;

export const BUILD_COSTS: Readonly<{
  road: Readonly<ResourceMap>;
  settlement: Readonly<ResourceMap>;
  city: Readonly<ResourceMap>;
  devCard: Readonly<ResourceMap>;
}> = {
  road: { lumber: 1, brick: 1, wool: 0, grain: 0, ore: 0 },
  settlement: { lumber: 1, brick: 1, wool: 1, grain: 1, ore: 0 },
  city: { lumber: 0, brick: 0, wool: 0, grain: 2, ore: 3 },
  devCard: { lumber: 0, brick: 0, wool: 1, grain: 1, ore: 1 },
};

export const PLAYER_PIECE_SUPPLY = {
  settlements: 5,
  cities: 4,
  roads: 15,
} as const;

export const WIN_POINTS = 10;
export const LONGEST_ROAD_MIN = 5;
export const LARGEST_ARMY_MIN = 3;
export const DISCARD_THRESHOLD = 8;

export interface LayoutSpec {
  readonly layout: BoardLayout;
  readonly rows: readonly number[];
  readonly terrains: Readonly<Record<Terrain, number>>;
  readonly tokens: readonly number[];
  readonly harbors: readonly HarborType[];
  readonly bankPerResource: number;
  readonly devDeckCounts: Readonly<Record<DevCardType, number>>;
}

export const BOARD_SPECS: Readonly<Record<BoardLayout, LayoutSpec>> = {
  base: {
    layout: 'base',
    rows: [3, 4, 5, 4, 3],
    terrains: {
      forest: 4,
      pasture: 4,
      fields: 4,
      hills: 3,
      mountains: 3,
      desert: 1,
    },
    tokens: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
    harbors: [
      'generic',
      'generic',
      'generic',
      'generic',
      'lumber',
      'wool',
      'grain',
      'brick',
      'ore',
    ],
    bankPerResource: 19,
    devDeckCounts: {
      knight: 14,
      victoryPoint: 5,
      roadBuilding: 2,
      yearOfPlenty: 2,
      monopoly: 2,
    },
  },
  ext56: {
    layout: 'ext56',
    rows: [3, 4, 5, 6, 5, 4, 3],
    terrains: {
      forest: 6,
      pasture: 6,
      fields: 6,
      hills: 5,
      mountains: 5,
      desert: 2,
    },
    tokens: [
      2, 2,
      3, 3, 3,
      4, 4, 4,
      5, 5, 5,
      6, 6, 6,
      8, 8, 8,
      9, 9, 9,
      10, 10, 10,
      11, 11, 11,
      12, 12,
    ],
    harbors: [
      'generic',
      'generic',
      'generic',
      'generic',
      'generic',
      'wool',
      'wool',
      'lumber',
      'grain',
      'brick',
      'ore',
    ],
    bankPerResource: 24,
    devDeckCounts: {
      knight: 20,
      victoryPoint: 5,
      roadBuilding: 3,
      yearOfPlenty: 3,
      monopoly: 3,
    },
  },
};

export function emptyResources(): ResourceMap {
  return { lumber: 0, brick: 0, wool: 0, grain: 0, ore: 0 };
}

export function cloneResources(r: Readonly<ResourceMap>): ResourceMap {
  return {
    lumber: r.lumber,
    brick: r.brick,
    wool: r.wool,
    grain: r.grain,
    ore: r.ore,
  };
}

export function totalResources(r: Readonly<ResourceMap>): number {
  return r.lumber + r.brick + r.wool + r.grain + r.ore;
}

export function hasResources(
  hand: Readonly<ResourceMap>,
  cost: Readonly<ResourceMap>,
): boolean {
  for (const res of RESOURCES) {
    if (hand[res] < cost[res]) return false;
  }
  return true;
}

export function addResources(
  a: Readonly<ResourceMap>,
  b: Readonly<ResourceMap>,
): ResourceMap {
  return {
    lumber: a.lumber + b.lumber,
    brick: a.brick + b.brick,
    wool: a.wool + b.wool,
    grain: a.grain + b.grain,
    ore: a.ore + b.ore,
  };
}

export function subResources(
  a: Readonly<ResourceMap>,
  b: Readonly<ResourceMap>,
): ResourceMap {
  return {
    lumber: a.lumber - b.lumber,
    brick: a.brick - b.brick,
    wool: a.wool - b.wool,
    grain: a.grain - b.grain,
    ore: a.ore - b.ore,
  };
}
