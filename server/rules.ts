import { INS, STRAT, type AssetClass, type Limits, type Mode } from '../packages/core/index';
import type { World } from '../packages/admin/seed';
export type Control = { state?: string; mode?: string; limits?: Partial<Limits> };
export type Platform = Pick<World, 'latest' | 'flags' | 'firms' | 'registry' | 'models' | 'stops' | 'ceilings' | 'feeds' | 'cleared'>;
export type Firm = Pick<World, 'brand' | 'countries' | 'product' | 'offers' | 'policy' | 'firmStop' | 'connections' | 'disclosures'> & { controls: Record<string, Control> };
export interface Who { id: string; country: string; kyc: string; accepted: number }
export interface Scene { platform: Platform; firm: Firm; mine: string; linkLost: boolean }
/** Which row of the platform's market list an instrument belongs to. */
export function coverage(id: string): string { const i = INS[id]; if (i.region === 'India' || i.group === 'in') return 'Indian equities and derivatives'; return ({ Equities: 'US equities', Futures: 'US options and futures', Options: 'US options and futures', Forex: 'Forex, spot and CFDs', Crypto: 'Crypto perpetuals', Commodities: 'Metals and energy', Bonds: 'Government bonds' } as Record<AssetClass, string>)[i.asset]; }
export type App = 'web' | 'mobile';
/** Everything the platform and the firm switch on or off for traders, in one place. The server enforces it and the apps show it. */
export function features(s: Scene, u: Who) {
  const F = s.firm, P = s.platform, M = P.firms.find(f => f.id === s.mine)?.modules ?? {}, on = (module: string, option?: string) => M[module] !== false && (!option || F.product[option] !== false), flag = (id: string, m: Mode) => { const v = P.flags.find(f => f.id === id)?.on; return v === 'Everyone' || (v === 'Paper only' && m === 'paper'); }, row = F.countries.find(x => x.id === u.country);
  return {
    web: on('Trader web app'), mobile: on('Android and iOS apps'), backtest: on('Backtesting', 'Backtesting'), settings: F.product['Strategy settings'] !== false, ai: on('AI scoring', 'AI scoring'), options: on('Options', 'Buying options'), mobileLive: F.product['Mobile live trading'] !== false,
    automation: { full: !!F.product['Fully automated'], ask: !!F.product['Ask me first'], signals: !!F.product['Signals only'] }, askMobile: { paper: flag('ask-mobile', 'paper'), live: flag('ask-mobile', 'live') }, half: { paper: flag('half-size', 'paper'), live: flag('half-size', 'live') },
    markets: Object.fromEntries((['Equities', 'Futures', 'Options', 'Forex', 'Crypto', 'Commodities', 'Bonds'] as AssetClass[]).map(a => [a, a === 'Options' && !on('Options', 'Buying options') ? 'Off' : row?.[a] ?? 'Paper'])) as Record<AssetClass, string>,
  };
}
export type Features = ReturnType<typeof features>;
/** Why this app may only view, stop and close, or an empty string. Nobody is ever locked out of closing a position. */
export function viewOnly(s: Scene, f: Features, app: App, version: string): string { if (!f[app]) return `Your firm has switched off the ${app === 'web' ? 'web' : 'mobile'} app for new trades`; return app === 'mobile' && s.firm.brand.minVersion && Number(version.split('.')[0]) < Number(s.platform.latest.split('.')[0]) ? 'Update the app to start trades again' : ''; }
/** Every reason a new entry can be refused by people, not prices. Exits and protective stops never come here. */
export function refuse(s: Scene, u: Who, automation: string, sid: string, iid: string, mode: Mode): string {
  const P = s.platform, F = s.firm, i = INS[iid], c = F.controls[u.id] ?? {}, reg = P.registry.find(r => r.id === sid), offer = F.offers.find(o => o.id === sid), firm = P.firms.find(f => f.id === s.mine), place = F.countries.find(x => x.id === u.country)?.[i.asset] ?? 'Paper';
  if (c.state === 'Suspended') return 'Your account is suspended. Contact support.'; if (c.state === 'Exits only') return 'Your firm allows exits only on this account';
  if (firm?.state === 'Suspended') return 'Trading is paused for this firm'; if (s.linkLost) return 'The link to the platform is lost';
  if (F.firmStop.level > 0 && (F.firmStop.scope === 'Whole firm' || F.firmStop.scope === STRAT[sid].name)) return 'Your firm has stopped trading';
  for (const x of P.stops) if (x.state === 'Active' && (x.kind === 'Whole platform' || (x.kind === 'Firm' && x.target === firm?.name) || (x.kind === 'Strategy version' && reg && x.target === `${reg.name} ${reg.version}`) || (x.kind === 'Market' && x.target === coverage(iid)) || (x.kind === 'Venue' && mode === 'live' && F.connections.some(k => k.name === x.target)))) return `Stopped by operations: ${x.target}`;
  if (P.feeds.some(f => !f.on)) return 'The price feed is switched off'; if (reg?.stage === 'Retired') return 'This strategy is retired'; if (offer?.state === 'Paused') return 'Your firm has paused this strategy';
  if (place === 'Off' || place === 'Not allowed') return `${i.asset} is not available in ${u.country}`; if (i.asset === 'Options' && !features(s, u).options) return 'Options are switched off by your firm';
  if (!F.product[({ full: 'Fully automated', ask: 'Ask me first', signals: 'Signals only' } as Record<string, string>)[automation]]) return 'Your firm does not allow this kind of automation';
  return mode === 'live' ? notLive(s, u, sid, i.asset) : '';
}
/** What must be true before this person may trade this strategy live. */
export function notLive(s: Scene, u: Who, sid: string, asset?: AssetClass): string {
  const P = s.platform, F = s.firm, firm = P.firms.find(f => f.id === s.mine), offer = F.offers.find(o => o.id === sid), row = F.countries.find(x => x.id === u.country);
  if (firm?.state !== 'Live') return 'Your firm is not open for live trading yet'; if (P.registry.find(r => r.id === sid)?.stage !== 'Approved') return 'This strategy is not approved for live trading yet';
  if (offer?.state !== 'Active' || !offer.countries.includes(u.country)) return `Your firm does not offer this strategy in ${u.country}`; if (F.connections.every(k => !k.on)) return 'The broker connection is switched off by your firm';
  if (u.kyc !== 'verified') return 'Finish your identity check first'; if (u.accepted < F.disclosures[0].version) return 'Accept the latest risk disclosure first'; if (F.controls[u.id]?.mode !== 'Live') return 'Your firm must approve live access for your account first';
  if (asset ? row?.[asset] !== 'Live' : !STRAT[sid].markets.some(a => row?.[a] === 'Live')) return asset ? `${asset} is paper only in ${u.country}` : `No market for this strategy is live in ${u.country}`;
  return '';
}
export function ceilings(s: Scene, u: Who, asset?: string): Partial<Limits> & { maxAge?: number } {
  const own = s.firm.controls[u.id]?.limits ?? {}, d = s.firm.policy.defaults, top = s.firm.policy.ceilings, out: Record<string, number> = {};
  for (const k of Object.keys(top)) out[k] = k === 'ordersPerSec' ? top[k] : Math.min(top[k], (own as Record<string, number>)[k] ?? (['perDayPct', 'drawdownPct', 'grossX'].includes(k) ? d[k] : top[k]));
  const firm = s.platform.firms.find(f => f.id === s.mine); if (firm) out.perDayPct = Math.min(out.perDayPct, firm.ceilings.perDayPct);
  const c = asset ? s.platform.ceilings[asset] : undefined; if (c) { out.perTradePct = Math.min(out.perTradePct, c[0]); out.perDayPct = Math.min(out.perDayPct, c[1]); out.marketPct = Math.min(out.marketPct, (c[2] / out.grossX) * 100); return { ...out, maxAge: Math.max(5, c[5]) }; }
  return out;
}
