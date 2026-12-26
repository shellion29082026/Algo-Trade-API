import { ASSET_LIST, EVIDENCE, seed, type World } from './seed';
export const COUNTRIES = ['Australia', 'France', 'Germany', 'Ghana', 'India', 'Japan', 'Kenya', 'Nigeria', 'Singapore', 'South Africa', 'United Arab Emirates', 'United Kingdom', 'United States', 'Other'];
export const VERSION = '1.0';
/** What a new installation really starts with: no invented firms, traders, incidents or approvals. Nothing may trade live until people switch it on. */
export function clean(): { platform: Partial<World>; firm: Partial<World> } {
  const s = seed(), first = s.registry.filter(r => r.stage === 'Approved'), pend = ['Price data', 'Connector', 'Legal'];
  return {
    platform: {
      seq: 1, latest: VERSION, firms: [], invoices: [], temp: [], incidents: [], stops: [], recon: [], approvals: [], practised: {}, cleared: Object.fromEntries(COUNTRIES.map(c => [c, []])),
      registry: first.map(r => ({ ...r, version: '1.0', gate: 0, stage: 'Research', evidence: EVIDENCE.map((_, i) => i === 0 || i === 8), hash: 'Not recorded', author: 'vendor' })),
      models: [{ ...s.models[0], id: 'scorer', stage: 'Shadow', drift: 0, compared: 'Trained on invented prices only' }],
      coverage: s.coverage.map(c => ({ id: c.id, parts: c.parts.map((p, i) => (p === 'Missing' ? p : [0, 4, 6].includes(i) ? 'Pending' : p)) })), connectors: [{ id: 'Mock broker', kind: 'Simulator', markets: 'All markets, no real orders', ok: 6, of: 6, state: 'Healthy', signs: { Technical: true, Security: true, Legal: false, 'Operations guide': false } }],
      rules: s.rules.map(r => ({ ...r, state: 'Review' })), ceilings: s.ceilings, release: { version: VERSION, paused: false, stages: s.release.stages.map((x, i) => ({ name: x.name, firms: ['This installation', 'Pilot firms', 'First live firm', 'All approved firms'][i], state: i ? 'Planned' : 'Running' })) }, flags: s.flags.filter(f => ['ask-mobile', 'half-size', 'sell-opt'].includes(f.id)).map(f => ({ ...f, on: f.id === 'ask-mobile' ? 'Everyone' : 'Off' })),
      feeds: [{ id: 'Mock exchange', market: 'All markets', rate: 0, age: 0, bad: 0, backup: 'None', on: true }],
    },
    firm: {
      seq: 1, traders: [], tickets: [], approvals: [], policies: [], stopLog: [], stores: s.stores, brand: { ...s.brand, minVersion: false, languages: ['English'] }, published: { ...s.published, at: 0 }, product: s.product, charge: s.charge, firmStop: { level: 0, scope: '', at: 0, by: '', reason: '' },
      countries: COUNTRIES.map(id => ({ id, ...Object.fromEntries(ASSET_LIST.map(a => [a, id === 'United States' ? 'Not allowed' : 'Paper'])) })) as World['countries'], offers: s.offers.map(o => ({ ...o, version: '1.0', countries: [], state: 'Not offered', result: 'No data yet' })), policy: { ...s.policy, id: 'RP-1', since: 0 },
      connections: [{ id: 'mock', name: 'Mock broker', markets: 'All markets, no real orders', runs: 'This server', reply: 0, state: 'Healthy', keyChanged: 0, on: true }],
      disclosures: s.disclosures.filter(d => d.id !== 'risk-ae').map(d => ({ ...d, country: d.id === 'risk-in' || d.id === 'opt-in' ? 'All' : d.country, version: 1, state: 'Active', starts: 0, legal: false })),
    },
  };
}
/** Everything the server needs, with an empty value for each part of the world, so no screen ever meets a missing one. */
export function startData() { const c = clean(), s = seed() as unknown as Record<string, unknown>, blank = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Array.isArray(v) ? [] : v && typeof v === 'object' ? {} : typeof v === 'number' ? 0 : null])); return { blank, ...c }; }
