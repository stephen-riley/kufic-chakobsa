import { defineConfig } from 'vitest/config';
import { seedSyncPlugin } from './scripts/seedSyncPlugin.mjs';

export default defineConfig({
  base: './',
  plugins: [seedSyncPlugin()],
  test: {
    environment: 'node',
  },
});
