// Writes server/start.json from the TypeScript source, so the server does not need a build step to start.
import { build } from 'vite'; import path from 'node:path'; import { writeFileSync, rmSync } from 'node:fs'; import { pathToFileURL } from 'node:url';
const root = path.join(import.meta.dirname, '..'), out = path.join(root, 'node_modules/.start-data');
await build({ configFile: false, logLevel: 'error', root, resolve: { alias: { '@core': path.join(root, 'packages/core/index.ts') } }, build: { ssr: path.join(root, 'packages/admin/clean.ts'), outDir: out, emptyOutDir: true, rolldownOptions: { output: { entryFileNames: 'clean.mjs' } } } });
const { startData } = await import(pathToFileURL(path.join(out, 'clean.mjs')).href); writeFileSync(path.join(root, 'server/start.json'), JSON.stringify(startData(), null, 1) + '\n'); rmSync(out, { recursive: true }); console.log('server/start.json written');
