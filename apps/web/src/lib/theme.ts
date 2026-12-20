import type {
  DevCardType,
  HarborType,
  Resource,
  SeatColor,
  Terrain,
} from '@catan/shared';

export type ShapeMark =
  | 'circle'
  | 'square'
  | 'triangle'
  | 'diamond'
  | 'star'
  | 'hexagon';

export interface SeatToneSet {
  readonly base: string;
  readonly dark: string;
  readonly light: string;
}

export interface SeatStyle {
  readonly color: SeatColor;
  readonly label: string;
  readonly fill: string;
  readonly dark: string;
  readonly light: string;
  readonly colorBlindFill: string;
  readonly colorBlindDark: string;
  readonly colorBlindLight: string;
  readonly textOnFill: string;
  readonly mark: ShapeMark;
}

export const SEAT_STYLES: Readonly<Record<SeatColor, SeatStyle>> = {
  red: {
    color: 'red',
    label: 'Red',
    fill: '#D92B2B',
    dark: '#9C1F1F',
    light: '#F05B5B',
    colorBlindFill: '#D55E00',
    colorBlindDark: '#994300',
    colorBlindLight: '#EE822B',
    textOnFill: '#FFFFFF',
    mark: 'circle',
  },
  blue: {
    color: 'blue',
    label: 'Blue',
    fill: '#2B6FE0',
    dark: '#1E4FA1',
    light: '#5B93EE',
    colorBlindFill: '#0072B2',
    colorBlindDark: '#005180',
    colorBlindLight: '#2A95D1',
    textOnFill: '#FFFFFF',
    mark: 'square',
  },
  orange: {
    color: 'orange',
    label: 'Orange',
    fill: '#F28A1E',
    dark: '#AE6315',
    light: '#FFA94D',
    colorBlindFill: '#E69F00',
    colorBlindDark: '#A67200',
    colorBlindLight: '#FFBA26',
    textOnFill: '#1E293B',
    mark: 'triangle',
  },
  white: {
    color: 'white',
    label: 'White',
    fill: '#F2F2F2',
    dark: '#B8B8B8',
    light: '#FFFFFF',
    colorBlindFill: '#F2F2F2',
    colorBlindDark: '#B8B8B8',
    colorBlindLight: '#FFFFFF',
    textOnFill: '#1E293B',
    mark: 'diamond',
  },
  green: {
    color: 'green',
    label: 'Green',
    fill: '#2DAA4A',
    dark: '#207A35',
    light: '#56CC72',
    colorBlindFill: '#009E73',
    colorBlindDark: '#007152',
    colorBlindLight: '#2AC298',
    textOnFill: '#FFFFFF',
    mark: 'star',
  },
  brown: {
    color: 'brown',
    label: 'Brown',
    fill: '#8B5A2B',
    dark: '#64401E',
    light: '#B37D49',
    colorBlindFill: '#CC79A7',
    colorBlindDark: '#935678',
    colorBlindLight: '#E09AC0',
    textOnFill: '#FFFFFF',
    mark: 'hexagon',
  },
};

export function getSeatHex(color: SeatColor, colorBlind: boolean): string {
  const s = SEAT_STYLES[color];
  return colorBlind ? s.colorBlindFill : s.fill;
}

export function getSeatTones(
  color: SeatColor,
  colorBlind: boolean,
): SeatToneSet {
  const s = SEAT_STYLES[color];
  return colorBlind
    ? { base: s.colorBlindFill, dark: s.colorBlindDark, light: s.colorBlindLight }
    : { base: s.fill, dark: s.dark, light: s.light };
}

export const TERRAIN_COLORS: Readonly<Record<Terrain, string>> = {
  forest: '#2F7D32',
  pasture: '#8BC34A',
  fields: '#F2C12E',
  hills: '#D9622B',
  mountains: '#7E8C9A',
  desert: '#E8D3A2',
};

export const RESOURCE_META: Readonly<
  Record<
    Resource,
    { label: string; short: string; bg: string; border: string; text: string }
  >
> = {
  lumber: {
    label: 'Lumber',
    short: 'Wood',
    bg: '#2F7D32',
    border: '#1B5E20',
    text: '#FFFFFF',
  },
  brick: {
    label: 'Brick',
    short: 'Brick',
    bg: '#D9622B',
    border: '#9A3412',
    text: '#FFFFFF',
  },
  wool: {
    label: 'Wool',
    short: 'Wool',
    bg: '#7CB342',
    border: '#558B2F',
    text: '#FFFFFF',
  },
  grain: {
    label: 'Grain',
    short: 'Grain',
    bg: '#EAB308',
    border: '#A16207',
    text: '#1E293B',
  },
  ore: {
    label: 'Ore',
    short: 'Ore',
    bg: '#64748B',
    border: '#334155',
    text: '#FFFFFF',
  },
};

export const HARBOR_LABELS: Readonly<Record<HarborType, string>> = {
  generic: '3:1',
  lumber: '2:1',
  brick: '2:1',
  wool: '2:1',
  grain: '2:1',
  ore: '2:1',
};

export const DEV_CARD_META: Readonly<
  Record<DevCardType, { title: string; summary: string }>
> = {
  knight: {
    title: 'Knight',
    summary: 'Move the robber and steal 1 random card from an adjacent player.',
  },
  roadBuilding: {
    title: 'Road Building',
    summary: 'Place up to 2 free roads immediately.',
  },
  yearOfPlenty: {
    title: 'Year of Plenty',
    summary: 'Take any 2 resource cards from the bank.',
  },
  monopoly: {
    title: 'Monopoly',
    summary: 'Name 1 resource; every opponent gives you all they hold.',
  },
  victoryPoint: {
    title: 'Victory Point',
    summary: '+1 Victory Point (stays hidden until you win).',
  },
};
