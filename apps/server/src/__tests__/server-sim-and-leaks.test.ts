import { describe, expect, it } from 'vitest';
import type { FiveSixRule } from '@catan/shared';
import { runFullGameThroughRoomHost } from '../server-sim.js';

interface ServerSimConfig {
  readonly label: string;
  readonly seats: number;
  readonly fiveSixRule: FiveSixRule;
}

const SERVER_SIM_CONFIGS: readonly ServerSimConfig[] = [
  { label: '4p base', seats: 4, fiveSixRule: 'paired' },
  { label: '5p paired', seats: 5, fiveSixRule: 'paired' },
  { label: '6p specialBuild', seats: 6, fiveSixRule: 'specialBuild' },
];

describe('quick full games through RoomHost and protocol-level zero-leak tests (5 games per config)', () => {
  it.each(SERVER_SIM_CONFIGS)(
    'plays 5 full games to gameOver checking every message for leaks with zero unexpected rejections ($label)',
    async ({ seats, fiveSixRule }) => {
      let totalTurns = 0;
      let maxTurns = 0;
      let totalUnexpectedRejections = 0;
      let totalMessages = 0;

      for (let i = 0; i < 5; i++) {
        const seed =
          (i + 1) * 7919 +
          seats * 131 +
          (fiveSixRule === 'specialBuild' ? 900 : 0);
        const res = await runFullGameThroughRoomHost({
          seats,
          fiveSixRule,
          seed,
          sendStaleProbe: i === 0,
        });

        if (i === 0) {
          expect(res.staleRejected).toBe(true);
        }
        expect(res.hitTurnCap).toBe(false);
        expect(res.rejections).toBe(0);
        totalTurns += res.turns;
        if (res.turns > maxTurns) maxTurns = res.turns;
        totalUnexpectedRejections += res.rejections;
        totalMessages += res.messagesChecked;

        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      expect(totalUnexpectedRejections).toBe(0);
      expect(totalTurns / 5).toBeGreaterThan(0);
      expect(maxTurns).toBeLessThanOrEqual(2000);
      expect(totalMessages).toBeGreaterThan(0);
    },
    120_000,
  );
});
