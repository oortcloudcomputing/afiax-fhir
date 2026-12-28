// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    react(),
    /*
     * Replace CSS module imports with an identity proxy (see test-mocks/cssModuleProxy.ts).
     * so components render without parsing or applying real CSS in jsdom.
     */
    {
      name: 'css-module-identity-proxy',
      enforce: 'pre',
      resolveId(source) {
        if (source.endsWith('.module.css')) {
          return resolve(import.meta.dirname, '../react/src/test-mocks/cssModuleProxy.ts');
        }
        return undefined;
      },
    },
  ],
  resolve: {
    alias: [
      { find: /^@medplum\/([\w-]+)$/, replacement: resolve(import.meta.dirname, '../$1/src') },
    ],
  },
  test: {
    name: '@medplum/kenya-react',
    maxWorkers: process.env.TEST_MAX_WORKERS ?? '75%',
    globals: true,
    environment: 'jsdom',
    // Node 26 defines a localStorage global that hides jsdom's (vitest#10867); remove with Vitest 5 (#11478)
    execArgv: ['--no-experimental-webstorage'],
    environmentOptions: {
      jsdom: {
        /* Base URL for relative links and window.location in component tests. */
        url: 'http://localhost/',
      },
    },
    setupFiles: ['./src/test.setup.ts'],
    testTimeout: 60_000,
    pool: 'threads',
    fakeTimers: {
      /*
       * Advance mocked timers automatically (e.g. debounced search inputs) instead of
       * requiring manual vi.advanceTimersByTime in every test.
       */
      shouldAdvanceTime: true,
    },
  },
});
