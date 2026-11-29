import { defineConfig } from 'vitest/config';

// npm test: the unit, property and invariant suites (Node, headless, no browser).
// Files that need a DOM opt in with `// @vitest-environment happy-dom`.
export default defineConfig({
  test: { include: ['test/**/*.test.js'], environment: 'node', testTimeout: 60000, pool: 'threads' },
});
