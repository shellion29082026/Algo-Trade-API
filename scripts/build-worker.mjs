// Bundles the trading worker for Node. Packages from node_modules stay outside the bundle.
import { build } from 'vite'; import path from 'node:path';
const root = path.join(import.meta.dirname, '..');
await build({ configFile: false, logLevel: 'warn', root, build: { ssr: path.join(root, 'server/worker.ts'), outDir: path.join(root, 'dist/server'), emptyOutDir: true, target: 'node20', rolldownOptions: { output: { entryFileNames: 'worker.mjs' } } } });
