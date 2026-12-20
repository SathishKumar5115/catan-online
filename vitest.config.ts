import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/server/src/**/*.test.ts',
      'apps/web/src/**/*.test.ts',
      'apps/web/scripts/**/*.test.mjs',
    ],
    environment: 'node',
    testTimeout: 60000,
  },
});
