import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = dirname(fileURLToPath(import.meta.url));
const defaultWebRoot = join(__dirname, '..');

export const TILE_NAMES = [
  'forest',
  'pasture',
  'fields',
  'hills',
  'mountains',
  'desert',
];

export const HARBOR_NAMES = [
  'generic',
  'wool',
  'grain',
  'brick',
  'ore',
  'lumber',
];

export const DEV_CARD_NAMES = [
  'knight',
  'roadBuilding',
  'yearOfPlenty',
  'monopoly',
];

export const VP_CARD_NAMES = ['vp-1', 'vp-2', 'vp-3', 'vp-4', 'vp-5'];

export const RESOURCE_SHEET_NAMES = [
  'lumber',
  'brick',
  'wool',
  'grain',
  'ore',
  'dev-generic',
  'card-back',
];

/**
 * Finds connected components of foreground pixels on a raw RGBA image buffer.
 * - For `mode === 'white'`: foreground pixels have any RGB channel < threshold (default 235) and alpha > 16.
 * - For `mode === 'corner'`: foreground pixels differ from the top-left corner colour by > colorDist (default 34).
 * Uses downsampling when image width > 600 for speed while returning exact pixel bounding boxes.
 */
export function findForegroundComponents(
  rgba,
  width,
  height,
  { mode = 'white', whiteThreshold = 235, colorDist = 34, minAreaFraction = 0.005 } = {},
) {
  const cornerR = rgba[0];
  const cornerG = rgba[1];
  const cornerB = rgba[2];

  const isFgPixel = (x, y) => {
    const idx = (y * width + x) * 4;
    const a = rgba[idx + 3];
    if (a <= 16) return false;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    if (mode === 'white') {
      return r < whiteThreshold || g < whiteThreshold || b < whiteThreshold;
    }
    const dr = Math.abs(r - cornerR);
    const dg = Math.abs(g - cornerG);
    const db = Math.abs(b - cornerB);
    return dr + dg + db > colorDist * 1.6 || Math.max(dr, dg, db) > colorDist;
  };

  const scale = width > 700 || height > 700 ? 2 : 1;
  const gw = Math.ceil(width / scale);
  const gh = Math.ceil(height / scale);
  const fg = new Uint8Array(gw * gh);

  for (let y = 0; y < height; y++) {
    const gy = (y / scale) | 0;
    for (let x = 0; x < width; x++) {
      if (isFgPixel(x, y)) {
        fg[gy * gw + ((x / scale) | 0)] = 1;
      }
    }
  }

  const labels = new Int32Array(gw * gh);
  const components = [];
  let nextLabel = 1;
  const stack = [];

  for (let i = 0; i < fg.length; i++) {
    if (!fg[i] || labels[i]) continue;
    const label = nextLabel++;
    labels[i] = label;
    stack.push(i);
    let count = 0;
    let minGx = gw;
    let maxGx = 0;
    let minGy = gh;
    let maxGy = 0;

    while (stack.length > 0) {
      const cur = stack.pop();
      count++;
      const gx = cur % gw;
      const gy = (cur / gw) | 0;
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
      if (gy < minGy) minGy = gy;
      if (gy > maxGy) maxGy = gy;

      // 8-connectivity so subtle thin shadows/edges on cards stay attached
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= gw) continue;
          const ni = ny * gw + nx;
          if (fg[ni] && !labels[ni]) {
            labels[ni] = label;
            stack.push(ni);
          }
        }
      }
    }

    components.push({
      label,
      area: count * scale * scale,
      left: Math.max(0, minGx * scale),
      top: Math.max(0, minGy * scale),
      right: Math.min(width - 1, (maxGx + 1) * scale - 1),
      bottom: Math.min(height - 1, (maxGy + 1) * scale - 1),
    });
  }

  const totalArea = width * height;
  const maxArea = components.reduce((m, c) => Math.max(m, c.area), 0);
  const minArea = Math.max(totalArea * minAreaFraction, maxArea * 0.12);

  const kept = components
    .filter((c) => c.area >= minArea)
    .map((c) => ({
      ...c,
      width: c.right - c.left + 1,
      height: c.bottom - c.top + 1,
      centerX: (c.left + c.right) / 2,
    }))
    .sort((a, b) => a.centerX - b.centerX);

  return kept;
}

/**
 * Flood-fills exterior background pixels from all 4 borders of an extracted RGBA region
 * so interior white details (sheep, anchor, knight, bricks, wheat) stay 100% opaque,
 * while exterior background becomes transparent with a soft anti-aliased alpha ramp.
 */
export function keyExteriorBackground(
  rgba,
  width,
  height,
  { mode = 'white', whiteStart = 218, whiteFull = 246, colorDist = 34 } = {},
) {
  const buf = Buffer.from(rgba);
  const cornerR = buf[0];
  const cornerG = buf[1];
  const cornerB = buf[2];

  const bgStrength = (idx4) => {
    const r = buf[idx4];
    const g = buf[idx4 + 1];
    const b = buf[idx4 + 2];
    if (mode === 'white') {
      const minC = Math.min(r, g, b);
      if (minC < whiteStart) return 0;
      if (minC >= whiteFull) return 1;
      return (minC - whiteStart) / (whiteFull - whiteStart);
    }
    const maxDiff = Math.max(
      Math.abs(r - cornerR),
      Math.abs(g - cornerG),
      Math.abs(b - cornerB),
    );
    if (maxDiff > colorDist + 14) return 0;
    if (maxDiff <= colorDist * 0.55) return 1;
    return 1 - (maxDiff - colorDist * 0.55) / (colorDist * 0.45 + 14);
  };

  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const trySeed = (pos) => {
    if (visited[pos]) return;
    if (bgStrength(pos * 4) > 0.05) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < width; x++) {
    trySeed(x);
    trySeed((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    trySeed(y * width);
    trySeed(y * width + (width - 1));
  }

  while (head < tail) {
    const pos = queue[head++];
    const idx4 = pos * 4;
    const strength = bgStrength(idx4);
    const keepAlpha = Math.round(buf[idx4 + 3] * (1 - strength));
    buf[idx4 + 3] = keepAlpha;

    // Only continue flood-filling through mostly-background pixels so soft shadows survive
    if (strength < 0.35) continue;

    const x = pos % width;
    const y = (pos / width) | 0;
    if (x > 0) trySeed(pos - 1);
    if (x + 1 < width) trySeed(pos + 1);
    if (y > 0) trySeed(pos - width);
    if (y + 1 < height) trySeed(pos + width);
  }

  return buf;
}

async function extractSingleLargest(
  inputPath,
  outDir,
  baseName,
  widths,
  { transparentBg = true } = {},
) {
  const { data, info } = await sharp(inputPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const comps = findForegroundComponents(data, info.width, info.height, {
    mode: 'white',
    whiteThreshold: 235,
    minAreaFraction: 0.02,
  });

  if (comps.length === 0) {
    throw new Error(`No foreground component found in ${inputPath}`);
  }

  // Keep only the single largest component (drops bottom-right sparkle)
  const main = comps.reduce((best, c) => (c.area > best.area ? c : best), comps[0]);
  const pad = 2;
  const left = Math.max(0, main.left - pad);
  const top = Math.max(0, main.top - pad);
  const right = Math.min(info.width - 1, main.right + pad);
  const bottom = Math.min(info.height - 1, main.bottom + pad);
  const w = right - left + 1;
  const h = bottom - top + 1;

  const cropped = await sharp(data, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .extract({ left, top, width: w, height: h })
    .raw()
    .toBuffer();

  const keyed = transparentBg
    ? keyExteriorBackground(cropped, w, h, {
        mode: 'white',
        whiteStart: 215,
        whiteFull: 245,
      })
    : cropped;

  const baseImg = sharp(keyed, {
    raw: { width: w, height: h, channels: 4 },
  });

  mkdirSync(outDir, { recursive: true });
  const files = {};
  for (const targetW of widths) {
    const filename = `${baseName}-${targetW}.webp`;
    await baseImg
      .clone()
      .resize({ width: targetW, withoutEnlargement: false })
      .webp({ quality: 86, alphaQuality: 92 })
      .toFile(join(outDir, filename));
    files[targetW] = `/art/${filename}`;
  }
  return files;
}

export async function processSheet(
  inputPath,
  outDir,
  prefix,
  expectedNames,
  widths,
  { mode = 'white', whiteThreshold = 235, colorDist = 34, transparentBg = true } = {},
) {
  const { data, info } = await sharp(inputPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const comps = findForegroundComponents(data, info.width, info.height, {
    mode,
    whiteThreshold,
    colorDist,
    minAreaFraction: 0.004,
  });

  if (comps.length !== expectedNames.length) {
    throw new Error(
      `${inputPath}: expected ${expectedNames.length} pieces (${expectedNames.join(', ')}), found ${comps.length}`,
    );
  }

  mkdirSync(outDir, { recursive: true });
  const result = {};
  for (let i = 0; i < expectedNames.length; i++) {
    const name = expectedNames[i];
    const comp = comps[i];
    const pad = 2;
    const left = Math.max(0, comp.left - pad);
    const top = Math.max(0, comp.top - pad);
    const right = Math.min(info.width - 1, comp.right + pad);
    const bottom = Math.min(info.height - 1, comp.bottom + pad);
    const w = right - left + 1;
    const h = bottom - top + 1;

    const cropped = await sharp(data, {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .extract({ left, top, width: w, height: h })
      .raw()
      .toBuffer();

    const keyed = transparentBg
      ? keyExteriorBackground(cropped, w, h, {
          mode,
          whiteStart: 215,
          whiteFull: 245,
          colorDist,
        })
      : cropped;

    const baseImg = sharp(keyed, {
      raw: { width: w, height: h, channels: 4 },
    });

    mkdirSync(outDir, { recursive: true });
  const files = {};
    for (const targetW of widths) {
      const filename = `${prefix}-${name}-${targetW}.webp`;
      await baseImg
        .clone()
        .resize({ width: targetW, withoutEnlargement: false })
        .webp({ quality: 86, alphaQuality: 92 })
        .toFile(join(outDir, filename));
      files[targetW] = `/art/${filename}`;
    }
    result[name] = files;
  }

  return result;
}

export async function processAllArt({
  srcDir = join(defaultWebRoot, 'art-src'),
  outDir = join(defaultWebRoot, 'public', 'art'),
} = {}) {
  if (!existsSync(srcDir)) {
    throw new Error(`Art source directory does not exist: ${srcDir}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const manifest = {
    generatedAt: new Date().toISOString(),
    tiles: {},
    robber: null,
    sea: null,
    harbors: {},
    devCards: {},
    vpCards: {},
    resourceCards: {},
  };

  let fileCount = 0;

  // 1. Hex tiles (256, 512)
  for (const terrain of TILE_NAMES) {
    const p = join(srcDir, `tile-${terrain}.png`);
    if (!existsSync(p)) {
      throw new Error(`Missing tile source: ${p}`);
    }
    manifest.tiles[terrain] = await extractSingleLargest(
      p,
      outDir,
      `tile-${terrain}`,
      [256, 512],
      { transparentBg: true },
    );
    fileCount += 2;
  }

  // 2. Robber (128, 256)
  const robberPath = join(srcDir, 'robber.png');
  if (!existsSync(robberPath)) {
    throw new Error(`Missing robber source: ${robberPath}`);
  }
  manifest.robber = await extractSingleLargest(
    robberPath,
    outDir,
    'robber',
    [128, 256],
    { transparentBg: true },
  );
  fileCount += 2;

  // 3. Sea background: crop top-left 80% x 80% to drop sparkle, export 1920w
  const seaPath = join(srcDir, 'sea.png');
  if (!existsSync(seaPath)) {
    throw new Error(`Missing sea source: ${seaPath}`);
  }
  const seaMeta = await sharp(seaPath).metadata();
  const seaCropW = Math.round(seaMeta.width * 0.8);
  const seaCropH = Math.round(seaMeta.height * 0.8);
  await sharp(seaPath)
    .extract({ left: 0, top: 0, width: seaCropW, height: seaCropH })
    .resize({ width: 1920 })
    .webp({ quality: 82 })
    .toFile(join(outDir, 'sea-1920.webp'));
  manifest.sea = { 1920: '/art/sea-1920.webp' };
  fileCount += 1;

  // 4. Harbors sheet (6 badges: generic, wool, grain, brick, ore, lumber) -> 96, 192
  manifest.harbors = await processSheet(
    join(srcDir, 'harbors-sheet.png'),
    outDir,
    'harbor',
    HARBOR_NAMES,
    [96, 192],
    { mode: 'white', whiteThreshold: 235, transparentBg: true },
  );
  fileCount += HARBOR_NAMES.length * 2;

  // 5. Dev cards sheet (4 cards: knight, roadBuilding, yearOfPlenty, monopoly) -> 160, 320
  manifest.devCards = await processSheet(
    join(srcDir, 'dev-cards-sheet.png'),
    outDir,
    'dev',
    DEV_CARD_NAMES,
    [160, 320],
    { mode: 'white', whiteThreshold: 235, transparentBg: true },
  );
  fileCount += DEV_CARD_NAMES.length * 2;

  // 6. VP cards sheet (5 cards) -> 160, 320
  manifest.vpCards = await processSheet(
    join(srcDir, 'vp-cards-sheet.png'),
    outDir,
    'vp',
    VP_CARD_NAMES,
    [160, 320],
    { mode: 'white', whiteThreshold: 235, transparentBg: true },
  );
  fileCount += VP_CARD_NAMES.length * 2;

  // 7. Resource cards sheet (7 cards on dark navy) -> 160, 320
  manifest.resourceCards = await processSheet(
    join(srcDir, 'resource-cards-sheet.png'),
    outDir,
    'card',
    RESOURCE_SHEET_NAMES,
    [160, 320],
    { mode: 'corner', colorDist: 65, transparentBg: true },
  );
  fileCount += RESOURCE_SHEET_NAMES.length * 2;

  writeFileSync(
    join(outDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );

  return { fileCount, manifest, outDir };
}

// Run when invoked directly via CLI (`node scripts/process-art.mjs`)
if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  const { fileCount, outDir } = await processAllArt();
  console.log(`Processed ${fileCount} WebP art assets + manifest.json into ${outDir}`);
}
