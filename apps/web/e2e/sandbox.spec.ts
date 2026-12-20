import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5179';
const SHOTS_DIR = resolve(process.cwd(), 'e2e/screenshots/sandbox');
mkdirSync(SHOTS_DIR, { recursive: true });

async function snapSandbox(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(180);
  await page.screenshot({
    path: resolve(SHOTS_DIR, `${name}.png`),
    fullPage: false,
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

test.use({ actionTimeout: 15_000 });

test('Sandbox mode: full 4p playthrough, tools, see-all-hands, device previews, and normal-room isolation', async ({
  browser,
}) => {
  // 1. Verify window.__catanSandbox is undefined in a normal room
  const normalCtx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const normalPage = await normalCtx.newPage();
  await normalPage.goto(BASE_URL);
  await normalPage.getByTestId('create-room-btn').click();
  await expect(normalPage).toHaveURL(/\/r\/[A-Z0-9]{6}$/);
  await expect(normalPage.getByTestId('lobby-join-submit')).toBeVisible({
    timeout: 15_000,
  });
  const hookInNormal = await normalPage.evaluate(
    () => (window as unknown as Record<string, unknown>)['__catanSandbox'],
  );
  expect(hookInNormal).toBeUndefined();
  await normalCtx.close();

  // 2. Open admin sandbox from Home screen
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await ctx.newPage();
  await page.goto(BASE_URL);

  const sandboxBtn = page.getByTestId('create-sandbox-btn');
  await expect(sandboxBtn).toBeVisible({ timeout: 15_000 });
  await sandboxBtn.click();

  await expect(page).toHaveURL(/\/r\/[A-Z0-9]{6}$/);
  await expect(page.getByTestId('sandbox-ribbon')).toBeVisible({
    timeout: 15_000,
  });
  // Turn timer defaults to Off in sandbox rooms
  await expect(page.getByTestId('turn-timer-value')).toHaveText('Off');

  // Add 3 test players (Test 2, Test 3, Test 4), keep lobby order, and start
  for (let i = 0; i < 3; i++) {
    await page.getByTestId('sandbox-add-dummy-btn').click();
    await page.waitForTimeout(120);
  }
  await expect(page.getByTestId('lobby-member-Test 2')).toBeVisible();
  await expect(page.getByTestId('lobby-member-Test 3')).toBeVisible();
  await expect(page.getByTestId('lobby-member-Test 4')).toBeVisible();

  await page.getByTestId('sandbox-keep-order-toggle').click();
  await expect(page.getByTestId('sandbox-keep-order-toggle')).toBeChecked({
    timeout: 5_000,
  });
  await page.getByTestId('lobby-start-btn').click();

  await expect(page.getByTestId('sandbox-bar')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('sandbox-follow-toggle')).toHaveText(
    /Follow ON/i,
  );

  // 3. Play full setup for all 4 seats (8 settlements + 8 roads) with Follow ON
  for (let i = 0; i < 16; i++) {
    await placeFirstLegalSpot(page);
    await page.waitForTimeout(120);
  }

  // After setup, we are in beforeRoll for Seat 0
  await expect(page.getByTestId('board-dice-btn')).toBeVisible();
  await expect(page.getByTestId('action-primary-turn-btn')).toBeEnabled({
    timeout: 10_000,
  });

  // Verify window.__catanSandbox exists and is populated
  const hookInfo = await page.evaluate(() => {
    const h = (window as unknown as Record<string, unknown>)[
      '__catanSandbox'
    ] as Record<string, unknown> | undefined;
    if (!h) return null;
    return {
      hasView: Boolean(h['view']),
      hasLegal: Boolean(h['legal']),
      hasRoom: Boolean(h['room']),
      hasYou: Boolean(h['you']),
      msgCount: Array.isArray(h['messages']) ? h['messages'].length : 0,
    };
  });
  expect(hookInfo).not.toBeNull();
  expect(hookInfo!.hasView).toBe(true);
  expect(hookInfo!.hasLegal).toBe(true);
  expect(hookInfo!.msgCount).toBeGreaterThan(0);

  // 4. Turn See all ON & screenshot seat bar + see-all-hands; then open Tools panel and screenshot it
  await page.getByTestId('sandbox-see-all-toggle').click();
  await expect(page.getByTestId('sandbox-hand-0')).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByTestId('sandbox-hand-1')).toBeVisible();
  await snapSandbox(page, 'sandbox-see-all-hands-1280x800');
  await page.getByTestId('sandbox-tools-toggle').click();
  await expect(page.getByTestId('sandbox-tools-panel')).toBeVisible();
  await snapSandbox(page, 'sandbox-bar-tools-1280x800');

  // 5. Give resources to Seat 0 and Seat 1 so both have >= 8 cards, then force a 7 and roll
  await page.getByTestId('sandbox-target-seat-0').click();
  for (let i = 0; i < 6; i++) {
    await page.getByTestId('sandbox-grant-plus-lumber').click();
    await page.waitForTimeout(60);
  }
  await page.getByTestId('sandbox-target-seat-1').click();
  for (let i = 0; i < 6; i++) {
    await page.getByTestId('sandbox-grant-plus-brick').click();
    await page.waitForTimeout(60);
  }
  // Force roll to 7
  await page.getByTestId('sandbox-roll-total-7').click();
  await expect(page.getByTestId('sandbox-forced-roll-badge')).toContainText(
    '= 7',
  );
  // Close Tools so we can interact cleanly with the board and discard sheet
  await page.getByTestId('sandbox-tools-toggle').click();
  await expect(page.getByTestId('sandbox-tools-panel')).toBeHidden();

  // Roll the forced 7
  await page.getByTestId('action-primary-turn-btn').click();
  await expect(page.getByTestId('discard-sheet')).toBeVisible({
    timeout: 10_000,
  });

  // Discard for both seats with Follow the action switching automatically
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
    await expect(confirmDiscard).toBeEnabled();
    await confirmDiscard.click();
    await page.waitForTimeout(200);
  }

  // Move robber (Follow switches back to active roller)
  await expect(page.getByTestId('discard-sheet')).toBeHidden({
    timeout: 10_000,
  });
  await placeFirstLegalSpot(page);
  await page.waitForTimeout(200);

  // If multiple steal candidates exist, pick the first victim
  const stealPicker = page.getByTestId('steal-picker');
  if (await stealPicker.isVisible()) {
    await stealPicker.locator('button').first().click();
    await page.waitForTimeout(200);
  }

  // 6. Give cards to Seat 0 & Seat 1, then trade between two seats
  await page.getByTestId('sandbox-tools-toggle').click();
  await page.getByTestId('sandbox-target-seat-0').click();
  await page.getByTestId('sandbox-grant-plus-wool').click();
  await page.getByTestId('sandbox-target-seat-1').click();
  await page.getByTestId('sandbox-grant-plus-ore').click();
  // Also give Seat 0 a playable Year of Plenty dev card
  await page.getByTestId('sandbox-target-seat-0').click();
  await page.getByTestId('sandbox-dev-select').selectOption('yearOfPlenty');
  await page.getByTestId('sandbox-give-dev-btn').click();
  await page.waitForTimeout(150);
  await page.getByTestId('sandbox-tools-toggle').click();

  // Ensure we're on Seat 0 (the active seat)
  await page.getByTestId('sandbox-seat-btn-0').click();
  await page.waitForTimeout(150);

  // Open trade composer, give 1 wool, ask 1 ore, send to players
  await page.getByTestId('action-trade-btn').click();
  await expect(page.getByTestId('trade-composer')).toBeVisible();
  await page.locator('[aria-label^="Give 1 wool"]').click();
  await page.locator('[aria-label="Ask for 1 ore"]').click();
  await page.getByTestId('trade-players-send-btn').click();

  // Switch to Seat 1 (who holds ore) and Accept
  await page.getByTestId('sandbox-seat-btn-1').click();
  await expect(page.getByTestId('offer-accept-btn')).toBeVisible({
    timeout: 10_000,
  });
  await page.getByTestId('offer-accept-btn').click();

  // Switch back to Seat 0 and Confirm trade with Seat 1
  await page.getByTestId('sandbox-seat-btn-0').click();
  await expect(page.getByTestId('offer-confirm-1')).toBeVisible({
    timeout: 10_000,
  });
  await page.getByTestId('offer-confirm-1').click();
  await expect(page.getByTestId('active-offer-card')).toBeHidden({
    timeout: 10_000,
  });

  // 7. Play the Year of Plenty dev card from Seat 0
  await page.locator('[aria-label^="Open your development cards"]').click();
  await expect(page.getByTestId('dev-cards-sheet')).toBeVisible();
  await page.getByTestId('play-dev-yearOfPlenty').click();
  await page.getByTestId('yop-pick-lumber').click();
  await page.getByTestId('yop-pick-lumber').click();
  await page.getByTestId('yop-confirm-btn').click();
  await expect(page.getByTestId('dev-cards-sheet')).toBeHidden({
    timeout: 10_000,
  });

  // 8. Test Device Previews (390x844, 768x1024, 1280x800) and screenshot each
  await page.getByTestId('sandbox-tools-toggle').click();
  await expect(page.getByTestId('sandbox-tools-panel')).toBeVisible();

  await page.getByTestId('sandbox-preview-390x844').click();
  await expect(page.getByTestId('sandbox-device-preview-modal')).toBeVisible();
  const iframe390 = page.frameLocator('[data-testid="sandbox-preview-iframe"]');
  await expect(iframe390.getByTestId('sandbox-bar')).toBeVisible({
    timeout: 15_000,
  });
  // Switch preview iframe to its own seat (Seat 2) independently
  await iframe390.getByTestId('sandbox-seat-btn-2').click();
  await page.waitForTimeout(250);
  await snapSandbox(page, 'sandbox-preview-390x844');

  await page.getByTestId('sandbox-preview-switch-768x1024').click();
  await page.waitForTimeout(350);
  await snapSandbox(page, 'sandbox-preview-768x1024');

  await page.getByTestId('sandbox-preview-switch-1280x800').click();
  await page.waitForTimeout(350);
  await snapSandbox(page, 'sandbox-preview-1280x800');

  await page.getByTestId('sandbox-preview-close').click();
  await expect(page.getByTestId('sandbox-device-preview-modal')).toBeHidden();

  // 9. Jump to Near win, then finish the game cleanly to End screen
  await page.getByTestId('sandbox-jump-nearWin').click();
  await page.waitForTimeout(400);
  // Give the active seat 2 Victory Point cards and buy/trigger win via Jump to Game over or next turn
  await page.getByTestId('sandbox-jump-gameOver').click();
  await expect(page.getByTestId('end-screen')).toBeVisible({ timeout: 20_000 });
  await snapSandbox(page, 'sandbox-end-screen-1280x800');

  await ctx.close();
});
