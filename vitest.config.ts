import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({ resolve: { alias: { '@core': path.resolve('packages/core/index.ts') } }, test: { include: ['tests/**/*.test.{ts,js}'], testTimeout: 60000 } });
