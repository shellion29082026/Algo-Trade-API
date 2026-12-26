import express from 'express';
import { createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { memoryStore, pgStore } from './store.js';
import { codeMail, consoleMailer, existsMail, smtpMailer } from './mail.js';
import { isIP } from 'node:net';
import { mockKyc } from './kyc.js';
import { createWorld, traderCode } from './world.js';
import { staffRoutes } from './staff.js';
import { ticket } from './tokens.js';
const run = promisify(scrypt), MIN = 60000, CODE_MIN = 10, SESSION_DAYS = 7, IDLE = 12 * 60 * MIN;
const COST = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const hashPass = async p => { const s = randomBytes(16); return `${s.toString('hex')}:${(await run(p, s, 32, COST)).toString('hex')}`; };
const checkPass = async (p, h) => { const [s, k] = h.split(':'); return timingSafeEqual(await run(p, Buffer.from(s, 'hex'), 32, COST), Buffer.from(k, 'hex')); };
const fail = (status, message, extra) => Object.assign(new Error(message), { status, extra, shown: true });

export function createApp(opts = {}) {
  const env = opts.env ?? process.env, prod = env.NODE_ENV === 'production' || !!env.VERCEL, now = opts.now ?? Date.now, brand = env.BRAND_NAME || 'Tarnwell';
  // For testing only: with TEST_OTP set, every code is this one and no email is sent. Delete the setting before real users join.
  const testOtp = /^\d{6}$/.test(env.TEST_OTP ?? '') ? env.TEST_OTP : '', newCode = () => testOtp || String(randomInt(0, 1e6)).padStart(6, '0');
  if (testOtp) console.warn('WARNING: TEST_OTP is on. Anyone can sign in with the test code. Do not use with real customers or money.');
  const missing = prod ? [!env.DATABASE_URL && !opts.store && 'DATABASE_URL', !env.SMTP_HOST && !opts.mailer && !testOtp && 'SMTP_HOST', (env.APP_SECRET ?? '').length < 32 && 'APP_SECRET (32 or more characters)', !env.APP_ORIGIN && 'APP_ORIGIN'].filter(Boolean) : [];
  const store = opts.store ?? (env.DATABASE_URL ? pgStore(env.DATABASE_URL) : memoryStore()), mailer = testOtp ? { send: async () => {} } : opts.mailer ?? smtpMailer(env) ?? consoleMailer(), kyc = opts.kyc ?? mockKyc(), secret = env.APP_SECRET || randomBytes(32).toString('hex'), dummy = hashPass('not-a-real-password');
  const origins = (env.APP_ORIGIN ?? '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);
  let ready; const init = () => (ready ??= store.init().catch(e => { ready = undefined; throw e; }));
  const mac = s => createHmac('sha256', secret).update(s).digest('hex'), codeHash = (id, code) => mac(`${id}:${code}`);
  const world = opts.world ?? createWorld(store, env, now), staffUrls = Object.fromEntries((env.STAFF_URLS ?? '').split(',').map(x => x.split('=').map(y => y.trim())).filter(x => x[1])), appLink = a => staffUrls[a] ?? (prod ? `${origins[0]}/${a}/` : `http://localhost:${{ firm: 5174, platform: 5175, ops: 5176 }[a]}/`);
  const shared = { store, world, secret, env, now, init }, practice = opts.Practice && !missing.length ? new opts.Practice(shared) : null;
  const app = express(), ipHeader = env.CLIENT_IP_HEADER;
  // Behind another host's proxy, every visitor would look like one address. This reads the real one from a header that proxy sets.
  if (ipHeader) app.use((q, _r, next) => { const v = q.get(ipHeader)?.split(',')[0].trim(); if (v && isIP(v)) Object.defineProperty(q, 'ip', { value: v }); next(); }); app.disable('x-powered-by'); app.set('trust proxy', Number(env.TRUST_PROXY ?? (prod ? 1 : 0)));
  app.use((q, r, next) => { r.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' }); next(); });
  app.use(express.json({ limit: '3mb' }));
  const R = fn => async (q, r, next) => { try { if (missing.length) throw fail(503, `The server is not set up yet. Missing: ${missing.join(', ')}.`); await init(); await fn(q, r); } catch (e) { next(e); } };
  // Cookies are SameSite=Lax. Changing requests must also be JSON from our own address.
  app.use('/api', (q, r, next) => { if (['GET', 'HEAD'].includes(q.method)) return next(); if (!q.is('application/json')) return next(fail(415, 'Send JSON.')); const o = q.get('origin'); if (prod && (!o || !origins.includes(o))) return next(fail(403, 'This request came from an unknown address.')); next(); });
  const limit = async (key, max, ms) => { if ((await store.hit(mac(key), ms, now())) > max) throw fail(429, 'Too many attempts. Wait a few minutes and try again.'); };
  const email = v => { const e = String(v ?? '').trim().toLowerCase(); if (e.length > 200 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(e)) throw fail(400, 'Enter a valid email address.'); return e; };
  const pass = v => { const p = String(v ?? ''); if (p.length < 12) throw fail(400, 'Use a password of 12 characters or more.'); if (p.length > 200) throw fail(400, 'That password is too long.'); return p; };
  const text = (v, name, max = 80) => { const s = String(v ?? '').trim(); if (!s || s.length > max || /[<>\r\n]/.test(s)) throw fail(400, `Check the ${name} field.`); return s; };
  const log = (user_id, action, detail = '') => store.log({ t: now(), user_id, action, detail }).catch(() => {});
  const cookie = q => (q.get('cookie') ?? '').split(/;\s*/).find(x => x.startsWith('sid='))?.slice(4);
  const setCookie = (r, v, age) => r.append('Set-Cookie', `sid=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${prod ? '; Secure' : ''}`);
  const pub = u => ({ id: u.id, email: u.email, name: u.name, country: u.country, kyc: u.kyc, accepted: u.accepted ?? 0 });
  async function send(to, m) { try { await mailer.send({ to, ...m }); } catch (e) { console.error('Email failed:', e.code ?? e.message); throw fail(502, 'We could not send the email. Try again in a minute.'); } }
  async function challenge(mail, purpose, data, deliver = true) { const id = randomUUID(), code = newCode(); await store.addChallenge({ id, email: mail, purpose, code: codeHash(id, code), expires: now() + CODE_MIN * MIN, sent: now(), data }); if (deliver) await send(mail, codeMail({ brand, code, purpose, minutes: CODE_MIN })); return id; }
  async function verify(id, code, purposes) {
    const c = await store.challenge(String(id ?? '')); if (!c || !purposes.includes(c.purpose) || c.expires < now()) throw fail(400, 'This code has expired. Ask for a new one.');
    if ((await store.tryChallenge(c.id)) > 5) { await store.takeChallenge(c.id); throw fail(400, 'Too many wrong codes. Ask for a new one.'); }
    const a = Buffer.from(codeHash(c.id, String(code ?? '').trim())), b = Buffer.from(c.code); if (a.length !== b.length || !timingSafeEqual(a, b)) throw fail(400, 'That code is not right. Check the latest email.');
    if (!(await store.takeChallenge(c.id))) throw fail(400, 'This code was already used.'); return c;
  }
  async function start(r, q, u) { const raw = randomBytes(32).toString('base64url'); await store.addSession({ id: mac(raw), user_id: u.id, expires: now() + SESSION_DAYS * 864e5, seen: now(), agent: String(q.get('user-agent') ?? '').slice(0, 160) }); setCookie(r, raw, SESSION_DAYS * 86400); }
  async function who(q) { const raw = cookie(q); if (!raw) return null; const s = await store.session(mac(raw)); if (!s || s.expires < now() || s.seen < now() - IDLE) return null; const u = await store.user(s.user_id); if (!u) return null; if (now() - s.seen > 5 * MIN) await store.seen(s.id, now()); return { s, u }; }
  const auth = fn => R(async (q, r) => { const a = await who(q); if (!a) throw fail(401, 'Sign in to continue.'); await fn(q, r, a); });

  app.get('/api/health', R(async (_q, r) => r.json({ ok: true, store: store.kind, ...(testOtp && { testCode: true }), ...(practice && { trading: 'practice' }) })));
  app.post('/api/auth/register', R(async (q, r) => {
    const e = email(q.body.email), name = text(q.body.name, 'name'), country = text(q.body.country, 'country'), p = pass(q.body.password); await limit(`reg:${q.ip}`, 10, 60 * MIN); await limit(`mail:${e}`, 6, 30 * MIN);
    if (q.body.accepted !== true) throw fail(400, 'Accept the risk disclosure to continue.');
    const h = await hashPass(p), old = await store.userByEmail(e);
    // Same answer either way, so nobody can test which emails have accounts.
    if (old?.verified) { const id = await challenge(e, 'register', null, false); await send(e, existsMail(brand)); return r.json({ challenge: id }); }
    r.json({ challenge: await challenge(e, 'register', { name, country, pass: h, accepted: (await world.read('firm')).data.disclosures[0].version }) });
  }));
  app.post('/api/auth/login', R(async (q, r) => {
    const e = email(q.body.email); await limit(`login:${q.ip}`, 30, 15 * MIN); await limit(`login:${e}`, 10, 15 * MIN);
    const u = await store.userByEmail(e), ok = await checkPass(String(q.body.password ?? '').slice(0, 200), u?.pass ?? (await dummy)); if (!u || !u.verified || !ok) { log(u?.id, 'login-failed'); throw fail(401, 'The email or password is not right.'); }
    await limit(`mail:${e}`, 6, 30 * MIN); r.json({ challenge: await challenge(e, 'login') });
  }));
  app.post('/api/auth/verify', R(async (q, r) => {
    await limit(`code:${q.ip}`, 40, 15 * MIN); const c = await verify(q.body.challenge, q.body.code, ['login', 'register']); let u = await store.userByEmail(c.email);
    if (c.purpose === 'register') { if (!c.data || u) throw fail(400, 'This code has expired. Ask for a new one.'); await store.addUser({ id: randomUUID(), email: c.email, ...c.data, created: now() }); u = await store.userByEmail(c.email); await store.setUser(u.id, { verified: true }); log(u.id, 'account-created'); }
    if (!u) throw fail(400, 'This code has expired. Ask for a new one.'); await start(r, q, u); log(u.id, 'signed-in'); store.clean(now()).catch(() => {}); r.json({ user: pub(u) });
  }));
  app.post('/api/auth/resend', R(async (q, r) => {
    const c = await store.challenge(String(q.body.challenge ?? '')); if (!c) throw fail(400, 'Start again to get a new code.'); if (now() - c.sent < 30000) throw fail(429, 'Wait 30 seconds before asking again.'); await limit(`mail:${c.email}`, 6, 30 * MIN);
    const real = c.purpose === 'register' ? !!c.data : c.purpose === 'reset' ? !!(await store.userByEmail(c.email)) : c.purpose.startsWith('staff-') ? !!Object.keys((await store.staffByEmail(c.email))?.roles ?? {}).length : true, code = newCode(); await store.setChallenge(c.id, { code: codeHash(c.id, code), expires: now() + CODE_MIN * MIN, sent: now(), tries: 0 }); if (real) await send(c.email, codeMail({ brand, code, purpose: c.purpose, minutes: CODE_MIN })); r.json({ ok: true });
  }));
  app.post('/api/auth/forgot', R(async (q, r) => { const e = email(q.body.email); await limit(`forgot:${q.ip}`, 10, 60 * MIN); await limit(`mail:${e}`, 6, 30 * MIN); const u = await store.userByEmail(e); r.json({ challenge: await challenge(e, 'reset', null, !!u?.verified) }); }));
  app.post('/api/auth/reset', R(async (q, r) => { await limit(`code:${q.ip}`, 40, 15 * MIN); const p = pass(q.body.password), c = await verify(q.body.challenge, q.body.code, ['reset']), u = await store.userByEmail(c.email); if (!u) throw fail(400, 'This code has expired. Ask for a new one.'); await store.setUser(u.id, { pass: await hashPass(p) }); await store.dropSessions(u.id); await start(r, q, u); log(u.id, 'password-reset'); r.json({ user: pub(u) }); }));
  app.post('/api/auth/logout', R(async (q, r) => { const raw = cookie(q); if (raw) await store.dropSession(mac(raw)); setCookie(r, '', 0); r.json({ ok: true }); }));
  app.get('/api/me', auth(async (_q, r, { u }) => { const k = await kyc.status(u, now()); if (k !== u.kyc) { await store.setUser(u.id, { kyc: k }); u.kyc = k; log(u.id, 'kyc', k); } r.json({ user: pub(u) }); }));
  app.patch('/api/me', auth(async (q, r, { u }) => { const name = text(q.body.name, 'name'); await store.setUser(u.id, { name }); r.json({ user: pub({ ...u, name }) }); }));
  app.post('/api/stepup', auth(async (_q, r, { u }) => { await limit(`mail:${u.email}`, 6, 30 * MIN); r.json({ challenge: await challenge(u.email, 'stepup', { user: u.id }) }); }));
  app.post('/api/stepup/verify', auth(async (q, r, { u }) => { const c = await verify(q.body.challenge, q.body.code, ['stepup']); if (c.data?.user !== u.id) throw fail(400, 'This code has expired. Ask for a new one.'); const action = text(q.body.action ?? 'change', 'action'); log(u.id, 'stepup', action); r.json({ ok: true, proof: ticket(secret, { k: 'proof', u: u.id, a: action, n: randomUUID(), e: now() + 5 * MIN }) }); }));
  // The trading worker may run on another address, so the browser shows it a short-lived pass instead of the cookie.
  app.post('/api/live', auth(async (_q, r, { u, s }) => r.json({ ...(practice && { poll: true }), url: env.LIVE_URL || '', pass: ticket(secret, { k: 'live', u: u.id, s: s.id, e: now() + MIN }) })));
  // Practice trading, for hosts that only run code during a request. The app asks every few seconds instead of keeping a line open.
  if (practice) for (const k of ['poll', 'ask']) app.post(`/api/live/${k}`, auth(async (q, r, { u }) => { if (k === 'ask') await limit(`ask:${u.id}`, 240, MIN); r.json(await practice[k](u, q.body ?? {})); }));
  app.get('/api/brand', R(async (_q, r) => { const f = (await world.read('firm')).data, d = f.disclosures; r.json({ name: f.published.name, accent: f.published.accent, set: !!f.published.at, tagline: f.brand.tagline, support: f.brand.support, theme: f.brand.theme, risk: { version: d[0].version, text: d[0].text } }); }));
  app.post('/api/disclosure', auth(async (q, r, { u }) => { const v = (await world.read('firm')).data.disclosures[0].version; if (q.body.version !== v) throw fail(409, 'The disclosure has changed. Read the latest one.'); await store.setUser(u.id, { accepted: v }); log(u.id, 'accepted-disclosure', String(v)); r.json({ user: pub({ ...u, accepted: v }) }); }));
  app.get('/api/support', auth(async (_q, r, { u }) => { const t = (await world.read('firm')).data.tickets.filter(x => x.trader === traderCode(u.id)); r.json({ tickets: t.map(({ trader: _t, level: _l, ...x }) => x) }); }));
  app.post('/api/support', auth(async (q, r, { u }) => {
    await limit(`support:${u.id}`, 10, 60 * MIN); const message = String(q.body.message ?? '').trim(); if (message.length < 5 || message.length > 2000 || /[<>]/.test(message)) throw fail(400, 'Write between 5 and 2,000 characters, without < or >.'); const code = traderCode(u.id), note = { who: u.name, t: now(), text: message };
    await world.change('firm', d => { if (q.body.ticket) { const t = d.tickets.find(x => x.id === String(q.body.ticket) && x.trader === code); if (!t) throw fail(404, 'This message does not exist.'); if (t.notes.length > 100) throw fail(400, 'Start a new message.'); t.notes.push(note); t.state = 'Open'; } else { const topic = text(q.body.topic, 'subject'), bad = q.body.kind === 'Complaint'; d.seq++; d.tickets.unshift({ id: String(1000 + d.seq), trader: code, topic, kind: bad ? 'Complaint' : 'Question', due: now() + (bad ? 7 * 864e5 : 864e5), level: bad ? 'High' : 'Normal', state: 'Open', notes: [note] }); if (d.tickets.length > 3000) { const i = d.tickets.findLastIndex(x => x.state === 'Closed'); if (i >= 0) d.tickets.splice(i, 1); } } }); r.json({ ok: true });
  }));
  app.get('/api/sessions', auth(async (_q, r, { u, s }) => r.json({ sessions: (await store.sessions(u.id)).filter(x => x.expires > now()).map(x => ({ id: x.id.slice(0, 12), agent: x.agent, seen: x.seen, current: x.id === s.id })) })));
  app.delete('/api/sessions/:id', auth(async (q, r, { u }) => { const x = (await store.sessions(u.id)).find(k => k.id.slice(0, 12) === q.params.id); if (x) await store.dropSession(x.id); r.json({ ok: true }); }));
  app.post('/api/kyc/start', auth(async (_q, r, { u }) => { if (u.kyc === 'none' || u.kyc === 'rejected') { const x = await kyc.start(u); await store.setUser(u.id, { kyc: x.state, kyc_at: now() }); u.kyc = x.state; } r.json({ user: pub(u) }); }));
  app.get('/api/workspace', auth(async (_q, r, { u }) => { const w = await store.getWorkspace(u.id); r.json({ data: w?.data ?? null, saved: w?.saved ?? 0, tab: w?.tab ?? '' }); }));
  app.put('/api/workspace', auth(async (q, r, { u }) => { if (!q.body || typeof q.body.data !== 'object') throw fail(400, 'Nothing to save.'); const saved = await store.setWorkspace(u.id, { data: q.body.data, saved: now(), base: Number(q.body.base) || 0, tab: String(q.body.tab ?? '').slice(0, 64), page: Number(q.body.page) || 0 }); // A copy is accepted if it builds on the latest one, or comes from the same browser tab and not from an older page load.
    if (!saved) throw fail(409, 'A newer copy was saved from another tab or device.'); r.json({ ok: true, saved }); }));
  app.delete('/api/me', auth(async (q, r, { u }) => { if ((await store.account(u.id))?.summary.positions) throw fail(409, 'Close your open positions first. Stop trading with "close positions", then try again.'); const c = await verify(q.body.challenge, q.body.code, ['stepup']); if (c.data?.user !== u.id) throw fail(400, 'This code has expired.'); await log(u.id, 'account-closed'); await store.dropUser(u.id); setCookie(r, '', 0); r.json({ ok: true }); }));
  staffRoutes(app, { store, world, env, now, R, fail, limit, email, pass, text, challenge, verify, hashPass, checkPass, dummy, mac, send, brand, prod, appLink });
  app.use('/api', (_q, _r, next) => next(fail(404, 'Not found.')));
  app.use((e, _q, r, _n) => { const s = e.status ?? 500; if (!e.shown && s >= 500) console.error(e); r.status(s).json({ error: e.shown ? e.message : s === 413 ? 'That is too large to save.' : s < 500 ? 'The request could not be read.' : 'Something went wrong on the server. Try again.' }); });
  return Object.assign(app, { shared });
}
