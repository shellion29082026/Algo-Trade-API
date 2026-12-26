import express from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApp } from './app.js';
// Runs sign-in, the staff API and the trading worker. If the web apps were copied into public/ (npm run add-web), it serves them too.
const app = createApp(), here = path.dirname(fileURLToPath(import.meta.url)), dist = path.join(here, '../public'), port = Number(process.env.PORT || 8787), host = process.env.HOST || '127.0.0.1', proxy = Number(process.env.TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? 1 : 0));
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'" + (process.env.APP_ORIGIN ?? '').split(',').map(o => o.trim()).filter(o => /^https?:\/\/[\w.:-]+$/.test(o)).map(o => ` ${o.replace(/^http/, 'ws')}`).join('') + "; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
const web = express(); web.disable('x-powered-by'); web.set('trust proxy', proxy); web.use((_q, r, next) => { r.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': CSP }); next(); });
web.use((q, r, next) => (q.path.startsWith('/api') ? app(q, r, next) : next())); if (!existsSync(path.join(dist, 'index.html'))) web.use((_q, r) => r.status(404).json({ error: 'This is the backend. Open one of the web apps instead.' }));
web.use(express.static(dist, { index: 'index.html' })); web.get(/.*/, (q, r) => { const a = ['firm', 'platform', 'ops'].find(x => q.path === `/${x}` || q.path.startsWith(`/${x}/`)); r.sendFile(path.join(dist, a ?? '', 'index.html')); });
const server = createServer(web); let worker = null;
server.listen(port, host, () => console.log(`Running on http://${host}:${port}`));
if (process.env.RUN_WORKER !== 'false') {
  const file = path.join(here, '../dist/server/worker.mjs'); if (!existsSync(file)) { console.error('The trading worker is not built. Run: npm run build'); process.exit(1); }
  const { Worker } = await import(pathToFileURL(file).href); worker = new Worker(app.shared);
  try { await worker.start(); worker.attach(server); console.log(`Trading worker running for ${worker.accounts.size} accounts on the ${worker.md.label.toLowerCase()}`); } catch (e) { console.error('The trading worker could not start:', e.message); process.exit(1); }
}
let ending = false; const end = async () => { if (ending) return; ending = true; server.close(); try { await worker?.stop(); } catch (e) { console.error('Last save failed:', e.message); } process.exit(0); };
process.on('SIGTERM', end); process.on('SIGINT', end);
