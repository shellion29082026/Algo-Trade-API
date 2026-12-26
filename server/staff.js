import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { ADD, ASK, SET, at, put } from './policy.js';
import { OWNER, ROLES } from './roles.js';
import { traderCode } from './world.js';
const APPS = ['firm', 'platform', 'ops'], HOUR = 36e5;
const row = (m, v) => (m === undefined ? '' : `${m}`.slice(0, v));
/** Sign-in and changes for the three admin apps. Staff are separate from traders: other table, other cookie, shorter session. */
export function staffRoutes(app, k) {
  const { store, world, env, now, R, fail, limit, email, pass, text, challenge, verify, hashPass, checkPass, dummy, mac, send, brand, prod, appLink } = k, linked = !!env.PLATFORM_URL, open = linked ? ['firm'] : APPS;
  const owner = String(env.OWNER_EMAIL ?? '').trim().toLowerCase(), cookie = q => (q.get('cookie') ?? '').split(/;\s*/).find(x => x.startsWith('staff='))?.slice(6), setCookie = (r, v, age) => r.append('Set-Cookie', `staff=${v}; Path=/api/staff; HttpOnly; SameSite=Strict; Max-Age=${age}${prod ? '; Secure' : ''}`);
  const can = (s, a) => ROLES[a]?.[s.roles[a]] ?? [], me = (s, a) => ({ id: s.id, name: s.name, role: s.roles[a], can: can(s, a) });
  async function who(q) { const raw = cookie(q); if (!raw) return null; const x = await store.staffSession(mac(raw)); if (!x || x.expires < now() || x.seen < now() - 2 * HOUR) return null; const s = await store.staff(x.staff_id); if (!s || !Object.keys(s.roles).length) return null; if (now() - x.seen > 6e4) { await store.seenStaff(x.id, now()); await store.setStaff(s.id, { seen: now() }); } return s; }
  const auth = fn => R(async (q, r) => { const s = await who(q); if (!s) throw fail(401, 'Sign in to continue.'); const a = q.params.app; if (a !== undefined && (!open.includes(a) || !s.roles[a])) throw fail(403, 'Your account has no access to this app.'); await fn(q, r, s, a); });
  const log = (s, a, action, item, reason = '', ops = null) => store.staffLog({ t: now(), staff_id: s?.id ?? null, who: s?.name ?? 'System', app: a, action: row(action, 120), item: row(item, 160), reason: row(reason, 300), ops });
  /** The first owner is whoever controls the mailbox in OWNER_EMAIL. They set a password with "Reset password". */
  async function first() { if (!owner || (await store.staffByEmail(owner)) || (await store.allStaff()).length) return; await store.addStaff({ id: randomUUID(), email: owner, name: env.OWNER_NAME || 'Owner', roles: Object.fromEntries(open.map(a => [a, OWNER[a]])), created: now() }); }
  async function start(r, s) { const raw = randomBytes(32).toString('base64url'); await store.addStaffSession({ id: mac(raw), staff_id: s.id, expires: now() + 12 * HOUR, seen: now() }); await store.setStaff(s.id, { seen: now() }); setCookie(r, raw, 43200); }
  const open1 = s => ({ name: s.name, email: s.email, apps: open.filter(a => s.roles[a]) });

  app.post('/api/staff/login', R(async (q, r) => {
    const e = email(q.body.email); await limit(`staff:${q.ip}`, 20, 15 * 6e4); await limit(`staff:${e}`, 8, 15 * 6e4); await first();
    const s = await store.staffByEmail(e), ok = await checkPass(String(q.body.password ?? '').slice(0, 200), s?.pass ?? (await dummy)); if (!s?.pass || !ok || !Object.keys(s.roles).length) throw fail(401, 'The email or password is not right.');
    await limit(`mail:${e}`, 6, 30 * 6e4); r.json({ challenge: await challenge(e, 'staff-login') });
  }));
  app.post('/api/staff/verify', R(async (q, r) => { await limit(`code:${q.ip}`, 40, 15 * 6e4); const c = await verify(q.body.challenge, q.body.code, ['staff-login']), s = await store.staffByEmail(c.email); if (!s || !Object.keys(s.roles).length) throw fail(400, 'This code has expired. Ask for a new one.'); await start(r, s); await log(s, open1(s).apps[0], 'Signed in', s.name); r.json({ me: open1(s) }); }));
  app.post('/api/staff/forgot', R(async (q, r) => { const e = email(q.body.email); await limit(`forgot:${q.ip}`, 10, HOUR); await limit(`mail:${e}`, 6, 30 * 6e4); await first(); const s = await store.staffByEmail(e); r.json({ challenge: await challenge(e, 'staff-reset', null, !!s && !!Object.keys(s.roles).length) }); }));
  app.post('/api/staff/reset', R(async (q, r) => { await limit(`code:${q.ip}`, 40, 15 * 6e4); const p = pass(q.body.password), c = await verify(q.body.challenge, q.body.code, ['staff-reset']), s = await store.staffByEmail(c.email); if (!s || !Object.keys(s.roles).length) throw fail(400, 'This code has expired. Ask for a new one.'); await store.setStaff(s.id, { pass: await hashPass(p) }); await store.dropStaffSessions(s.id); await start(r, s); await log(s, open1(s).apps[0], 'Set a new password', s.name); r.json({ me: open1(s) }); }));
  app.post('/api/staff/logout', R(async (q, r) => { const raw = cookie(q); if (raw) await store.dropStaffSession(mac(raw)); setCookie(r, '', 0); r.json({ ok: true }); }));
  app.get('/api/staff/me', auth(async (_q, r, s) => r.json({ me: open1(s) })));

  /** What this person may see. Money details of a trader need a role that views accounts, or the trader's own consent. */
  async function look(s, a) {
    const w = await world.view(a, s), c = can(s, a), P = w.people, vis = a === 'firm' ? ['firm'] : ['platform', 'ops'], list = [];
    for (const p of P) for (const x of vis) { const role = p.roles[x] ?? p.past[x]; if (role) list.push({ id: p.id, app: x, name: p.name, role, can: ROLES[x][role] ?? [], seen: p.seen, active: !!p.roles[x], email: c.includes('approve') || p.id === s.id ? p.email : undefined }); }
    // Someone with two roles must appear once for the app they are using, so their own name is found first.
    w.staff = list.sort((x, y) => (y.app === a) - (x.app === a)); delete w.people;
    w.traders = w.traders.map(({ uid: _u, ...t }) => (c.includes('view') || (c.includes('support') && t.supportUntil > now()) ? t : { ...t, strategies: [], capital: 0, today: 0, limitUsed: 0 }));
    if (a === 'firm') { if (!c.includes('bill') && !c.includes('approve')) w.invoices = []; if (!c.includes('support') && !c.includes('view')) w.tickets = []; if (!c.includes('view')) { w.audit = w.audit.filter(x => x.who === s.name); w.live = null; } }
    return w;
  }
  app.get('/api/staff/:app/world', auth(async (q, r, s, a) => { const w = await look(s, a), tag = createHash('sha256').update(JSON.stringify(w)).digest('base64url').slice(0, 20); r.json(q.query.tag === tag ? { same: true } : { tag, world: w }); }));

  /** Applies one checked operation to the firm or platform document. Trader rows are not stored there, so they go to this firm's controls. */
  const scope = a => (a === 'firm' ? 'firm' : 'platform');
  async function context(a, s, d) { const other = await world.read(a === 'firm' ? 'platform' : 'firm'), live = await store.doc('live'), w = a === 'firm' ? { ...d, cleared: other.data.cleared, latest: other.data.latest, traders: await world.traders(d) } : d; return { w, me: me(s, a), now: now(), limit: (a === 'firm' ? other.data : d).firms.find(f => f.id === world.mine)?.ceilings.traders, live: live && now() - live.data.t < 6e4 ? live.data : null }; }
  const safe = p => typeof p === 'string' && p.length < 200 && !/(^|\.)(__proto__|constructor|prototype)(\.|$)/.test(p);
  function write(d, w, path, v) {
    const t = /^traders\.#([\w-]+)\.(.+)$/.exec(path); if (t) { const x = w.traders.find(y => y.id === t[1]); if (!x) return false; const c = (d.controls[x.uid] ??= {}); if (t[2].startsWith('limits.')) c.limits = { ...x.limits, ...c.limits, [t[2].slice(7)]: v }; else c[t[2]] = v; put(w, path, v); return true; }
    const ok = put(d, path, v); if (w !== d) put(w, path, v); return ok;
  }
  app.post('/api/staff/:app/change', auth(async (q, r, s, a) => {
    const ops = q.body.ops, action = text(q.body.action, 'action', 120), item = text(q.body.item, 'item', 160), reason = String(q.body.reason ?? '').trim().slice(0, 300), after = []; if (!Array.isArray(ops) || !ops.length || ops.length > 40) throw fail(400, 'Nothing to change.'); await limit(`change:${s.id}`, 240, 6e4);
    const done = []; await world.change(scope(a), async d => {
      done.length = after.length = 0; const x = await context(a, s, d);
      for (const o of ops) {
        if (!safe(o?.path)) throw fail(403, 'This change is not allowed.'); const list = 'add' in o ? ADD : SET, rule = list.find(y => y[0] === a && y[1].test(o.path)); if (!rule) throw fail(403, 'This change is not allowed.');
        if (!rule[2].some(c => x.me.can.includes(c))) throw fail(403, `${x.me.role} cannot do this.`); const m = rule[1].exec(o.path), old = at(x.w, o.path); let v = 'add' in o ? o.add : o.to;
        const parent = o.path.includes('.') ? at(x.w, o.path.slice(0, o.path.lastIndexOf('.'))) : x.w; if (parent == null) throw fail(400, 'This item no longer exists.');
        const res = rule[3](v, { ...x, m, old }); if (typeof res === 'string' && res) throw fail(400, res); if (res && typeof res === 'object') { v = res.set; if (res.after) after.push([res.after, m, v]); }
        if ('add' in o) { const l = at(d, o.path); if (!Array.isArray(l)) throw fail(400, 'This item no longer exists.'); if (o.at === 'start') l.unshift(v); else l.push(v); if (l.length > 3000) throw fail(400, 'This list is full.'); d.seq = (d.seq ?? 0) + 1; } else if (!write(d, x.w, o.path, v)) throw fail(400, 'This item no longer exists.');
        done.push({ path: o.path, to: v });
      }
    });
    await log(s, a, action, item, reason, done); for (const [kind, m, v] of after) if (kind === 'ticket-reply') await reply(m[1], v).catch(e => console.error('Ticket email failed:', e.message)); r.json({ ok: true, ids: done.map(x => x.to?.id).filter(Boolean) });
  }));
  async function reply(id, n) { const f = (await world.read('firm')).data, t = f.tickets.find(x => x.id === id), u = t && (await store.users()).find(x => traderCode(x.id) === t.trader); if (u) await send(u.email, { subject: `${f.published.name} support: ${t.topic}`, text: `Hello ${u.name},\n\n${n.text}\n\n${n.who}\n${f.published.name}\n\nReply from the app: Settings, Support.` }); }

  const rule4 = (a, p) => ASK.find(y => y[0] === a && y[1].test(p));
  const checks = (a, changes, x) => changes.flatMap(c => { const y = rule4(a, c.path); return y[3](c.to, { ...x, m: y[1].exec(c.path) }); });
  app.post('/api/staff/:app/request', auth(async (q, r, s, a) => {
    const b = q.body, title = text(b.title, 'title', 160), kind = text(b.kind, 'kind', 40), reason = String(b.reason ?? '').trim().slice(0, 300); if (!Array.isArray(b.changes) || !b.changes.length || b.changes.length > 20) throw fail(400, 'Nothing to ask for.'); await limit(`change:${s.id}`, 240, 6e4);
    await world.change(scope(a), async d => {
      const x = await context(a, s, d); for (const c of b.changes) { const y = safe(c?.path) && rule4(a, c.path); if (!y) throw fail(403, 'This change is not allowed.'); if (!y[2].some(z => x.me.can.includes(z))) throw fail(403, `${x.me.role} cannot ask for this.`); }
      if (d.approvals.some(p => p.state === 'Waiting' && p.changes.some(c => b.changes.some(z => z.path === c.path)))) throw fail(409, 'A request for this is already waiting.');
      const ck = checks(a, b.changes, x), miss = ck.find(c => !c[1]); if (miss) throw fail(400, `Not ready: ${miss[0].toLowerCase()}.`); d.seq = (d.seq ?? 0) + 1;
      d.approvals.unshift({ id: `R${d.seq}`, app: a, kind, title, by: s.id, t: now(), state: 'Waiting', reason, checks: ck, changes: b.changes.map(c => ({ label: row(c.label, 80), from: String(at(x.w, c.path) ?? 'Not set').slice(0, 5000), path: c.path, to: c.to, show: rule4(a, c.path)[4] === 'now' ? 'On approval' : row(c.show ?? c.to, 5000) })) });
      if (d.approvals.length > 500) { const i = d.approvals.findLastIndex(p => p.state !== 'Waiting'); if (i > 0) d.approvals.splice(i, 1); }
    }); await log(s, a, 'Asked for approval', title, reason, b.changes.map(c => ({ path: c.path, to: c.to }))); r.json({ ok: true });
  }));
  app.post('/api/staff/:app/decide', auth(async (q, r, s, a) => {
    const id = String(q.body.id), yes = q.body.yes === true, reason = text(q.body.reason, 'reason', 300), need = a === 'ops' ? 'stop' : 'approve'; let done;
    await world.change(scope(a), async d => {
      const p = d.approvals.find(z => z.id === id && z.app === a), x = await context(a, s, d); if (!p || p.state !== 'Waiting') throw fail(409, 'This request was already decided.'); if (p.by === s.id) throw fail(403, 'You asked for this change, so someone else must decide.'); if (!x.me.can.includes(need)) throw fail(403, `${x.me.role} cannot approve changes.`);
      if (yes) {
        p.checks = checks(a, p.changes, x); const miss = p.checks.find(c => !c[1]); if (miss) throw fail(400, `A required check has not passed: ${miss[0].toLowerCase()}.`);
        if (p.changes.some(c => c.path.startsWith('policy.'))) d.policies.unshift({ id: d.policy.id, since: d.policy.since, note: p.changes.filter(c => !/policy\.(id|since)/.test(c.path)).map(c => `${c.label}: ${c.from} to ${c.show}`).join(', ').slice(0, 300) });
        for (const c of p.changes) if (!write(d, x.w, c.path, rule4(a, c.path)[4] === 'now' ? now() : c.to)) throw fail(400, 'This item no longer exists.');
        const bad = a === 'firm' && Object.keys(d.policy.defaults).find(z => d.policy.defaults[z] > d.policy.ceilings[z]); if (bad) throw fail(400, 'A default limit would be above its ceiling.');
      }
      Object.assign(p, { state: yes ? 'Approved' : 'Declined', decidedBy: s.id, decidedAt: now(), note: reason }); done = p;
    }); await log(s, a, yes ? 'Approved' : 'Declined', done.title, reason, done.changes.map(c => ({ path: c.path, to: c.to }))); r.json({ ok: true });
  }));

  const boss = (s, a) => { if (!can(s, a).includes('approve')) throw fail(403, `${s.roles[a]} cannot manage staff.`); };
  const appOf = (s, a, x) => { const t = a === 'firm' ? 'firm' : ['platform', 'ops'].includes(x) ? x : a; if (!open.includes(t)) throw fail(400, 'Unknown app.'); return t; };
  app.post('/api/staff/:app/invite', auth(async (q, r, s, a) => {
    boss(s, a); const t = appOf(s, a, q.body.for), e = email(q.body.email), name = text(q.body.name, 'name', 60), role = q.body.role; if (!Object.hasOwn(ROLES[t], role)) throw fail(400, 'Choose a role.'); if (Object.values(OWNER).includes(role) && s.roles[a] !== OWNER[a]) throw fail(403, 'Only an owner can add an owner.'); await limit(`mail:${e}`, 6, 30 * 6e4);
    let p = await store.staffByEmail(e); if (p?.roles[t]) throw fail(409, 'This person already has access.'); if (!p) { await store.addStaff({ id: randomUUID(), email: e, name, roles: { [t]: role }, created: now() }); p = await store.staffByEmail(e); } else await store.setStaff(p.id, { roles: { ...p.roles, [t]: role } });
    await log(s, a, 'Added staff', `${p.name}, ${role}`); await send(e, { subject: `You now have access to ${brand} staff apps`, text: `Hello ${p.name},\n\n${s.name} gave you access as ${role}.\n\nOpen ${appLink(t)} and choose "Set or reset password". A code will come to this address.\n\nIf you did not expect this, tell ${s.name}.` }); r.json({ ok: true });
  }));
  app.post('/api/staff/:app/access', auth(async (q, r, s, a) => {
    boss(s, a); const p = await store.staff(String(q.body.id)), t = appOf(s, a, q.body.for), on = q.body.on === true, reason = String(q.body.reason ?? '').trim(); if (!p) throw fail(404, 'This person does not exist.'); if (p.id === s.id) throw fail(400, 'You cannot change your own access.'); if (Object.values(OWNER).includes(p.roles[t] ?? p.past[t]) && s.roles[a] !== OWNER[a]) throw fail(403, 'Only an owner can change an owner.');
    const roles = { ...p.roles }, past = { ...p.past }; if (on) { if (!past[t]) throw fail(400, 'This person never had access.'); roles[t] = past[t]; delete past[t]; } else { if (!roles[t]) throw fail(400, 'This person has no access.'); if (reason.length < 3) throw fail(400, 'Write a reason first.'); past[t] = roles[t]; delete roles[t]; }
    await store.setStaff(p.id, { roles, past }); if (!on) await store.dropStaffSessions(p.id); await log(s, a, on ? 'Restored staff access' : 'Removed staff access', p.name, reason); r.json({ ok: true });
  }));
  app.post('/api/staff/firm/remind', auth(async (q, r, s) => {
    if (!s.roles.firm || linked && !open.includes('firm')) throw fail(403, 'Your account has no access to this app.'); if (!['ask', 'approve', 'support'].some(c => can(s, 'firm').includes(c))) throw fail(403, `${s.roles.firm} cannot do this.`); await limit('remind', 3, 24 * HOUR);
    const f = (await world.read('firm')).data, v = f.disclosures[0].version, late = (await store.users()).filter(u => u.accepted < v && (!q.body.trader || traderCode(u.id) === q.body.trader)); let sent = 0;
    for (const u of late.slice(0, 500)) try { await send(u.email, { subject: `Please read the new risk disclosure`, text: `Hello ${u.name},\n\nThe risk disclosure has changed. Open the app and accept it before you start new live strategies. You can always close positions.\n\n${f.published.name}` }); sent++; } catch { break; } await log(s, 'firm', 'Sent disclosure reminder', `${sent} traders`); r.json({ sent });
  }));
  // Firms that run their own server join with a key. Only the key's hash is kept.
  app.post('/api/staff/platform/firm-key', auth(async (q, r, s) => { if (linked || !s.roles.platform) throw fail(403, 'Your account has no access to this app.'); boss(s, 'platform'); const id = String(q.body.id), raw = randomBytes(32).toString('base64url'); await world.change('platform', d => { if (id === world.mine || !d.firms.some(f => f.id === id)) throw fail(400, 'Choose a firm that runs its own server.'); }); await store.putDoc(`key:${id}`, { hash: mac(raw) }, (await store.doc(`key:${id}`))?.rev ?? 0); await log(s, 'platform', 'Created a link key', id); r.json({ key: raw }); }));
  app.post('/api/link', R(async (q, r) => {
    await limit(`link:${q.ip}`, 60, 6e4); const id = String(q.body.firm ?? '').slice(0, 40), k1 = await store.doc(`key:${id}`); if (linked || !k1 || k1.data.hash !== mac(String(q.body.key ?? ''))) throw fail(401, 'The link key is not right.');
    const p = q.body.status ?? {}, P = await world.change('platform', d => { const f = d.firms.find(x => x.id === id); if (!f) throw fail(404, 'This firm was removed.'); f.live = Math.max(0, Math.min(1e7, Number(p.live) || 0)); f.version = String(p.version ?? '').slice(0, 12) || f.version; f.contact = 0; f.lastSeen = now(); });
    r.json({ platform: { ...P, firms: P.firms.filter(f => f.id === id), invoices: P.invoices.filter(i => i.firm === id), temp: [], incidents: [], recon: [], approvals: [] } });
  }));
}
