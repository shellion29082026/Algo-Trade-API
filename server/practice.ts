import { createHash } from 'node:crypto';
import { Worker, type Account } from './worker';
import { MockExchange, trainOnMock, INS, type Mode } from '../packages/core/index';
import { Refused } from './commands';
import type { App } from './rules';
const SAVE_MS = 30000, SCAN_MS = 15000, REPORT_MS = 15000, MOST = 720;
interface Seen { t?: number; bar?: number; curve?: Record<string, number>; have?: Record<string, string>; app?: string; version?: string }
/** The database returns the same values in another order, so the order of names must not matter. */
const sorted = (_k: string, v: any) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const tag = (v: unknown) => createHash('sha256').update(JSON.stringify(v, sorted) ?? '').digest('base64url').slice(0, 12);
/**
 * Practice trading for hosts that only run code during a request, such as Vercel. Mock market and mock broker only.
 * There is no clock running: each request moves the market on to the present minute, then answers.
 * The market and engines continue exactly from their saved numbers, so any copy of this code reaches the same result.
 */
export class Practice extends Worker {
  private at = 0; private savedAt = 0; private scanAt = 0; private reportAt = 0; private market = -1; private revs = ''; private line: Promise<unknown> = Promise.resolve();
  /** One request at a time, in this copy and across all copies. */
  private turn<T>(f: () => Promise<T>): Promise<T> {
    const go = this.line.then(() => this.s.init()).then(() => this.s.store.alone(async () => { try { return await f(); } catch (e) { if (!(e instanceof Refused)) this.market = -1; throw e; } })); this.line = go.catch(() => {}); return go as Promise<T>;
  }
  private async fresh() {
    const r = await this.s.store.docRevs(['market', 'firm', 'platform']), revs = `${r.firm}.${r.platform}`; let first = false;
    if (this.market < 0 || (r.market ?? 0) !== this.market) {
      const m = await this.s.store.doc('market'); first = !m; this.accounts.clear(); this.md = new MockExchange(m ? m.data.md.t : this.now, 1 + Math.floor(Math.random() * 1e6), m ? 0 : 320); if (m) this.md.load(m.data.md); this.model = m?.data.model ?? trainOnMock(this.md.now());
      this.at = m?.data.at ?? this.now; this.savedAt = this.at; this.used = new Map(m?.data.used ?? []); if (m?.data.stats) this.stats = m.data.stats; this.linkAt = this.now; await this.scan(); this.scanAt = this.now; for (const a of await this.s.store.accounts()) { const u = await this.s.store.user(a.user_id); if (u) this.open(u, a.data); } this.market = m?.rev ?? 0; this.ready = true; if (!this.started) this.started = this.now;
    } else if (revs !== this.revs || this.now - this.scanAt > SCAN_MS) { await this.scan(); this.scanAt = this.now; }
    this.revs = revs; const s = Math.floor((this.now - this.at) / 1000); if (s > 0) { const n = Math.min(MOST, s * this.speed); this.beat(n); this.at += s * 1000; }
    if (first || s > 60 || this.now - this.savedAt > SAVE_MS) await this.save(); if (this.now - this.reportAt > REPORT_MS) { this.reportAt = this.now; await this.report(); }
  }
  /** Everything is written together, so another copy can continue from the same minute. */
  async save() {
    for (const a of this.accounts.values()) if (a.setup) a.dirty = true; const rows = this.rows(); await this.s.store.saveAccounts(rows); for (const [k, t] of this.used) if (t < this.now) this.used.delete(k);
    this.market = await this.s.store.putDoc('market', { md: this.md.save(), model: this.model, at: this.at, used: [...this.used], stats: this.stats }, Math.max(0, this.market)); if (!this.market) { this.market = -1; throw new Error('The practice market was saved by someone else at the same moment.'); } this.savedAt = this.now;
  }
  private person(u: any) { const a = this.open(u); Object.assign(a.who, { country: u.country, kyc: u.kyc, accepted: u.accepted ?? 0 }); return a; }
  /** Only what this screen does not have yet. */
  private answer(a: Account, x: Seen) {
    const parts = this.parts(a), have: Record<string, string> = {}, out: Record<string, unknown> = {}, was = x.have ?? {}; for (const [k, v] of Object.entries(parts)) { have[k] = tag(v); if (have[k] !== was[k]) out[k] = v; }
    const full = !x.t || !x.bar || x.t > this.md.t || x.bar < this.md.candles('NIFTYF')[0]?.t; if (full) return { have, msgs: [{ type: 'snap', md: this.md.save(), model: this.model, parts, curve: { paper: a.e.books.paper.curve, live: a.e.books.live.curve } }] };
    const closed = Object.fromEntries(Object.keys(INS).map(id => [id, this.md.candles(id).filter(c => c.t > x.bar!).map(c => [c.t, c.o, c.h, c.l, c.c, c.v])])), curve = Object.fromEntries((['paper', 'live'] as Mode[]).map(m => [m, a.e.books[m].curve.filter(c => c[0] > (x.curve?.[m] ?? 0))]));
    return { have, msgs: [{ type: 'tick', ...this.md.pulse(), closed }, { type: 'acc', parts: out, curve }] };
  }
  poll(u: any, x: Seen) { return this.turn(async () => { await this.fresh(); return this.answer(this.person(u), x); }); }
  ask(u: any, x: Seen & { cmd?: unknown; args?: unknown; proof?: string }) {
    return this.turn(async () => {
      await this.fresh(); const a = this.person(u), app: App = x.app === 'mobile' ? 'mobile' : 'web'; let result: unknown, error = '';
      try { result = this.command(a, String(x.cmd), (x.args ?? []) as unknown[], x.proof, app, String(x.version ?? '0').slice(0, 12)); } catch (e: any) { if (!(e instanceof Refused)) { console.error('Command failed:', x.cmd, e); this.market = -1; return { error: 'That did not work. Nothing was changed.', msgs: [], have: x.have ?? {} }; } error = e.message; }
      if (!error) await this.save(); return { ...this.answer(a, x), ...(error ? { error } : { result }) };
    });
  }
}
