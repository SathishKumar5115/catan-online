import { runFullGameThroughRoomHost } from '@catan/server/server-sim';

const GAMES_PER_CONFIG = 20;
const PROGRESS_EVERY = 5;

const CONFIGS = [
  { label: '4p base', seats: 4, fiveSixRule: 'paired' },
  { label: '5p paired', seats: 5, fiveSixRule: 'paired' },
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
  let unexpectedRejections = 0;
  let messagesChecked = 0;

  for (let i = 0; i < GAMES_PER_CONFIG; i++) {
    const seed =
      (i + 1) * 7919 +
      cfg.seats * 131 +
      (cfg.fiveSixRule === 'specialBuild' ? 900 : 0);

    const res = await runFullGameThroughRoomHost({
      seats: cfg.seats,
      fiveSixRule: cfg.fiveSixRule,
      seed,
      sendStaleProbe: i === 0,
    });

    if (i === 0 && !res.staleRejected) {
      throw new Error(`[${cfg.label}] Deliberate stale probe was not rejected`);
    }

    if (res.hitTurnCap) {
      capped++;
      totalFailed++;
    } else {
      wins++;
    }
    unexpectedRejections += res.rejections;
    if (res.rejections > 0) totalFailed++;
    totalTurns += res.turns;
    if (res.turns > maxTurns) maxTurns = res.turns;
    messagesChecked += res.messagesChecked;

    const done = i + 1;
    if (done % PROGRESS_EVERY === 0) {
      const elapsedSec = ((performance.now() - start) / 1000).toFixed(1);
      const avg = (totalTurns / done).toFixed(1);
      console.log(
        `[${cfg.label}] ${done}/${GAMES_PER_CONFIG} | wins=${wins} capped=${capped} | avgTurns=${avg} maxTurns=${maxTurns} | unexpectedRejections=${unexpectedRejections} | msgsChecked=${messagesChecked} | ${elapsedSec}s`,
      );
    }
  }
}

const totalSec = ((performance.now() - overallStart) / 1000).toFixed(1);
console.log(
  `\nServer simulation complete in ${totalSec}s (totalFailures=${totalFailed}).`,
);
if (totalFailed > 0) {
  process.exitCode = 1;
}
