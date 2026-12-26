import { WebSocketServer, type WebSocket } from 'ws';
import type { Server } from 'node:http';
import { Engine, INS, MockBroker, MockExchange, Rng, STRAT, trainOnMock, type Mode, type Model } from '../packages/core/index';
import { ceilings, features, refuse, viewOnly, type App, type Scene, type Who } from './rules';
import { ALWAYS, COMMANDS, Refused, blockedFor, type Ctx } from './commands';
// @ts-expect-error plain JavaScript shared with the sign-in server
import { openTicket } from './tokens.js';
type Client = WebSocket & { uid?: string; sid?: string; alive?: boolean; used?: number; app?: App; version?: string };
export interface Account { who: Who; e: Engine; b: MockBroker; setup: boolean; dirty: boolean; clients: Set<Client>; sent: Record<string, string>; points: Record<Mode, number>; stopKey: string; automation: () => string }
interface Shared { store: any; world: any; secret: string; env: Record<string, string | undefined>; now: () => number; init: () => Promise<void> }
const SECTIONS = ['config', 'strategies', 'positions', 'approvals', 'control', 'tally', 'accountsOff'] as const, MIN = 6e4;
/** Runs every trader's engine on one shared market, all day, whether or not anyone has the app open. Only one worker can run for each database. */
export class Worker {
  md!: MockExchange; model!: Model; accounts = new Map<string, Account>(); scene!: Scene; private rev = ''; private timers: NodeJS.Timeout[] = []; private busy = false; private saving: Promise<void> | null = null; protected used = new Map<string, number>(); protected started = 0; stepMs = 0; private stepOrders = 0; ready = false;
  protected linkAt = 0; protected stats = { day: 0, orders: 0, rejected: {} as Record<string, number>, decisions: {} as Record<string, number>, gates: {} as Record<string, number>, duplicates: 0 }; private perMin: [number, number][] = []; private reply: [number, number][] = [];
  speed: number;
  constructor(protected s: Shared, private opts: { manual?: boolean; seed?: number } = {}) { this.speed = Math.max(1, Math.min(60, Number(s.env.MARKET_SPEED) || 1)); }
  get now() { return this.s.now(); }
  async start() {
    await this.s.init(); if (!(await this.s.store.lock())) throw new Error('Another trading worker already runs on this database.'); this.started = this.now;
    const m = await this.s.store.doc('market'); this.md = new MockExchange(m ? m.data.md.t : this.now, this.opts.seed ?? 1 + Math.floor(Math.random() * 1e6), m ? 0 : 320); if (m) this.md.load(m.data.md); this.model = m?.data.model ?? trainOnMock(this.md.now());
    this.linkAt = this.now; await this.scan(); for (const a of await this.s.store.accounts()) { const u = await this.s.store.user(a.user_id); if (u) this.open(u, a.data); } this.ready = true;
    if (this.opts.manual) return this; const every = (ms: number, f: () => Promise<void> | void, name: string) => this.timers.push(setInterval(() => { Promise.resolve().then(f).catch(e => console.error(`${name} failed:`, e.message)); }, ms));
    every(1000, () => this.beat(), 'Trading step'); every(2000, () => this.scan(), 'Reading controls'); every(10000, () => (this.saving ? undefined : this.save()), 'Saving'); every(5000, () => this.report(), 'Status'); every(30000, () => this.sweep(), 'Session check'); if (this.s.env.PLATFORM_URL) { every(10000, () => this.link(), 'Platform link'); await this.link().catch(e => console.error('Platform link failed:', e.message)); } return this;
  }
  /** Reads what staff changed. A stop from the firm or operations reaches every account within two seconds. */
  async scan() {
    const { world, env } = this.s, [p, f] = [await world.read('platform'), await world.read('firm')], linkLost = !!env.PLATFORM_URL && this.now - this.linkAt > 15 * MIN, rev = `${p.rev}.${f.rev}.${linkLost}`; if (rev !== this.rev) { this.rev = rev; this.scene = { platform: p.data, firm: f.data, mine: world.mine, linkLost }; for (const a of this.accounts.values()) this.applyStops(a); }
    for (const u of await this.s.store.users()) { const a = this.accounts.get(u.id); if (a) Object.assign(a.who, { country: u.country, kyc: u.kyc, accepted: u.accepted }); }
  }
  private applyStops(a: Account) {
    const F = this.scene.firm, P = this.scene.platform, f = features(this.scene, a.who), bad = !f.ai || P.models.some(m => m.id.startsWith('scorer') && m.stage === 'Safe mode'); a.e.halfOk = m => f.half[m]; a.e.model = bad ? null : this.model; for (const id of [...a.e.approvals]) if (this.why(a, id.strategy, id.instrument, id.mode)) a.e.skip(id.id);
    const hard = [F.firmStop.level >= 2 ? `f${F.firmStop.at}` : '', ...P.stops.filter(s => s.state === 'Active' && s.level >= 2).map(s => s.id)].filter(Boolean).join(); if (hard && hard !== a.stopKey) { const n = a.e.cancelWaiting(o => !!this.why(a, o.strategy, o.instrument, 'live')); if (n) { a.e.note('Critical', 'stop', 'Waiting orders cancelled by your firm', `${n} waiting ${n === 1 ? 'order was' : 'orders were'} cancelled. Protective stops stay active.`, '/orders'); a.dirty = true; } } a.stopKey = hard;
  }
  private why(a: Account, sid: string, iid: string, m: Mode) { const firm = this.scene.platform.firms.find(f => f.id === this.scene.mine); if (m === 'live' && firm && this.stepOrders >= firm.ceilings.orders) return 'Your firm\'s order limit is reached for this moment'; return refuse(this.scene, a.who, a.e.config.automation, sid, iid, m); }
  open(u: any, saved?: any): Account {
    const have = this.accounts.get(u.id); if (have) return have; const b = new MockBroker(this.md, new Rng(1 + Math.floor(Math.random() * 1e9))), e = new Engine(this.md, b), who: Who = { id: u.id, country: u.country, kyc: u.kyc, accepted: u.accepted ?? 0 };
    const a: Account = { who, e, b, setup: false, dirty: false, clients: new Set(), sent: {}, points: { paper: 0, live: 0 }, stopKey: '', automation: () => e.config.automation };
    if (saved) { b.load(saved.broker); e.load(saved.engine); a.setup = saved.setup; } e.model = this.model; e.guard = (s, i, m) => this.why(a, s, i, m); e.caps = asset => ceilings(this.scene, who, asset);
    const submit = b.submit.bind(b); b.submit = o => { this.count(); this.stats.orders++; this.stepOrders++; const min = Math.floor(this.now / MIN) * MIN, last = this.perMin[this.perMin.length - 1]; if (last?.[0] === min) last[1]++; else this.perMin.push([min, 1]); if (this.perMin.length > 90) this.perMin.shift(); submit(o); };
    this.accounts.set(u.id, a); this.applyStops(a); return a;
  }
  private count() { const d = Math.floor((this.now + 198e5) / 864e5); if (this.stats.day !== d) this.stats = { day: d, orders: 0, rejected: {}, decisions: {}, gates: {}, duplicates: 0 }; }
  /** One second of real time. The market moves first, then brokers answer, then every engine thinks. */
  beat(minutes = this.speed) {
    if (this.busy || !this.ready) return; this.busy = true; const t0 = performance.now(), closed: Record<string, number[][]> = {}, live = [...this.accounts.values()].filter(a => a.setup);
    try {
      for (let k = 0; k < minutes; k++) {
        this.stepOrders = 0;
        const bar = this.md.step(); if (bar) for (const id of Object.keys(INS)) { const c = this.md.candles(id, 1)[0]; (closed[id] ??= []).push([c.t, c.o, c.h, c.l, c.c, c.v]); }
        for (const a of live) { const n = a.e.decisions[0], last = a.e.orders[0], r = a.e.orders.filter(o => o.state === 'Rejected').length; try { a.b.step(); a.e.tick(bar); } catch (err: any) { console.error(`Account ${a.who.id} failed and is stopped:`, err.message); if (!a.e.control.level) a.e.stop(1, 'The engine met an error', true); } if (bar || a.e.decisions[0] !== n || a.e.orders[0] !== last) a.dirty = true; this.learn(a, n, r); }
      }
    } finally { this.stepMs = performance.now() - t0; this.busy = false; }
    this.reply.push([this.now, this.stepMs]); if (this.reply.length > 90) this.reply.shift(); this.push({ type: 'tick', ...this.md.pulse(), closed });
  }
  private learn(a: Account, before: unknown, rejected: number) { this.count(); for (const d of a.e.decisions) { if (d === before) break; this.stats.decisions[d.decision] = (this.stats.decisions[d.decision] ?? 0) + 1; for (const g of d.gates) if (g.state !== 'skip') this.stats.gates[g.name] = (this.stats.gates[g.name] ?? 0) + 1; } const r = a.e.orders.filter(o => o.state === 'Rejected'); for (const o of r.slice(0, Math.max(0, r.length - rejected))) { const w = o.reason ?? 'Other'; this.stats.rejected[w] = (this.stats.rejected[w] ?? 0) + 1; } }

  // What a screen needs, sent once in full and then only the parts that changed.
  protected parts(a: Account): Record<string, unknown> { const e = a.e, o: Record<string, unknown> = {}; for (const k of SECTIONS) o[k] = e[k]; const b = (m: Mode) => { const { curve: _c, ...x } = e.books[m]; return x; }; return { ...o, orders: e.orders.slice(0, 160), trades: e.trades.slice(0, 400), events: e.events.slice(0, 120), decisions: e.decisions.slice(0, 80), refusals: e.refusals.slice(0, 40), latest: Object.fromEntries(Object.entries(e.latest).filter(([k]) => !k.endsWith('|refused'))), books: { paper: b('paper'), live: b('live') }, meta: { setup: a.setup, features: features(this.scene, a.who), viewOnly: { web: viewOnly(this.scene, features(this.scene, a.who), 'web', ''), minMobile: this.scene.firm.brand.minVersion ? this.scene.platform.latest : '' }, stale: e.staleIds(), faults: a.b.faults, book: { duplicates: a.b.duplicatesBlocked }, limits: e.limitsFor(), caps: e.caps(), hasModel: !!e.model, drift: e.modelDrift(), speed: this.speed, access: Object.fromEntries(Object.keys(STRAT).map(s => [s, this.access(a, s)])) } }; }
  private access(a: Account, sid: string) { for (const i of Object.values(INS)) if (STRAT[sid].markets.includes(i.asset)) { const w = this.why(a, sid, i.id, 'live'); if (!w) return ''; } return this.why(a, sid, Object.values(INS).find(i => STRAT[sid].markets.includes(i.asset))!.id, 'live'); }
  private changed(a: Account) { const out: Record<string, unknown> = {}; for (const [k, v] of Object.entries(this.parts(a))) { const s = JSON.stringify(v); if (a.sent[k] !== s) { a.sent[k] = s; out[k] = v; } } return out; }
  private curves(a: Account) { const out: Record<string, [number, number][]> = {}; for (const m of ['paper', 'live'] as Mode[]) { const c = a.e.books[m].curve, i = c.findLastIndex(x => x[0] <= a.points[m]); if (i < c.length - 1) { out[m] = c.slice(i + 1); a.points[m] = c[c.length - 1][0]; } } return out; }
  private push(tick: object) { const all = JSON.stringify(tick); for (const a of this.accounts.values()) if (a.clients.size) { const c = this.changed(a), v = this.curves(a), has = Object.keys(c).length || Object.keys(v).length, msg = has ? JSON.stringify({ type: 'acc', parts: c, curve: v }) : ''; for (const ws of a.clients) { if (ws.bufferedAmount > 4e6) { ws.close(1013, 'Too slow'); continue; } ws.send(all); if (msg) ws.send(msg); } } }
  private flush(a: Account) { const c = this.changed(a), v = this.curves(a); if (Object.keys(c).length || Object.keys(v).length) { const m = JSON.stringify({ type: 'acc', parts: c, curve: v }); for (const ws of a.clients) ws.send(m); } }
  private snapshot(a: Account) { this.flush(a); return JSON.stringify({ type: 'snap', md: this.md.save(), model: this.model, parts: this.parts(a), curve: { paper: a.e.books.paper.curve, live: a.e.books.live.curve } }); }

  /** Runs one command for one person. Used by the socket and by tests. */
  command(a: Account, name: string, args: unknown[], proof?: string, app: App = 'web', version = '1.0.0') {
    if (!Object.hasOwn(COMMANDS, name) || !Array.isArray(args) || args.length > 4) throw new Refused('Unknown request.');
    let spent = ''; const ctx: Ctx = { app, version, e: a.e, who: a.who, scene: this.scene, setupDone: () => a.setup, finishSetup: () => { a.setup = true; }, room: sid => this.room(a, sid), proof: needs => { const t = openTicket(this.s.secret, proof, 'proof', this.now), words = ({ resume: 'resume trading', live: 'go live', raise: 'raise a limit or capital' } as Record<string, string>)[needs]; if (!t || t.u !== a.who.id || t.a !== words || this.used.has(t.n)) return false; spent = t.n; return true; } };
    const shut = ALWAYS(name, args) ? '' : blockedFor(ctx); if (shut) throw new Refused(`${shut}. You can still stop trading and close positions.`); const r = COMMANDS[name](ctx, args); if (spent) this.used.set(spent, this.now + 10 * MIN); a.dirty = true; return r ?? '';
  }
  /** The firm can cap how much client money follows one strategy. */
  private room(a: Account, sid: string) { const cap = this.scene.firm.offers.find(o => o.id === sid)?.cap ?? 0, share = (x: Account) => { const n = Object.entries(x.e.strategies).filter(([k, s]) => s.mode === 'live' || (x === a && k === sid)).length; return x.e.config.capital / Math.max(1, n); }; let sum = share(a); for (const x of this.accounts.values()) if (x !== a && x.e.strategies[sid].mode === 'live') sum += share(x); if (sum > cap) return 'Your firm\'s capital cap for this strategy is full'; const lim = this.scene.platform.firms.find(f => f.id === this.scene.mine)?.ceilings.capital ?? Infinity; let all = a.e.config.capital; for (const x of this.accounts.values()) if (x !== a && Object.values(x.e.strategies).some(s => s.mode === 'live')) all += x.e.config.capital; return all > lim ? 'Your firm\'s total live capital is full' : ''; }

  attach(server: Server) {
    const allow = (this.s.env.APP_ORIGIN ?? '').split(',').map(x => x.trim().replace(/\/$/, '')).filter(Boolean), prod = this.s.env.NODE_ENV === 'production', wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: { threshold: 2048 } });
    server.on('upgrade', (q, sock, head) => { if (q.url?.split('?')[0] !== '/live') return sock.destroy(); const o = q.headers.origin; if (prod && (!o || !allow.includes(o))) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return sock.destroy(); } wss.handleUpgrade(q, sock, head, ws => wss.emit('connection', ws)); });
    wss.on('connection', (ws: Client) => {
      ws.alive = true; ws.used = 0; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => ws.terminate()); const late = setTimeout(() => ws.close(4401, 'No pass'), 10000);
      ws.on('close', () => { clearTimeout(late); this.accounts.get(ws.uid ?? '')?.clients.delete(ws); });
      ws.on('message', raw => { void this.hear(ws, String(raw), late).catch(e => { console.error('Socket message failed:', e.message); ws.close(1011, 'Error'); }); });
    });
    this.timers.push(setInterval(() => { for (const ws of wss.clients as Set<Client>) { ws.used = 0; if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 20000)); return wss;
  }
  private async hear(ws: Client, raw: string, late: NodeJS.Timeout) {
    let m: any; try { m = JSON.parse(raw); } catch { return ws.close(1003, 'Not JSON'); }
    if (!ws.uid) { const t = m?.type === 'hello' && openTicket(this.s.secret, m.pass, 'live', this.now); if (!t || !(await this.s.store.sessionAlive(t.s))) return ws.close(4401, 'Sign in again'); const u = await this.s.store.user(t.u); if (!u) return ws.close(4401, 'Sign in again'); clearTimeout(late); const a = this.open(u); if (a.clients.size >= 6) a.clients.values().next().value?.close(4409, 'Too many windows'); ws.uid = u.id; ws.sid = t.s; ws.app = m.app === 'mobile' ? 'mobile' : 'web'; ws.version = String(m.version ?? '0').slice(0, 12); ws.send(this.snapshot(a)); a.clients.add(ws); return; }
    const a = this.accounts.get(ws.uid); if (!a || typeof m?.id !== 'number') return; if (++ws.used! > 120) return ws.send(JSON.stringify({ id: m.id, error: 'Too many requests. Wait a moment.' }));
    try { const r = this.command(a, String(m.cmd), m.args ?? [], m.proof, ws.app, ws.version); if (this.s.env.SAVE_EACH !== 'false') await this.save(); this.flush(a); ws.send(JSON.stringify({ id: m.id, result: r })); }
    catch (e: any) { if (!(e instanceof Refused)) console.error('Command failed:', m.cmd, e); ws.send(JSON.stringify({ id: m.id, error: e instanceof Refused ? e.message : 'That did not work. Nothing was changed.' })); }
  }
  private summary(a: Account) { const m: Mode = Object.values(a.e.strategies).some(s => s.mode === 'live' || s.was === 'live') || a.e.open('live').length ? 'live' : 'paper', L = a.e.limitsFor(), C = a.e.config.capital, d = a.e.dayPnl(m), on = Object.entries(a.e.strategies).filter(([, s]) => s.mode === 'live' || s.mode === 'paper'); return { mode: m, strategies: on.map(([k]) => k), capital: C, today: Number(((d / C) * 100).toFixed(2)), limitUsed: Math.max(0, Math.round((-d / (C * L.perDayPct)) * 1e4)), stopped: !!a.e.blocked(m), paperDays: Math.max(0, ...Object.values(a.e.strategies).map(s => (s.mode === 'live' ? 20 : Math.min(20, s.paperDays)))), positions: a.e.positions.length }; }
  protected rows() { const saved = this.now; return [...this.accounts.values()].filter(a => a.dirty).map(a => { a.dirty = false; return { user_id: a.who.id, data: { broker: a.b.save(), engine: a.e.save(), setup: a.setup }, summary: this.summary(a), saved }; }); }
  async save(): Promise<void> {
    while (this.saving) await this.saving; const run = async () => { const rev = (await this.s.store.docRevs(['market'])).market ?? 0, data = this.rows(); try { await this.s.store.saveAccounts(data); await this.s.store.putDoc('market', { md: this.md.save(), model: this.model }, rev); } catch (e) { for (const d of data) { const a = this.accounts.get(d.user_id); if (a) a.dirty = true; } throw e; } };
    this.saving = run().finally(() => { this.saving = null; }); await this.saving;
  }
  /** Feeds the operations console. */
  async report() {
    this.count(); let dup = 0, watching = 0; const unknown: { id: string; item: string; t: number }[] = []; for (const a of this.accounts.values()) { dup += a.b.duplicatesBlocked; watching += a.clients.size; for (const o of a.e.orders) if (o.state === 'Unknown') unknown.push({ id: `${a.who.id.slice(0, 8)}-${o.id}`, item: `${INS[o.instrument].name} ${o.side.toLowerCase()} ${o.qty}`, t: this.now - (a.e.ticks - o.sentAt) * 1000 / this.speed }); }
    const { day: _d, ...today } = this.stats, data = { t: this.now, up: this.now - this.started, market: this.md.now(), label: this.md.label, accounts: [...this.accounts.values()].filter(a => a.setup).length, watching, stepMs: Number(this.stepMs.toFixed(1)), orders: this.perMin, reply: this.reply, today: { ...today, duplicates: dup }, unknown: unknown.slice(0, 200), feedAge: Math.max(...Object.keys(INS).map(i => this.md.quote(i).age)), link: this.s.env.PLATFORM_URL ? (this.scene.linkLost ? 'Lost' : 'Connected') : 'Not needed' };
    const o = await this.s.store.doc('live'); await this.s.store.putDoc('live', data, o?.rev ?? 0); for (const [k, t] of this.used) if (t < this.now) this.used.delete(k);
  }
  /** Signing out, or losing a session, also ends the live connection. */
  async sweep() { for (const a of this.accounts.values()) for (const ws of [...a.clients]) if (!(await this.s.store.sessionAlive(ws.sid))) ws.close(4401, 'Signed out'); for (const [id, a] of this.accounts) if (!(await this.s.store.user(id))) { for (const ws of a.clients) ws.close(4401, 'Account closed'); this.accounts.delete(id); } }
  /** A firm with its own server tells the platform it is alive, and collects the platform's stops, ceilings and approvals. */
  async link() {
    const { env, world, store } = this.s, live = [...this.accounts.values()].filter(a => this.scene.firm.controls[a.who.id]?.mode === 'Live').length, r = await fetch(`${env.PLATFORM_URL!.replace(/\/$/, '')}/api/link`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: env.PLATFORM_URL!.replace(/\/$/, '') }, body: JSON.stringify({ firm: world.mine, key: env.PLATFORM_KEY, status: { live, version: '1.0' } }), signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`the platform answered ${r.status}`); const { platform } = await r.json() as any; this.linkAt = this.now; const old = await world.read('platform'); if (JSON.stringify({ ...old.data, firms: old.data.firms.map((f: any) => ({ ...f, lastSeen: 0 })) }) !== JSON.stringify({ ...platform, firms: platform.firms.map((f: any) => ({ ...f, lastSeen: 0 })) })) await store.putDoc('platform', platform, old.rev);
  }
  async stop() { for (const t of this.timers) clearInterval(t); this.timers = []; if (!this.ready) return; this.ready = false; await this.save(); await this.s.store.unlock(); }
}
