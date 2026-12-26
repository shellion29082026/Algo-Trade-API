// Bundles the trading worker for Node. Packages from node_modules stay outside the bundle.
import { build } from 'vite'; import path from 'node:path';
const root = path.join(import.meta.dirname, '..');
await build({ configFile: false, logLevel: 'warn', root, build: { ssr: path.join(root, 'server/worker.ts'), outDir: path.join(root, 'dist/server'), emptyOutDir: true, target: 'node20', rolldownOptions: { output: { entryFileNames: 'worker.mjs' } } } });
// Practice trading for Vercel. This one is kept in the repository, because Vercel does not build it. Run this again after changing server/ or packages/core.
await build({ configFile: false, logLevel: 'warn', root, build: { ssr: path.join(root, 'server/practice.ts'), outDir: path.join(root, 'api/_practice'), emptyOutDir: true, target: 'node20', rolldownOptions: { output: { entryFileNames: 'practice.mjs' } } } });
