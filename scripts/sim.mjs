import {
  assertGameInvariants,
  assertViewZeroLeak,
  simulateGame,
} from '@catan/engine';

const GAMES_PER_CONFIG = 500;
const MAX_TURNS = 2000;
const PROGRESS_EVERY = 50;

const CONFIGS = [
  { label: '3p base', seats: 3, fiveSixRule: 'paired' },
  { label: '4p base', seats: 4, fiveSixRule: 'paired' },
  { label: '5p paired', seats: 5, fiveSixRule: 'paired' },
  { label: '6p paired', seats: 6, fiveSixRule: 'paired' },
  { label: '6p specialBuild', seats: 6, fiveSixRule: 'specialBuild' },
];

const overallStart = performance.now();
let totalFailed = 0;

for (const cfg of CONFIGS) {
  const start = performance.now();
  let wins = 0;
  let capped = 0;
  let totalTurns = 0;
  let maxTurns = 0;

  for (let i = 0; i < GAMES_PER_CONFIG; i++) {
    const seed =
      (i + 1) * 10007 +
      cfg.seats * 97 +
      (cfg.fiveSixRule === 'specialBuild' ? 500 : 0);

    const result = simulateGame({
      seats: cfg.seats,
      fiveSixRule: cfg.fiveSixRule,
      seed,
      maxTurns: MAX_TURNS,
      onStep: (state, _action, stepIndex) => {
        assertGameInvariants(state);
        if (stepIndex % 10 === 0) {
          for (let seat = 0; seat < cfg.seats; seat++) {
            assertViewZeroLeak(state, seat);
          }
          assertViewZeroLeak(state, 'spectator');
        }
      },
    });

    assertGameInvariants(result.state);
    for (let seat = 0; seat < cfg.seats; seat++) {
      assertViewZeroLeak(result.state, seat);
    }
    assertViewZeroLeak(result.state, 'spectator');

    if (result.hitTurnCap) {
      capped++;
      totalFailed++;
    } else {
      wins++;
    }
    totalTurns += result.turns;
    if (result.turns > maxTurns) maxTurns = result.turns;

    const done = i + 1;
    if (done % PROGRESS_EVERY === 0) {
      const elapsedSec = ((performance.now() - start) / 1000).toFixed(1);
      const avg = (totalTurns / done).toFixed(1);
      console.log(
        `[${cfg.label}] ${done}/${GAMES_PER_CONFIG} | wins=${wins} capped=${capped} | avgTurns=${avg} maxTurns=${maxTurns} | ${elapsedSec}s`,
      );
    }
  }
}

const totalSec = ((performance.now() - overallStart) / 1000).toFixed(1);
console.log(
  `\nFull simulation complete in ${totalSec}s (total capped=${totalFailed}).`,
);
if (totalFailed > 0) {
  process.exitCode = 1;
}
