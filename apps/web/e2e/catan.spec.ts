import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from '@playwright/test';

const BASE_URL = 'http://127.0.0.1:5179';
const API_URL = 'http://127.0.0.1:8789';
const TAG =
  process.env.SCREENSHOT_TAG ||
  (existsSync(resolve(process.cwd(), 'public/art/manifest.json'))
    ? '3b'
    : 'placeholder');
const SHOTS_DIR = resolve(process.cwd(), 'e2e/screenshots', TAG);
mkdirSync(SHOTS_DIR, { recursive: true });

async function snap(
  page: Page,
  name: string,
  viewports: readonly (readonly [number, number])[],
): Promise<void> {
  const orig = page.viewportSize() ?? { width: 1280, height: 800 };
  for (const [w, h] of viewports) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(180);
    await page.screenshot({
      path: resolve(SHOTS_DIR, `${name}-${w}x${h}.png`),
      fullPage: false,
    });
  }
  await page.setViewportSize(orig);
  await page.waitForTimeout(100);
}

const DESKTOP_SIZES = [
  [1280, 800],
  [1920, 1080],
] as const;

const ALL_FIVE_SIZES = [
  [1280, 800],
  [1920, 1080],
  [390, 844],
  [768, 1024],
  [1024, 768],
] as const;

async function setRoomSeed(roomCode: string, seed: number): Promise<void> {
  const res = await fetch(`${API_URL}/api/__test/rooms/${roomCode}/seed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ seed }),
  });
  expect(res.ok).toBe(true);
}

async function fastForward(
  roomCode: string,
  target:
    | 'setupDone'
    | 'discard'
    | 'canTradeAndBuild'
    | 'canBankTrade'
    | 'hasPlayableDev'
    | 'mainWithResources'
    | 'nearWin'
    | 'gameOver',
  maxSteps = 2000,
): Promise<{
  reached: boolean;
  steps: number;
  phase: string;
  activeSeat: number;
}> {
  const res = await fetch(
    `${API_URL}/api/__test/rooms/${roomCode}/fast-forward`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target, maxSteps }),
    },
  );
  expect(res.ok).toBe(true);
  return (await res.json()) as {
    reached: boolean;
    steps: number;
    phase: string;
    activeSeat: number;
  };
}

async function createLobbyPlayers(
  browser: Browser,
  players: readonly {
    name: string;
    color: string;
    viewport?: { width: number; height: number };
    hasTouch?: boolean;
  }[],
  seed: number,
  options?: {
    fiveSixRule?: 'paired' | 'specialBuild';
    captureHomeLobby?: boolean;
    turnTimerOff?: boolean;
  },
): Promise<{
  roomCode: string;
  contexts: BrowserContext[];
  pages: Page[];
}> {
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];

  for (const p of players) {
    const ctx = await browser.newContext({
      viewport: p.viewport ?? { width: 1280, height: 800 },
      hasTouch: p.hasTouch ?? false,
    });
    const page = await ctx.newPage();
    contexts.push(ctx);
    pages.push(page);
  }

  const host = pages[0]!;
  await host.goto(BASE_URL);
  await host.getByTestId('guest-name-input').fill(players[0]!.name);

  if (options?.captureHomeLobby) {
    await snap(host, 'home', DESKTOP_SIZES);
  }

  await host.getByTestId('create-room-btn').click();
  await host.waitForURL(/\/r\/[A-Z0-9]{6}$/);
  const roomCode = host.url().split('/r/')[1]!;
  await setRoomSeed(roomCode, seed);

  // Host joins table
  await host.getByTestId('lobby-name-input').fill(players[0]!.name);
  await host.getByTestId(`pick-color-${players[0]!.color}`).click();
  await host.getByTestId('lobby-join-submit').click();
  await host.getByTestId('lobby-ready-btn').waitFor();

  // Verify Colonist 60s default turn timer in lobby
  await expect(host.getByTestId('turn-timer-value')).toHaveText('60s');

  // Other players join
  for (let i = 1; i < players.length; i++) {
    const p = pages[i]!;
    await p.goto(`${BASE_URL}/r/${roomCode}`);
    await p.getByTestId('lobby-name-input').fill(players[i]!.name);
    await p.getByTestId(`pick-color-${players[i]!.color}`).click();
    await p.getByTestId('lobby-join-submit').click();
    await p.getByTestId('lobby-ready-btn').waitFor();
  }

  if (options?.fiveSixRule && players.length >= 5) {
    await host.getByTestId(`setting-56-${options.fiveSixRule}`).click();
  }

  // Everyone clicks Ready
  for (const p of pages) {
    await p.getByTestId('lobby-ready-btn').click();
  }

  if (options?.captureHomeLobby) {
    await expect(host.getByTestId('lobby-start-btn')).toBeEnabled();
    await snap(host, 'lobby', DESKTOP_SIZES);
  }

  // Optionally switch timer to Off so multi-viewport screenshot capture never races a 5s auto-roll
  if (options?.turnTimerOff) {
    for (let k = 0; k < 5; k++) {
      const val = (await host.getByTestId('turn-timer-value').textContent())?.trim() ?? '';
      if (val === 'Off') break;
      await host.getByTestId('turn-timer-prev').click();
      await expect(host.getByTestId('turn-timer-value')).not.toHaveText(val);
    }
    await expect(host.getByTestId('turn-timer-value')).toHaveText('Off');
  }

  await expect(host.getByTestId('lobby-start-btn')).toBeEnabled();
  await host.getByTestId('lobby-start-btn').click();

  for (const p of pages) {
    await p.getByTestId('game-table').waitFor();
  }

  return { roomCode, contexts, pages };
}

async function findPageWithSelector(
  pages: readonly Page[],
  selector: string,
  timeoutMs = 5000,
): Promise<Page | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const p of pages) {
      if ((await p.locator(selector).count()) > 0) {
        return p;
      }
    }
    await pages[0]!.waitForTimeout(80);
  }
  return null;
}

async function findPageWithEnabledButton(
  pages: readonly Page[],
  testId: string,
  timeoutMs = 5000,
): Promise<Page | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const p of pages) {
      const btn = p.getByTestId(testId);
      if ((await btn.count()) > 0 && (await btn.isEnabled())) {
        return p;
      }
    }
    await pages[0]!.waitForTimeout(80);
  }
  return null;
}

async function completeDiscardIfNeeded(
  pages: readonly Page[],
  captureOnce?: { done: boolean },
): Promise<boolean> {
  let happened = false;
  for (let round = 0; round < pages.length; round++) {
    const discardPage = await findPageWithSelector(
      pages,
      '[data-testid="discard-sheet"]',
      600,
    );
    if (!discardPage) break;
    happened = true;

    if (captureOnce && !captureOnce.done) {
      await snap(discardPage, 'discard-sheet', ALL_FIVE_SIZES);
      captureOnce.done = true;
    }

    const confirmBtn = discardPage.getByTestId('discard-confirm-btn');
    for (const res of ['lumber', 'brick', 'wool', 'grain', 'ore']) {
      const plus = discardPage.getByTestId(`discard-plus-${res}`);
      while (!(await confirmBtn.isEnabled()) && (await plus.isEnabled())) {
        await plus.click();
      }
      if (await confirmBtn.isEnabled()) break;
    }
    await expect(confirmBtn).toBeEnabled();
    await confirmBtn.click();
    await discardPage.waitForTimeout(150);
  }
  return happened;
}

test.describe('Catan Online Milestone 3b E2E', () => {
  test('dev-only piece and icon gallery renders cleanly with flat-ended roads', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await ctx.newPage();
    try {
      await page.goto(`${BASE_URL}/dev/gallery`);
      await page.getByTestId('dev-gallery').waitFor();

      // Verify ZERO round line caps on any road piece
      const roundRoadLines = await page.evaluate(() => {
        const roads = document.querySelectorAll('[data-piece="road"]');
        let bad = 0;
        for (const r of roads) {
          for (const el of r.querySelectorAll('*')) {
            if (el.getAttribute('stroke-linecap') === 'round') bad++;
          }
        }
        return { roadCount: roads.length, bad };
      });
      expect(roundRoadLines.roadCount).toBeGreaterThanOrEqual(12);
      expect(roundRoadLines.bad).toBe(0);

      await page.screenshot({
        path: resolve(SHOTS_DIR, 'gallery-1280x800.png'),
        fullPage: true,
      });
    } finally {
      await ctx.close();
    }
  });

  test('3-player seeded game: setup, flat roads, roll, chat+reload, side trade non-overlap, counter+confirm, dev card, discard+robber+steal, colorblind, end screen + all screenshots', async ({
    browser,
  }) => {
    const { roomCode, contexts, pages } = await createLobbyPlayers(
      browser,
      [
        { name: 'Ravi', color: 'red' },
        { name: 'Meena', color: 'blue' },
        { name: 'Kiran', color: 'orange' },
      ],
      4242,
      { captureHomeLobby: true, turnTimerOff: true },
    );

    try {
      // 1. Setup: 6 settlements + 6 roads across 3 players via two-click placement
      let capturedSetup = false;
      for (let step = 0; step < 6; step++) {
        const settlePage = await findPageWithSelector(
          pages,
          '[data-testid^="legal-settlement-"]',
        );
        expect(settlePage).not.toBeNull();
        const firstCorner = settlePage!
          .locator('[data-testid^="legal-settlement-"]')
          .first();
        await firstCorner.click();
        await settlePage!.getByTestId('board-confirm-bubble').waitFor();
        if (!capturedSetup) {
          await snap(settlePage!, 'setup-confirm', ALL_FIVE_SIZES);
          capturedSetup = true;
        }
        await settlePage!.getByTestId('board-confirm-bubble').click();

        const roadPage = await findPageWithSelector(
          pages,
          '[data-testid^="legal-road-"]',
        );
        expect(roadPage).not.toBeNull();
        await roadPage!.locator('[data-testid^="legal-road-"]').first().click();
        await roadPage!.getByTestId('board-confirm-bubble').waitFor();
        await roadPage!.getByTestId('board-confirm-bubble').click();
      }

      // Section 12 check: NO road element uses round line caps on the live board!
      await expect(
        pages[0]!.locator('[data-testid="catan-board-svg"] [data-piece="road"]'),
      ).toHaveCount(6);
      const boardRoadsCheck = await pages[0]!.evaluate(() => {
        const roads = document.querySelectorAll(
          '[data-testid="catan-board-svg"] [data-piece="road"]',
        );
        let roundCaps = 0;
        for (const r of roads) {
          for (const el of r.querySelectorAll('*')) {
            if (el.getAttribute('stroke-linecap') === 'round') roundCaps++;
          }
        }
        return { count: roads.length, roundCaps };
      });
      expect(boardRoadsCheck.count).toBe(6);
      expect(boardRoadsCheck.roundCaps).toBe(0);

      // 2. Roll dice with production
      const rollerPage = await findPageWithEnabledButton(
        pages,
        'board-dice-btn',
      );
      expect(rollerPage).not.toBeNull();
      await rollerPage!.getByTestId('board-dice-btn').click();
      await rollerPage!.waitForTimeout(350);
      await snap(rollerPage!, 'roll-production', ALL_FIVE_SIZES);

      // 3. Chat + Reload mid-game (verify hand, log, and chat come back)
      const p0 = pages[0]!;
      const p1 = pages[1]!;
      await p0.getByTestId('tab-chat').click();
      await p0.getByTestId('chat-input').fill('Good luck everyone!');
      await p0.getByTestId('chat-send-btn').click();
      await expect(p0.getByTestId('chat-messages-list')).toContainText(
        'Good luck everyone!',
      );
      await expect(p1.getByTestId('chat-unread-dot')).toBeVisible();

      const handBeforeReload = await p0
        .getByTestId('hand-total-badge')
        .textContent();
      await p0.reload();
      await p0.getByTestId('game-table').waitFor();
      await expect(p0.getByTestId('hand-total-badge')).toHaveText(
        handBeforeReload!,
      );
      await expect(p0.getByTestId('game-log-list')).toContainText('rolled');
      await p0.getByTestId('tab-chat').click();
      await expect(p0.getByTestId('chat-messages-list')).toContainText(
        'Good luck everyone!',
      );
      // Collapse chat back so right column stays clean
      await p0.getByTestId('tab-chat').click();

      // 4. Bank trade via bottom-left Trade composer
      const ffBank = await fastForward(roomCode, 'canBankTrade', 1500);
      expect(ffBank.reached).toBe(true);
      const bankPage = await findPageWithEnabledButton(
        pages,
        'action-trade-btn',
      );
      expect(bankPage).not.toBeNull();
      await bankPage!.getByTestId('action-trade-btn').click();
      await bankPage!.getByTestId('trade-composer').waitFor();
      await snap(bankPage!, 'trade-composer', ALL_FIVE_SIZES);

      const fillBtn = bankPage!
        .locator('[data-testid^="bank-fill-"]')
        .first();
      const fillTestId = (await fillBtn.getAttribute('data-testid'))!;
      const giveRes = fillTestId.replace('bank-fill-', '');
      await fillBtn.click();
      const receiveRes = giveRes === 'lumber' ? 'ore' : 'lumber';
      await bankPage!
        .getByTestId('trade-composer')
        .getByRole('button', { name: `Ask for 1 ${receiveRes}` })
        .click();
      await expect(bankPage!.getByTestId('trade-bank-send-btn')).toBeEnabled();
      await bankPage!.getByTestId('trade-bank-send-btn').click();
      await expect(bankPage!.getByTestId('game-log-list')).toContainText(
        'to bank for',
      );

      // 5. Player trade with Counter + Confirm + Section 12 centre-third non-overlap check!
      const ffTrade = await fastForward(roomCode, 'canTradeAndBuild', 1500);
      expect(ffTrade.reached).toBe(true);
      const activeTradePage = await findPageWithEnabledButton(
        pages,
        'action-trade-btn',
      );
      expect(activeTradePage).not.toBeNull();

      await activeTradePage!.getByTestId('action-trade-btn').click();
      await activeTradePage!.getByTestId('trade-composer').waitFor();
      const giveButtons = activeTradePage!
        .getByTestId('trade-composer')
        .locator('button[aria-label^="Give 1 "]');
      const gCount = await giveButtons.count();
      let offeredRes = 'lumber';
      for (let i = 0; i < gCount; i++) {
        const b = giveButtons.nth(i);
        if (await b.isEnabled()) {
          const aria = (await b.getAttribute('aria-label')) ?? '';
          const m = /Give 1 (\w+)/.exec(aria);
          if (m) offeredRes = m[1]!;
          await b.click();
          break;
        }
      }
      await activeTradePage!
        .getByTestId('trade-composer')
        .getByRole('button', { name: 'Ask for any 1 card' })
        .click();
      await expect(
        activeTradePage!.getByTestId('trade-players-send-btn'),
      ).toBeEnabled();
      await activeTradePage!.getByTestId('trade-players-send-btn').click();

      // Responder sees incoming offer card docked top-right (NOT overlapping board centre third!)
      const responderPage = await findPageWithEnabledButton(
        pages,
        'offer-counter-btn',
      );
      expect(responderPage).not.toBeNull();

      const boardBox = await responderPage!
        .getByTestId('catan-board-container')
        .boundingBox();
      const offerBox = await responderPage!
        .getByTestId('active-offer-card')
        .boundingBox();
      expect(boardBox).not.toBeNull();
      expect(offerBox).not.toBeNull();
      const centerX1 = boardBox!.x + boardBox!.width / 3;
      const centerX2 = boardBox!.x + (boardBox!.width * 2) / 3;
      const centerY1 = boardBox!.y + boardBox!.height / 3;
      const centerY2 = boardBox!.y + (boardBox!.height * 2) / 3;
      const overlapsCenterThird =
        offerBox!.x < centerX2 &&
        offerBox!.x + offerBox!.width > centerX1 &&
        offerBox!.y < centerY2 &&
        offerBox!.y + offerBox!.height > centerY1;
      expect(overlapsCenterThird).toBe(false);

      await snap(responderPage!, 'incoming-offer', ALL_FIVE_SIZES);

      await responderPage!.getByTestId('offer-counter-btn').click();
      await responderPage!.getByTestId('trade-composer').waitFor();
      const rGiveBtns = responderPage!
        .getByTestId('trade-composer')
        .locator('button[aria-label^="Give 1 "]');
      const rCount = await rGiveBtns.count();
      for (let i = 0; i < rCount; i++) {
        const b = rGiveBtns.nth(i);
        const aria = (await b.getAttribute('aria-label')) ?? '';
        if ((await b.isEnabled()) && !aria.includes(offeredRes)) {
          await b.click();
          break;
        }
      }
      await expect(
        responderPage!.getByTestId('trade-counter-send-btn'),
      ).toBeEnabled();
      await responderPage!.getByTestId('trade-counter-send-btn').click();

      const confirmCounterBtn = activeTradePage!
        .locator('[data-testid^="offer-confirm-"]')
        .first();
      await confirmCounterBtn.waitFor();
      await snap(activeTradePage!, 'counter-offer', DESKTOP_SIZES);
      await confirmCounterBtn.click();
      await expect(activeTradePage!.getByTestId('game-log-list')).toContainText(
        'traded',
      );

      // Perform a build or buy dev card
      if (await activeTradePage!.getByTestId('action-road-btn').isEnabled()) {
        await activeTradePage!.getByTestId('action-road-btn').click();
        await activeTradePage!
          .locator('[data-testid^="legal-road-"]')
          .first()
          .click();
        await activeTradePage!.getByTestId('board-confirm-bubble').click();
      } else if (
        await activeTradePage!.getByTestId('action-settlement-btn').isEnabled()
      ) {
        await activeTradePage!.getByTestId('action-settlement-btn').click();
        await activeTradePage!
          .locator('[data-testid^="legal-settlement-"]')
          .first()
          .click();
        await activeTradePage!.getByTestId('board-confirm-bubble').click();
      } else if (
        await activeTradePage!.getByTestId('action-city-btn').isEnabled()
      ) {
        await activeTradePage!.getByTestId('action-city-btn').click();
        await activeTradePage!
          .locator('[data-testid^="legal-city-"]')
          .first()
          .click();
        await activeTradePage!.getByTestId('board-confirm-bubble').click();
      } else if (
        await activeTradePage!.getByTestId('action-buy-dev-btn').isEnabled()
      ) {
        await activeTradePage!.getByTestId('action-buy-dev-btn').click();
        await activeTradePage!.getByTestId('buy-dev-confirm-yes').click();
      }

      // 6. Development card played via DevCardsSheet
      const ffDev = await fastForward(roomCode, 'hasPlayableDev', 2000);
      if (ffDev.reached) {
        let devPlayerPage: Page | null = null;
        for (const p of pages) {
          await p.keyboard.press('d');
          await p.waitForTimeout(150);
          const playBtn = p.locator(
            '[data-testid^="play-dev-"]:not([disabled])',
          );
          if ((await playBtn.count()) > 0) {
            devPlayerPage = p;
            break;
          }
          await p.keyboard.press('Escape');
        }
        if (devPlayerPage) {
          await snap(devPlayerPage, 'dev-cards-sheet', ALL_FIVE_SIZES);
          const playBtn = devPlayerPage
            .locator('[data-testid^="play-dev-"]:not([disabled])')
            .first();
          const tid = (await playBtn.getAttribute('data-testid'))!;
          await playBtn.click();
          if (tid === 'play-dev-yearOfPlenty') {
            for (let k = 0; k < 2; k++) {
              const pick = devPlayerPage
                .locator('[data-testid^="yop-pick-"]:not([disabled])')
                .first();
              if ((await pick.count()) > 0) await pick.click();
            }
            await devPlayerPage.getByTestId('yop-confirm-btn').click();
          } else if (tid === 'play-dev-monopoly') {
            await devPlayerPage.getByTestId('monopoly-pick-ore').click();
          }
        }
      }

      // 7. Seven with Discard, Robber Hexes, and Steal Picker
      const ffDiscard = await fastForward(roomCode, 'discard', 2500);
      expect(ffDiscard.reached).toBe(true);
      const discardCap = { done: false };
      await completeDiscardIfNeeded(pages, discardCap);

      const robberPage = await findPageWithSelector(
        pages,
        '[data-testid^="legal-robber-"]',
        5000,
      );
      expect(robberPage).not.toBeNull();
      await snap(robberPage!, 'robber-hexes', DESKTOP_SIZES);
      const multiVictimHex = robberPage!.locator(
        '[data-testid^="legal-robber-"][data-victim-count="2"], [data-testid^="legal-robber-"][data-victim-count="3"]',
      );
      const oneVictimHex = robberPage!.locator(
        '[data-testid^="legal-robber-"][data-victim-count="1"]',
      );
      if ((await multiVictimHex.count()) > 0) {
        await multiVictimHex.first().click();
      } else if ((await oneVictimHex.count()) > 0) {
        await oneVictimHex.first().click();
      } else {
        await robberPage!
          .locator('[data-testid^="legal-robber-"]')
          .first()
          .click();
      }
      await robberPage!.getByTestId('board-confirm-bubble').waitFor();
      await robberPage!.getByTestId('board-confirm-bubble').click();

      const stealPage = await findPageWithSelector(
        pages,
        '[data-testid="steal-picker"]',
        1500,
      );
      if (stealPage) {
        await snap(stealPage, 'steal-picker', DESKTOP_SIZES);
        await stealPage
          .locator('[data-testid^="steal-victim-"]')
          .first()
          .click();
      }

      // 8. Colour-blind palette screenshot (Settings round gear button top-left)
      await p0.getByTestId('board-settings-btn').click();
      await p0.getByTestId('colorblind-toggle').check();
      await p0.getByRole('button', { name: 'Close settings' }).click();
      await snap(p0, 'colorblind-palette', DESKTOP_SIZES);

      // 9. End screen
      const ffEnd = await fastForward(roomCode, 'gameOver', 3500);
      expect(ffEnd.reached).toBe(true);
      await p0.getByTestId('end-screen').waitFor({ timeout: 10_000 });
      await expect(p0.getByTestId('dice-chart')).toBeVisible();
      await expect(p0.getByTestId('end-rematch-btn')).toBeVisible();
      await snap(p0, 'end-screen', ALL_FIVE_SIZES);
    } finally {
      for (const ctx of contexts) await ctx.close();
    }
  });

  test('5-player Paired Players reaches Player 2 build turn with banner', async ({
    browser,
  }) => {
    const { roomCode, contexts, pages } = await createLobbyPlayers(
      browser,
      [
        { name: 'P1', color: 'red' },
        { name: 'P2', color: 'blue' },
        { name: 'P3', color: 'orange' },
        { name: 'P4', color: 'white' },
        { name: 'P5', color: 'green' },
      ],
      7001,
      { fiveSixRule: 'paired', turnTimerOff: true },
    );

    try {
      const ff = await fastForward(roomCode, 'setupDone', 300);
      expect(ff.reached).toBe(true);

      const roller = await findPageWithEnabledButton(pages, 'board-dice-btn');
      expect(roller).not.toBeNull();
      await roller!.getByTestId('board-dice-btn').click();

      const robberP = await findPageWithSelector(
        pages,
        '[data-testid^="legal-robber-"]',
        800,
      );
      if (robberP) {
        await robberP.locator('[data-testid^="legal-robber-"]').first().click();
        await robberP.getByTestId('board-confirm-bubble').click();
        const stealP = await findPageWithSelector(
          pages,
          '[data-testid="steal-picker"]',
          800,
        );
        if (stealP) {
          await stealP.locator('[data-testid^="steal-victim-"]').first().click();
        }
      }

      const endTurnP = await findPageWithEnabledButton(
        pages,
        'action-primary-turn-btn',
      );
      expect(endTurnP).not.toBeNull();
      await endTurnP!.getByTestId('action-primary-turn-btn').click();

      const p2BannerPage = await findPageWithSelector(
        pages,
        '[data-testid="turn-banner"]',
        4000,
      );
      expect(p2BannerPage).not.toBeNull();
      await expect(p2BannerPage!.getByTestId('turn-banner')).toContainText(
        'Your build turn',
      );
      await snap(p2BannerPage!, 'paired-banner', DESKTOP_SIZES);

      await expect(
        p2BannerPage!.getByTestId('action-primary-turn-btn'),
      ).toHaveAttribute('aria-label', 'End build turn');
      await p2BannerPage!.getByTestId('action-primary-turn-btn').click();
    } finally {
      for (const ctx of contexts) await ctx.close();
    }
  });

  test('5-player Special Build Phase flags and enters specialBuild phase', async ({
    browser,
  }) => {
    const { roomCode, contexts, pages } = await createLobbyPlayers(
      browser,
      [
        { name: 'S1', color: 'red' },
        { name: 'S2', color: 'blue' },
        { name: 'S3', color: 'orange' },
        { name: 'S4', color: 'white' },
        { name: 'S5', color: 'green' },
      ],
      7002,
      { fiveSixRule: 'specialBuild', turnTimerOff: true },
    );

    try {
      const ff = await fastForward(roomCode, 'setupDone', 300);
      expect(ff.reached).toBe(true);

      const roller = await findPageWithEnabledButton(pages, 'board-dice-btn');
      expect(roller).not.toBeNull();
      await roller!.getByTestId('board-dice-btn').click();

      const robberP = await findPageWithSelector(
        pages,
        '[data-testid^="legal-robber-"]',
        800,
      );
      if (robberP) {
        await robberP.locator('[data-testid^="legal-robber-"]').first().click();
        await robberP.getByTestId('board-confirm-bubble').click();
        const stealP = await findPageWithSelector(
          pages,
          '[data-testid="steal-picker"]',
          800,
        );
        if (stealP) {
          await stealP.locator('[data-testid^="steal-victim-"]').first().click();
        }
      }

      const flagger = await findPageWithEnabledButton(
        pages,
        'action-special-build-flag-btn',
      );
      expect(flagger).not.toBeNull();
      await flagger!.getByTestId('action-special-build-flag-btn').click();
      await expect(
        flagger!.getByTestId('action-special-build-flag-btn'),
      ).toHaveAttribute('aria-pressed', 'true');
      await snap(flagger!, 'special-build-flag', DESKTOP_SIZES);

      const ender = await findPageWithEnabledButton(
        pages,
        'action-primary-turn-btn',
      );
      await ender!.getByTestId('action-primary-turn-btn').click();

      await expect(
        flagger!.getByTestId('action-primary-turn-btn'),
      ).toHaveAttribute('aria-label', 'End special build');
      await flagger!.getByTestId('action-primary-turn-btn').click();
    } finally {
      for (const ctx of contexts) await ctx.close();
    }
  });

  test('3-player game to end screen with phone touch context (390x844)', async ({
    browser,
  }) => {
    const { roomCode, contexts, pages } = await createLobbyPlayers(
      browser,
      [
        {
          name: 'PhoneHost',
          color: 'red',
          viewport: { width: 390, height: 844 },
          hasTouch: true,
        },
        { name: 'Desk2', color: 'blue' },
        { name: 'Desk3', color: 'green' },
      ],
      9101,
      { turnTimerOff: true },
    );

    try {
      const phonePage = pages[0]!;

      for (let step = 0; step < 6; step++) {
        const settlePage = await findPageWithSelector(
          pages,
          '[data-testid^="legal-settlement-"]',
        );
        expect(settlePage).not.toBeNull();
        const corner = settlePage!
          .locator('[data-testid^="legal-settlement-"]')
          .first();
        if (settlePage === phonePage) {
          await corner.tap();
          await settlePage.getByTestId('board-confirm-bubble').tap();
        } else {
          await corner.click();
          await settlePage!.getByTestId('board-confirm-bubble').click();
        }

        const roadPage = await findPageWithSelector(
          pages,
          '[data-testid^="legal-road-"]',
        );
        expect(roadPage).not.toBeNull();
        const edge = roadPage!.locator('[data-testid^="legal-road-"]').first();
        if (roadPage === phonePage) {
          await edge.tap();
          await roadPage.getByTestId('board-confirm-bubble').tap();
        } else {
          await edge.click();
          await roadPage!.getByTestId('board-confirm-bubble').click();
        }
      }

      // Open Log sheet on phone via tap
      await phonePage.getByTestId('drawer-toggle-btn').tap();
      await expect(phonePage.getByTestId('side-drawer')).toBeVisible();
      await phonePage.getByRole('button', { name: 'Close drawer' }).tap();

      const ffEnd = await fastForward(roomCode, 'gameOver', 3500);
      expect(ffEnd.reached).toBe(true);
      await phonePage.getByTestId('end-screen').waitFor({ timeout: 10_000 });
      await expect(phonePage.getByTestId('end-rematch-btn')).toBeVisible();
    } finally {
      for (const ctx of contexts) await ctx.close();
    }
  });
});
