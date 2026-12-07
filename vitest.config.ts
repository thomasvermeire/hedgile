import { defineConfig } from 'vitest/config';

// Tests run outside the Worker: server code against PGlite with the real migrations
// (src/test/db.ts), components in jsdom. Vite's Cloudflare plugin is not loaded here.
export default defineConfig({
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
    // PGlite starts a Postgres in WebAssembly and applies every migration.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.*', 'src/test/**'],
    },
  },
  resolve: { tsconfigPaths: true },
});
