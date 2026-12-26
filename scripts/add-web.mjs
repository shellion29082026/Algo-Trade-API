// Builds the four web apps next to this folder and copies them into public/, so one server and one domain run everything.
import { execFileSync } from 'node:child_process'; import { cpSync, existsSync, rmSync } from 'node:fs'; import path from 'node:path';
const here = path.join(import.meta.dirname, '..'), out = path.join(here, 'public'), npm = process.platform === 'win32' ? 'npm.cmd' : 'npm', apps = [['trader-web', ''], ['client-firm-admin', 'firm'], ['super-admin', 'platform'], ['operations-console', 'ops']];
for (const [f] of apps) if (!existsSync(path.join(here, '..', f, 'package.json'))) { console.error(`The folder ${f} must be next to the backend folder.`); process.exit(1); }
rmSync(out, { recursive: true, force: true });
for (const [f, sub] of apps) { const dir = path.join(here, '..', f), run = (...a) => execFileSync(npm, a, { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, NODE_ENV: '', BASE_PATH: sub ? `/${sub}/` : '/' } }); if (!existsSync(path.join(dir, 'node_modules'))) run('ci'); run('run', 'build'); cpSync(path.join(dir, 'dist'), path.join(out, sub), { recursive: true }); }
console.log('Done. Start with: npm start');
