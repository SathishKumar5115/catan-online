import { describe, expect, it } from 'vitest';
import type { LegalActionsResult } from '@catan/shared';
import {
  extractLegalBoardSpots,
  getActionsOfType,
  hasActionType,
} from './legal-spots.js';

describe('legal board spots mapping', () => {
  it('returns empty arrays when legal is null', () => {
    expect(extractLegalBoardSpots(null)).toEqual({
      settlementCorners: [],
      cityCorners: [],
      roadEdges: [],
      robberHexes: [],
    });
    expect(hasActionType(null, 'ROLL_DICE')).toBe(false);
  });

  it('extracts corners, edges, and robber hexes strictly from legal.actions', () => {
    const legal: LegalActionsResult = {
      actions: [
        { type: 'PLACE_SETTLEMENT', seat: 0, cornerId: '0,-2', stepId: 5 },
        { type: 'PLACE_SETTLEMENT', seat: 0, cornerId: '1,-1', stepId: 5 },
        { type: 'UPGRADE_CITY', seat: 0, cornerId: '-1,1', stepId: 5 },
        { type: 'PLACE_ROAD', seat: 0, edgeId: '0,-2|1,-1', stepId: 5 },
        { type: 'MOVE_ROBBER', seat: 0, hexId: 'h3', stepId: 5 },
        { type: 'MOVE_ROBBER', seat: 0, hexId: 'h7', stepId: 5 },
        { type: 'END_TURN', seat: 0, stepId: 5 },
      ],
    };

    const spots = extractLegalBoardSpots(legal);
    expect(spots.settlementCorners).toEqual(['0,-2', '1,-1']);
    expect(spots.cityCorners).toEqual(['-1,1']);
    expect(spots.roadEdges).toEqual(['0,-2|1,-1']);
    expect(spots.robberHexes).toEqual(['h3', 'h7']);

    expect(hasActionType(legal, 'END_TURN')).toBe(true);
    expect(hasActionType(legal, 'ROLL_DICE')).toBe(false);
    expect(getActionsOfType(legal, 'MOVE_ROBBER')).toHaveLength(2);
  });
});
