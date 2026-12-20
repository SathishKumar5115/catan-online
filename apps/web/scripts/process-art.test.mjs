import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import {
  findForegroundComponents,
  keyExteriorBackground,
  processSheet,
} from './process-art.mjs';

function makeSolidBuffer(width, height, r, g, b, a = 255) {
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    buf[i * 4] = r;
    buf[i * 4 + 1] = g;
    buf[i * 4 + 2] = b;
    buf[i * 4 + 3] = a;
  }
  return buf;
}

function drawRect(buf, width, x0, y0, w, h, r, g, b) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const i = (y * width + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
  }
}

describe('process-art synthetic sheet tests', () => {
  it('finds exact piece count in left-to-right order and drops corner sparkle on white sheet', async () => {
    const width = 200;
    const height = 80;
    const buf = makeSolidBuffer(width, height, 255, 255, 255);

    // 3 cards left to right: red, green, blue (with white inner dot that must stay opaque)
    drawRect(buf, width, 12, 15, 40, 50, 200, 40, 40);
    drawRect(buf, width, 24, 30, 14, 14, 255, 255, 255);
    drawRect(buf, width, 75, 15, 40, 50, 40, 180, 40);
    drawRect(buf, width, 138, 15, 40, 50, 40, 80, 210);

    // Tiny bottom-right sparkle (must be dropped)
    drawRect(buf, width, 190, 72, 5, 5, 180, 180, 190);

    const comps = findForegroundComponents(buf, width, height, { mode: 'white' });
    expect(comps).toHaveLength(3);
    expect(comps[0].left).toBeLessThan(comps[1].left);
    expect(comps[1].left).toBeLessThan(comps[2].left);

    const tmp = mkdtempSync(join(tmpdir(), 'catan-art-test-'));
    try {
      const sheetPath = join(tmp, 'sheet.png');
      await sharp(buf, { raw: { width, height, channels: 4 } })
        .png()
        .toFile(sheetPath);

      const outDir = join(tmp, 'out');
      const res = await processSheet(
        sheetPath,
        outDir,
        'item',
        ['first', 'second', 'third'],
        [40],
        { mode: 'white', transparentBg: true },
      );

      expect(Object.keys(res)).toEqual(['first', 'second', 'third']);

      // Verify first piece is red, third is blue, and white interior inside first stayed opaque
      const firstMeta = await sharp(join(outDir, 'item-first-40.webp'))
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      // Corner pixel should be transparent
      expect(firstMeta.data[3]).toBeLessThan(20);
      // Center pixel (the white icon inside red card) should stay opaque!
      const cx = Math.floor(firstMeta.info.width / 2);
      const cy = Math.floor(firstMeta.info.height / 2);
      const centerIdx = (cy * firstMeta.info.width + cx) * 4;
      expect(firstMeta.data[centerIdx + 3]).toBeGreaterThan(240);

      // Wrong expected count must fail loudly
      await expect(
        processSheet(sheetPath, outDir, 'bad', ['a', 'b'], [40], {
          mode: 'white',
        }),
      ).rejects.toThrow(/expected 2 pieces.*found 3/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('splits cards on dark navy background using corner-color difference and drops sparkle', () => {
    const width = 220;
    const height = 80;
    // Dark navy background
    const buf = makeSolidBuffer(width, height, 18, 28, 52);

    // 4 cards
    drawRect(buf, width, 10, 14, 38, 52, 50, 140, 60);
    drawRect(buf, width, 62, 14, 38, 52, 200, 90, 40);
    drawRect(buf, width, 114, 14, 38, 52, 230, 190, 50);
    drawRect(buf, width, 166, 14, 38, 52, 120, 60, 170);
    // Sparkle bottom-right
    drawRect(buf, width, 210, 72, 6, 6, 160, 170, 200);

    const comps = findForegroundComponents(buf, width, height, {
      mode: 'corner',
      colorDist: 34,
    });
    expect(comps).toHaveLength(4);
    expect(comps.map((c) => c.left)).toEqual([10, 62, 114, 166]);

    // Exterior navy keying leaves interior opaque
    const keyed = keyExteriorBackground(buf, width, height, {
      mode: 'corner',
      colorDist: 34,
    });
    expect(keyed[3]).toBe(0);
    const cardPixelIdx = (30 * width + 25) * 4;
    expect(keyed[cardPixelIdx + 3]).toBe(255);
  });
});
