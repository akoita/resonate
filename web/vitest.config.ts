import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  root: __dirname,
  test: {
    environment: 'node',
    globals: true,
    // English text for components rendered without the app's i18n provider.
    setupFiles: ['./src/i18n/testSetup.ts'],
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    exclude: [
      'tests/**/*',
      'node_modules/**/*',
      '../backend/dist/**/*',
      '../contracts/lib/**/*',
      '../contracts/out/**/*',
      '../contracts/cache/**/*',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Next compiles this tag away; tests get a plain template instead.
      'styled-jsx/css': path.resolve(__dirname, './src/testing/styledJsxCss.ts'),
    },
  },
});
