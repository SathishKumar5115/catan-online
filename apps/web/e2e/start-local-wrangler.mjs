import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverDir = resolve(__dirname, '../../server');
const persistDir = resolve(serverDir, '.wrangler/e2e-state');

// Start from a clean ephemeral local-only state directory
rmSync(persistDir, { recursive: true, force: true });

const env = {
  ...process.env,
  XDG_CONFIG_HOME: '/tmp',
};

function runLocalWrangler(args) {
  const res = spawnSync('npx', ['wrangler', ...args], {
    cwd: serverDir,
    env,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`wrangler ${args.join(' ')} failed with status ${res.status}`);
  }
}

// 1. Apply Catan migrations to LOCAL catan-online-db
runLocalWrangler([
  'd1',
  'migrations',
  'apply',
  'catan-online-db',
  '--local',
  '--persist-to',
  persistDir,
  '-y',
]);

// 2. Load NotN accounts test fixture into LOCAL night-of-the-ninja-db (strictly --local, never remote)
runLocalWrangler([
  'd1',
  'execute',
  'night-of-the-ninja-db',
  '--local',
  '--persist-to',
  persistDir,
  '--file',
  resolve(serverDir, 'test-fixtures/notn-accounts-schema.sql'),
  '-y',
]);

// 3. Start local wrangler dev on 127.0.0.1:8789 with test-only E2E helper flag
const child = spawn(
  'npx',
  [
    'wrangler',
    'dev',
    '--ip',
    '127.0.0.1',
    '--port',
    '8789',
    '--local',
    '--persist-to',
    persistDir,
    '--var',
    'ENABLE_TEST_CONTROLS:1',
  ],
  {
    cwd: serverDir,
    env,
    stdio: 'inherit',
  },
);

const cleanup = () => {
  if (!child.killed) child.kill('SIGTERM');
};
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
child.on('exit', (code) => process.exit(code ?? 0));
