import { createApp } from '../server/app.js';
import { Practice } from './_practice/practice.mjs';
// Vercel only runs code during a request, so trading here is practice: the mock market catches up each time an app asks.
// When LIVE_URL points to a server that is always on (server/index.js), that server does the trading instead.
const app = createApp(process.env.LIVE_URL ? {} : { Practice });
export default (q, r) => {
  if (/^\/api(\/|\?|$)/.test(q.url)) return app(q, r);
  const home = q.url.split('?')[0] === '/'; r.statusCode = home ? 200 : 404; r.setHeader('Content-Type', 'application/json; charset=utf-8'); r.setHeader('Cache-Control', 'no-store');
  r.end(JSON.stringify(home ? { ok: true, message: 'The backend is running. Open /api/health to check its settings and database.' } : { error: 'This is the backend. Open one of the web apps instead.' }));
};
