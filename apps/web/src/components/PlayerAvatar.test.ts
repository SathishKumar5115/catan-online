import { describe, expect, it } from 'vitest';
import { computeAvatarRingMetrics } from './PlayerAvatar.js';

describe('PlayerAvatar timer ring geometry', () => {
  it('uses one identical radius for both the circle and strokeDasharray circumference', () => {
    for (const size of [34, 40, 48, 58, 64]) {
      const m = computeAvatarRingMetrics(size);
      // Positioned from the border box at inset: -6px -> svgSize = size + 12
      expect(m.svgSize).toBe(size + 12);
      expect(m.center).toBe(m.svgSize / 2);
      // Exact circumference of circle with radius `m.radius`
      expect(m.circumference).toBeCloseTo(2 * Math.PI * m.radius, 10);
      // Ring stays cleanly inside the inset: -6px SVG with room for its 3px stroke
      expect(m.radius + 1.5).toBeLessThanOrEqual(m.center);
    }
  });
});
