import { afterAll, describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
// @ts-expect-error plain JavaScript
import { createApp } from '../server/app.js';
// @ts-expect-error plain JavaScript
import { memoryStore, pgStore } from '../server/store.js';
import { Practice } from '../server/practice';
import { newConfig } from '../packages/core/index';
let clock = Date.UTC(2026, 11, 26, 5, 0); const DB = process.env.TEST_DATABASE_URL, O = 'https://ok.example', EMAIL = `p${Math.random().toString(36).slice(2)}@example.com`, stores: any[] = [], servers: any[] = [];
const memory = memoryStore(), copy = async () => { const store = DB ? pgStore(DB) : memory; if (DB) stores.push(store); const app = createApp({ env: { NODE_ENV: 'production', APP_SECRET: 'x'.repeat(32), APP_ORIGIN: O, TEST_OTP: '123456' }, store, Practice, now: () => clock }), s = createServer(app); await new Promise<void>(r => s.listen(0, '127.0.0.1', () => r())); servers.push(s); return `http://127.0.0.1:${(s.address() as any).port}/api`; };
afterAll(async () => { for (const s of servers) s.close(); for (const s of stores) await s.end(); });
let cookie = ''; const call = async (b: string, p: string, d: any = {}) => { const r = await fetch(b + p, { method: 'POST', headers: { 'Content-Type': 'application/json', origin: O, cookie }, body: JSON.stringify(d) }); const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0]; return { status: r.status, ...(await r.json()) as any }; };
describe('practice trading without a clock', () => {
  it('trades for a person, and a second copy of the server continues at the same prices', async () => {
    const A = await copy(), B = await copy(); expect((await call(A, '/live/poll')).status).toBe(401);
    const c = await call(A, '/auth/register', { email: EMAIL, name: 'Test User', country: 'India', password: 'a-long-password-1', accepted: true }); await call(A, '/auth/verify', { challenge: c.challenge, code: '123456' }); expect((await call(A, '/live')).poll).toBe(true);
    const first = await call(A, '/live/poll'); expect(first.msgs[0].type).toBe('snap'); expect(first.msgs[0].parts.meta.setup).toBe(false);
    const cfg = { ...newConfig(clock), markets: ['Equities', 'Forex', 'Crypto'] }, done = await call(A, '/live/ask', { cmd: 'saveConfig', args: [cfg] }); if (done.error) throw new Error(done.error); expect(done.msgs[0].parts.meta.setup).toBe(true); const on = await call(A, '/live/ask', { cmd: 'setMode', args: ['trend-breakout', 'paper'] }); expect(on.error).toBeUndefined();
    clock += 25000; const a = await call(A, '/live/poll'), b = await call(B, '/live/poll'); expect(a.msgs[0].md.t).toBe(first.msgs[0].md.t + 25 * 60000); expect(b.msgs[0].md.sims).toEqual(a.msgs[0].md.sims); expect(b.msgs[0].parts.books).toEqual(a.msgs[0].parts.books);
    const x = { t: a.msgs[0].md.t, bar: a.msgs[0].md.sims.NIFTYF.candles.at(-1)[0], have: a.have, curve: {} }; clock += 6000; const n = await call(B, '/live/poll', x); expect(n.msgs.map((m: any) => m.type)).toEqual(['tick', 'acc']); expect(n.msgs[0].t).toBe(x.t + 6 * 60000); expect(n.msgs[0].closed.NIFTYF.length).toBeGreaterThan(0); expect(n.msgs[1].parts.config).toBeUndefined(); expect(JSON.stringify(n).length).toBeLessThan(60000);
    const no = await call(B, '/live/ask', { ...x, cmd: 'nonsense', args: [] }); expect(no.error).toMatch(/Unknown/);
    const stop = await call(B, '/live/ask', { cmd: 'stop', args: [1, 'Test', false] }); expect(stop.error).toBeUndefined(); expect((await call(A, '/live/poll')).msgs[0].parts.control.level).toBe(1);
    clock += 3 * 36e5; const t0 = performance.now(), late = await call(A, '/live/poll'); expect(late.msgs[0].md.t).toBeGreaterThan(n.msgs[0].t); expect(performance.now() - t0).toBeLessThan(8000); const again = await call(B, '/live/poll'); expect(again.msgs[0].md.sims).toEqual(late.msgs[0].md.sims);
    const many = await Promise.all([A, B, A, B].map(s => call(s, '/live/poll'))); expect(many.every(m => m.status === 200)).toBe(true);
    console.info('bytes', { full: JSON.stringify(first).length, step: JSON.stringify(n).length }, 'catch-up ms', Math.round(performance.now() - t0));
  }, 60000);
});
