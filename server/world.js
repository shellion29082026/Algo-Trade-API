import { readFileSync } from 'node:fs';
import { newFirm } from './policy.js';
/** Made by `npm run start-data` from packages/admin/clean.ts. */
const START = JSON.parse(readFileSync(new URL('./start.json', import.meta.url), 'utf8'));
export const traderCode = id => `TR-${id.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
/** Two shared documents: one for the platform's own staff, one for this firm. Changes use the revision number, so two people can never overwrite each other. */
export function createWorld(store, env, now) {
  const mine = env.FIRM_ID || 'main', brand = env.BRAND_NAME || 'Tarnwell';
  async function read(scope) {
    const d = await store.doc(scope); if (d) return d; const data = structuredClone(START[scope]);
    if (scope === 'platform') data.firms = [newFirm(mine, brand, env.FIRM_COUNTRY || 'India', 'Our cloud')]; else { data.brand.name = data.published.name = brand; data.controls = {}; }
    await store.putDoc(scope, data, 0); return store.doc(scope);
  }
  async function change(scope, fn) { for (let k = 0; k < 8; k++) { const d = await read(scope), out = await fn(d.data); if (out === false) return d.data; if (await store.putDoc(scope, d.data, d.rev)) return d.data; } throw Object.assign(new Error('Someone else is saving at the same moment. Try again.'), { status: 409, shown: true }); }
  async function traders(firm) {
    const S = await store.summaries(); return (await store.users()).map(u => {
      const s = S.get(u.id), c = firm.controls[u.id] ?? {}, d = firm.policy.defaults, top = firm.policy.ceilings;
      return { id: traderCode(u.id), uid: u.id, name: u.name, country: u.country, mode: c.mode ?? 'Paper', strategies: s?.strategies ?? [], capital: s?.capital ?? 0, today: s?.today ?? 0, limitUsed: s?.limitUsed ?? 0, kyc: { verified: 'Verified', review: 'In review' }[u.kyc] ?? 'Pending', state: c.state && c.state !== 'Active' ? c.state : s?.stopped ? 'Stopped' : 'Active', accepted: u.accepted, limits: Object.fromEntries(['perDayPct', 'drawdownPct', 'grossX'].map(k => [k, Math.min(c.limits?.[k] ?? d[k], top[k])])), supportUntil: c.supportUntil ?? 0, paperDays: s?.paperDays ?? 0, joined: u.created };
    });
  }
  /** One full picture for one app. Firm staff never receive another firm's data. */
  async function view(app, me) {
    const [p, f, live] = await Promise.all([read('platform'), read('firm'), store.doc('live')]), P = p.data, F = f.data, L = live && now() - live.data.t < 60000 ? live.data : null, own = P.firms.find(x => x.id === mine), out = structuredClone(START.blank);
    Object.assign(out, P); const T = await traders(F); for (const x of out.firms) if (x.id === mine) { x.live = T.filter(t => t.mode === 'Live').length; if (L) x.contact = 0; }
    if (app === 'firm') { Object.assign(out, F, { traders: T, firms: own ? [own] : [], invoices: P.invoices.filter(i => i.firm === mine), rules: [], temp: [], incidents: [], recon: [], flags: [], latest: P.latest, cleared: P.cleared, registry: P.registry, stops: P.stops }); out.offers = out.offers.map(o => (P.registry.find(r => r.id === o.id)?.stage === 'Retired' ? { ...o, state: 'Paused' } : o)); delete out.controls; }
    else Object.assign(out, { product: F.product, published: F.published, brand: F.brand, countries: F.countries, disclosures: F.disclosures, policy: F.policy, connections: F.connections });
    if (L?.unknown.length) out.recon = L.unknown.map(u => ({ id: u.id, item: u.item, firm: own?.name ?? '', ours: 'Sent, no reply', theirs: 'Asking the broker', t: u.t, state: 'Unknown', truth: '' }));
    const apps = app === 'firm' ? ['firm'] : ['platform', 'ops'], S = await store.allStaff();
    out.approvals = (app === 'firm' ? F : P).approvals; out.audit = await store.staffAudit(app === 'ops' ? ['ops'] : apps, 400); out.me = { firm: '', platform: '', ops: '', [app]: me.id }; out.live = app === 'firm' && L ? { ...L, unknown: L.unknown } : L; out.people = S; out.mine = mine; out.v = 1; return out;
  }
  return { mine, read, change, view, traders };
}
