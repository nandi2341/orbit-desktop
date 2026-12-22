import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
    // Keep worker footprint light on 8 GB RAM / 6th-gen i5 hardware.
    maxWorkers: 2,
  },
});
