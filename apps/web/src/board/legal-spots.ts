import type { GameAction, LegalActionsResult } from '@catan/shared';

export type BoardActionMode =
  | 'settlement'
  | 'road'
  | 'city'
  | 'robber'
  | null;

export interface LegalBoardSpots {
  readonly settlementCorners: readonly string[];
  readonly cityCorners: readonly string[];
  readonly roadEdges: readonly string[];
  readonly robberHexes: readonly string[];
}

/**
 * Pure extraction of legal board spots strictly from the server's `legal.actions`.
 */
export function extractLegalBoardSpots(
  legal: LegalActionsResult | null,
): LegalBoardSpots {
  if (!legal) {
    return {
      settlementCorners: [],
      cityCorners: [],
      roadEdges: [],
      robberHexes: [],
    };
  }

  const settlementCorners: string[] = [];
  const cityCorners: string[] = [];
  const roadEdges: string[] = [];
  const robberHexes: string[] = [];

  for (const a of legal.actions) {
    switch (a.type) {
      case 'PLACE_SETTLEMENT':
        settlementCorners.push(a.cornerId);
        break;
      case 'UPGRADE_CITY':
        cityCorners.push(a.cornerId);
        break;
      case 'PLACE_ROAD':
        roadEdges.push(a.edgeId);
        break;
      case 'MOVE_ROBBER':
        robberHexes.push(a.hexId);
        break;
    }
  }

  return { settlementCorners, cityCorners, roadEdges, robberHexes };
}

export function hasActionType<T extends GameAction['type']>(
  legal: LegalActionsResult | null,
  type: T,
): boolean {
  if (!legal) return false;
  return legal.actions.some((a) => a.type === type);
}

export function getActionsOfType<T extends GameAction['type']>(
  legal: LegalActionsResult | null,
  type: T,
): Extract<GameAction, { type: T }>[] {
  if (!legal) return [];
  return legal.actions.filter(
    (a): a is Extract<GameAction, { type: T }> => a.type === type,
  );
}
