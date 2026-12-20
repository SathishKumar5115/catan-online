import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5179';
const SHOTS_DIR = resolve(process.cwd(), 'e2e/screenshots/round1');
mkdirSync(SHOTS_DIR, { recursive: true });

const ROUND1_VIEWPORTS = [
  [1280, 720],
  [1536, 720],
  [768, 1024],
  [390, 844],
] as const;

test.use({ actionTimeout: 15_000 });

async function snapViewports(
  page: Page,
  name: string,
  viewports: readonly (readonly [number, number])[] = ROUND1_VIEWPORTS,
): Promise<void> {
  const orig = page.viewportSize() ?? { width: 1280, height: 720 };
  for (const [w, h] of viewports) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(220);
    await page.screenshot({
      path: resolve(SHOTS_DIR, `${name}-${w}x${h}.png`),
      fullPage: false,
    });
  }
  await page.setViewportSize(orig);
  await page.waitForTimeout(120);
}

async function snapElementClip(
  page: Page,
  selector: string,
  name: string,
  pad = 72,
): Promise<void> {
  const loc = page.locator(selector).first();
  await expect(loc).toBeVisible({ timeout: 10_000 });
  const box = await loc.boundingBox();
  if (!box) return;
  const vp = page.viewportSize() ?? { width: 1280, height: 720 };
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  const width = Math.min(vp.width - x, Math.ceil(box.width + pad * 2));
  const height = Math.min(vp.height - y, Math.ceil(box.height + pad * 2));
  await page.screenshot({
    path: resolve(SHOTS_DIR, `${name}.png`),
    clip: { x, y, width, height },
  });
}

async function placeFirstLegalSpot(page: Page): Promise<void> {
  const spot = page.locator('[data-testid^="legal-"]').first();
  await expect(spot).toBeVisible({ timeout: 15_000 });
  await spot.click({ force: true });
  const confirm = page.locator('[data-testid="board-confirm-bubble"]');
  await expect(confirm).toBeVisible({ timeout: 5_000 });
  await confirm.click({ force: true });
}

test('Round 1 visual & layout verification across 1280x720, 1536x720, 768x1024, 390x844', async ({
  browser,
}) => {
  // === Part A: 4-player sandbox game capturing setup, piece/port close-ups, robber, discard, and trade offer ===
  const ctx4 = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page = await ctx4.newPage();
  await page.goto(BASE_URL);
  await page.getByTestId('create-sandbox-btn').click();
  await expect(page.getByTestId('sandbox-ribbon')).toBeVisible({
    timeout: 15_000,
  });

  for (let i = 0; i < 3; i++) {
    await page.getByTestId('sandbox-add-dummy-btn').click();
    await page.waitForTimeout(100);
  }
  await page.getByTestId('sandbox-keep-order-toggle').click();
  await expect(page.getByTestId('sandbox-keep-order-toggle')).toBeChecked();
  await page.getByTestId('lobby-start-btn').click();
  await expect(page.getByTestId('sandbox-bar')).toBeVisible({ timeout: 15_000 });

  // 1. Setup with legal corners showing across all 4 viewports
  await expect(
    page.locator('[data-testid^="legal-settlement-"]').first(),
  ).toBeVisible({ timeout: 10_000 });
  await snapViewports(page, 'r1-setup-corners');

  // Verify phone sandbox bar stays strictly 1 line (height <= 42px) and has compact menu
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(180);
  const phoneBarBox = await page.getByTestId('sandbox-bar').boundingBox();
  expect(phoneBarBox).not.toBeNull();
  expect(phoneBarBox!.height).toBeLessThanOrEqual(42);
  await expect(page.getByTestId('sandbox-compact-menu-btn')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(150);

  // Place first settlement + road, then capture settlement+road close-up and port close-up
  await placeFirstLegalSpot(page);
  await page.waitForTimeout(150);
  await placeFirstLegalSpot(page);
  await page.waitForTimeout(200);

  await snapElementClip(
    page,
    '[data-piece="settlement"]',
    'r1-closeup-settlement-road',
    95,
  );
  await snapElementClip(
    page,
    '[data-testid^="harbor-"]',
    'r1-closeup-port',
    70,
  );

  // Jump past setup using Tools (and verify board size doesn't change when opening Tools)
  const boardBoxBefore = await page
    .getByTestId('catan-board-container')
    .boundingBox();
  await page.getByTestId('sandbox-tools-toggle').click();
  await expect(page.getByTestId('sandbox-tools-panel')).toBeVisible();
  const boardBoxWithTools = await page
    .getByTestId('catan-board-container')
    .boundingBox();
  expect(Math.abs(boardBoxBefore!.width - boardBoxWithTools!.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(boardBoxBefore!.height - boardBoxWithTools!.height)).toBeLessThanOrEqual(2);

  await page.getByTestId('sandbox-jump-setupDone').click();
  await expect(page.getByTestId('action-primary-turn-btn')).toBeEnabled({
    timeout: 15_000,
  });

  // Give cards so Seat 0 & Seat 1 have 8+ cards, force a 7, roll, and capture discard prompt + robber targets + robber on numbered hex
  await page.getByTestId('sandbox-target-seat-0').click();
  for (let i = 0; i < 7; i++) {
    await page.getByTestId('sandbox-grant-plus-lumber').click();
    await page.waitForTimeout(45);
  }
  await page.getByTestId('sandbox-target-seat-1').click();
  for (let i = 0; i < 7; i++) {
    await page.getByTestId('sandbox-grant-plus-brick').click();
    await page.waitForTimeout(45);
  }
  await page.getByTestId('sandbox-roll-total-7').click();
  await page.getByTestId('sandbox-tools-toggle').click();

  await page.getByTestId('action-primary-turn-btn').click();
  await expect(page.getByTestId('discard-sheet')).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByTestId('status-pill')).toContainText(/Discard \d+ cards/);
  await snapViewports(page, 'r1-discard-prompt');

  // Complete both discards
  for (let d = 0; d < 2; d++) {
    await expect(page.getByTestId('discard-sheet')).toBeVisible({
      timeout: 10_000,
    });
    const confirmDiscard = page.getByTestId('discard-confirm-btn');
    for (let clicks = 0; clicks < 20; clicks++) {
      if (await confirmDiscard.isEnabled()) break;
      for (const res of ['lumber', 'brick', 'wool', 'grain', 'ore']) {
        const plus = page.getByTestId(`discard-plus-${res}`);
        if ((await plus.count()) > 0 && (await plus.isEnabled())) {
          await plus.click();
          if (await confirmDiscard.isEnabled()) break;
        }
      }
    }
    await confirmDiscard.click();
    await page.waitForTimeout(200);
  }

  // Whole-hex robber targets highlighted
  await expect(
    page.locator('[data-testid^="legal-robber-"]').first(),
  ).toBeVisible({ timeout: 10_000 });
  await snapViewports(page, 'r1-robber-targets');

  // Click a numbered hex (not desert) to place robber beside number token
  const numberedRobberHex = await page.evaluate(() => {
    const h = (window as unknown as Record<string, unknown>)[
      '__catanSandbox'
    ] as {
      view?: {
        robberHexId?: string;
        board?: { hexes: Array<{ id: string; token: number | null }> };
      };
    };
    const hex = h?.view?.board?.hexes.find(
      (x) => x.token !== null && x.id !== h.view?.robberHexId,
    );
    return hex?.id ?? null;
  });
  expect(numberedRobberHex).not.toBeNull();
  await page.getByTestId(`legal-robber-${numberedRobberHex}`).click({ force: true });
  await page.getByTestId('board-confirm-bubble').click({ force: true });
  await page.waitForTimeout(250);
  const stealPicker = page.getByTestId('steal-picker');
  if (await stealPicker.isVisible()) {
    await stealPicker.locator('button').first().click();
    await page.waitForTimeout(200);
  }

  // Robber sitting beside the numbered hex token (close-up + full viewports)
  await snapElementClip(
    page,
    `[data-testid="hex-${numberedRobberHex}"]`,
    'r1-closeup-robber-numbered',
    75,
  );
  await snapViewports(page, 'r1-robber-on-numbered', [[1280, 720], [1536, 720]]);

  // Grant wool to Seat 0 and ore to Seat 1, propose trade, screenshot from offerer ("You give" / "You get") & receiver sides
  await page.getByTestId('sandbox-tools-toggle').click();
  await page.getByTestId('sandbox-target-seat-0').click();
  await page.getByTestId('sandbox-grant-plus-wool').click();
  await page.getByTestId('sandbox-target-seat-1').click();
  await page.getByTestId('sandbox-grant-plus-ore').click();
  await page.getByTestId('sandbox-tools-toggle').click();
  await page.getByTestId('sandbox-seat-btn-0').click();
  await page.waitForTimeout(150);

  await page.getByTestId('action-trade-btn').click();
  await expect(page.getByTestId('trade-composer')).toBeVisible();
  await page.locator('[aria-label^="Give 1 wool"]').click();
  await page.locator('[aria-label="Ask for 1 ore"]').click();
  await page.getByTestId('trade-players-send-btn').click();
  await expect(page.getByTestId('active-offer-card')).toBeVisible({
    timeout: 10_000,
  });

  // Offerer side ("You give" / "You get")
  await page.getByTestId('sandbox-seat-btn-0').click();
  await expect(page.getByTestId('active-offer-card')).toContainText('You give');
  await expect(page.getByTestId('active-offer-card')).toContainText('You get');
  await snapViewports(page, 'r1-trade-offer-sender');

  // Receiver side (offerer avatar + "Anyone")
  await page.getByTestId('sandbox-seat-btn-1').click();
  await expect(page.getByTestId('offer-target-anyone')).toBeVisible();
  await snapViewports(page, 'r1-trade-offer-receiver');

  // Verify scaled Device Preview shows scale badge (e.g. "78%") and fits inside 1280x720
  await page.getByTestId('sandbox-tools-toggle').click();
  await page.getByTestId('sandbox-preview-390x844').click();
  await expect(page.getByTestId('sandbox-preview-scale')).toContainText('%');
  await page.waitForTimeout(300);
  await page.screenshot({
    path: resolve(SHOTS_DIR, 'r1-preview-scaled-390x844-in-1280x720.png'),
  });
  await page.getByTestId('sandbox-preview-close').click();

  await ctx4.close();

  // === Part B: 6-player Paired Players sandbox with 15s timer: 6p table + full & half timer ring ===
  const ctx6 = await browser.newContext({
    viewport: { width: 1280, height: 720 },
  });
  const page6 = await ctx6.newPage();
  await page6.goto(BASE_URL);
  await page6.getByTestId('create-sandbox-btn').click();
  await expect(page6.getByTestId('sandbox-ribbon')).toBeVisible({
    timeout: 15_000,
  });

  for (let i = 0; i < 5; i++) {
    await page6.getByTestId('sandbox-add-dummy-btn').click();
    await page6.waitForTimeout(90);
  }
  await page6.getByTestId('sandbox-keep-order-toggle').click();
  await expect(page6.getByTestId('sandbox-keep-order-toggle')).toBeChecked();
  // Step turn timer from Off -> 15s (setupRoad = 7.5s, setupSettlement = 30s; easy to capture full & ~half!)
  await page6.getByTestId('turn-timer-next').click();
  await expect(page6.getByTestId('turn-timer-value')).toHaveText('15s');
  await page6.getByTestId('lobby-start-btn').click();
  await expect(page6.getByTestId('sandbox-bar')).toBeVisible({ timeout: 15_000 });

  // Timer ring starts near full (~95-100%) on owner's Seat 0
  const ring = page6.getByTestId('avatar-timer-ring').first();
  await expect(ring).toBeVisible({ timeout: 10_000 });
  const fullRatio = Number(await ring.getAttribute('data-timer-ratio'));
  expect(fullRatio).toBeGreaterThan(0.85);

  // Verify all 6 player rows fit in 1280x720 without scrolling the page/column
  for (let s = 0; s < 6; s++) {
    const rowBox = await page6.getByTestId(`player-row-${s}`).boundingBox();
    expect(rowBox).not.toBeNull();
    expect(rowBox!.y + rowBox!.height).toBeLessThanOrEqual(722);
  }

  await snapElementClip(
    page6,
    '[data-testid="player-row-0"]',
    'r1-timer-ring-full',
    24,
  );
  await snapViewports(page6, 'r1-6p-table');

  // Place Seat 0's first settlement so Seat 0 enters setupRoad (totalMs = 7.5s + 1s = 8.5s)
  await placeFirstLegalSpot(page6);
  // Wait ~4.2s so the 8.5s ring reaches ~half (~0.40 - 0.60)
  await page6.waitForTimeout(4_200);
  const halfRatio = Number(
    await page6.getByTestId('avatar-timer-ring').first().getAttribute('data-timer-ratio'),
  );
  expect(halfRatio).toBeGreaterThan(0.2);
  expect(halfRatio).toBeLessThan(0.7);
  await snapElementClip(
    page6,
    '[data-testid="player-row-0"]',
    'r1-timer-ring-half',
    24,
  );

  await ctx6.close();
});
