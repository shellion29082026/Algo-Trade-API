import { Engine, FIRM_LIMITS, INS, INSTRUMENTS, MockBroker, STRAT, STRATEGIES, type Mode, type Params, type StrategyMode, type TradingConfig } from '../packages/core/index';
import { features, notLive, viewOnly, type App, type Scene, type Who } from './rules';
export interface Ctx { app: App; version: string; e: Engine; who: Who; scene: Scene; proof: (needs: string) => boolean; setupDone: () => boolean; finishSetup: () => void; room: (sid: string) => string }
export class Refused extends Error {}
const no = (m: string): never => { throw new Refused(m); }, need = (ok: unknown, m = 'That request was not understood.') => { if (!ok) no(m); };
const list = <T extends string>(v: unknown, from: readonly T[], min = 0): T[] => { need(Array.isArray(v) && v.length >= min && new Set(v).size === v.length && v.every(x => from.includes(x))); return v as T[]; };
const num = (v: unknown, lo: number, hi: number, name: string): number => { need(typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi, `${name} must be between ${lo.toLocaleString('en-IN')} and ${hi.toLocaleString('en-IN')}.`); return v as number; };
const strat = (v: unknown) => { need(typeof v === 'string' && Object.hasOwn(STRAT, v)); return STRAT[v as string]; };
export const ASSETS = ['Equities', 'Futures', 'Options', 'Forex', 'Crypto', 'Commodities', 'Bonds'] as const;
export const LIMIT_NAMES = ['perTradePct', 'perDayPct', 'drawdownPct', 'grossX', 'marketPct', 'maxOpen', 'ordersPerSec'] as const;
/** Rebuilds the setup from known fields only, so nothing unexpected from a browser is ever stored. */
export function cleanConfig(v: any, old: TradingConfig): TradingConfig {
  need(v && typeof v === 'object'); const methods = list(v.methods, ['Statistical', 'Technical', 'AI'] as const, 1), one = <T,>(x: T, a: readonly T[]) => { need(a.includes(x)); return x; };
  return { version: old.version, savedAt: old.savedAt, markets: list(v.markets, ASSETS, 1), styles: list(v.styles, ['Intraday', 'Swing', 'Positional', 'Multi-timeframe'], 1), capital: num(v.capital, 10000, 1e10, 'Capital'), reservePct: num(v.reservePct, 0, 90, 'Unused capital'), methods, minAgree: Math.round(num(v.minAgree, 1, 3, 'Methods agreeing')), minScore: num(v.minScore, 0, 1, 'AI score'), onDisagree: one(v.onDisagree, ['abstain', 'half'] as const), automation: one(v.automation, ['full', 'ask', 'signals'] as const), limits: Object.fromEntries(LIMIT_NAMES.map(k => [k, num(v.limits?.[k], 0.01, FIRM_LIMITS[k], 'Each limit')])) as unknown as TradingConfig['limits'], overnight: !!v.overnight, skipEvents: !!v.skipEvents, useAI: !!v.useAI };
}
const looser = (a: TradingConfig, b: TradingConfig) => b.capital > a.capital || LIMIT_NAMES.some(k => b.limits[k] > a.limits[k]);
/** Every action a trader's app can ask for. The server checks each one again. Stopping and closing are always allowed. */
export const COMMANDS: Record<string, (c: Ctx, a: any[]) => unknown> = {
  stop: ({ e }, [lv]) => { need([1, 2, 3].includes(lv)); if (e.control.level && lv < e.control.level) no('A stronger stop is already active.'); e.stop(lv, ['', 'Pause new entries', 'Pause and cancel waiting orders', 'Pause, cancel and close positions'][lv]); },
  resume: ({ e, proof }) => { need(proof('resume'), 'Confirm with the code from your email first.'); e.resume(); },
  closePosition: ({ e }, [id, m]) => { need(Object.hasOwn(INS, id) && ['paper', 'live'].includes(m)); return e.closePosition(id, m as Mode); },
  approve: ({ e, app, scene, who }, [id]) => { const a = e.approvals.find(x => x.id === id), f = features(scene, who); if (a && app === 'mobile') { if (!f.askMobile[a.mode]) no('Approving ideas on the phone is switched off. Use the web app.'); if (a.mode === 'live' && !f.mobileLive) no('Your firm allows live trading only in the web app.'); } return e.approve(String(id)); }, skip: ({ e }, [id]) => e.skip(String(id)), markRead: ({ e }) => e.markRead(),
  setAccounts: ({ e }, [off]) => e.setAccounts(list(off, [...new Set(INSTRUMENTS.map(i => i.account))])),
  setMode: ({ e, who, scene, proof, room, app }, [id, m]) => {
    const s = strat(id), st = e.strategies[s.id]; need(['off', 'paper', 'live', 'paused'].includes(m)); if (m === st.mode) return; if (m === 'paused') need(['paper', 'live'].includes(st.mode), 'This strategy is not running.');
    if (scene.firm.controls[who.id]?.state === 'Suspended' && ['paper', 'live'].includes(m)) no('Your account is suspended. Contact support.');
    if (m === 'live' && app === 'mobile' && !features(scene, who).mobileLive) no('Your firm allows live trading only in the web app.');
    if (m === 'live') { const why = notLive(scene, who, s.id) || room(s.id); if (why) no(`${why}.`); if (!(st.mode === 'paused' && st.was === 'live')) { const miss = e.readiness(s.id).find(r => !r.ok); if (miss) no(`Not ready for live: ${miss.label.toLowerCase()}, now ${miss.value}.`); need(proof('live'), 'Confirm with the code from your email first.'); } }
    e.setMode(s.id, m as StrategyMode);
  },
  saveParams: ({ e, scene, who }, [id, p]) => { const s = strat(id), out: Params = {}; need(features(scene, who).settings, 'Your firm does not allow changes to strategy settings.'); for (const x of s.params) out[x.key] = num(p?.[x.key], x.min, x.max, x.label); return e.saveParams(s.id, out); },
  saveConfig: ({ e, proof, setupDone, finishSetup, scene, who }, [v]) => { const c = cleanConfig(v, e.config), f = features(scene, who); if (setupDone() && looser(e.config, c)) need(proof('raise'), 'Confirm with the code from your email first.'); const shut = c.markets.find(a => ['Off', 'Not allowed'].includes(f.markets[a]) && !e.config.markets.includes(a)); if (shut) no(`${shut} is not available in ${who.country}.`); if (!f.automation[c.automation] && c.automation !== e.config.automation) no('Your firm does not allow this kind of automation.'); if (c.onDisagree === 'half' && !f.half.paper && !f.half.live) c.onDisagree = 'abstain'; if (!f.ai && c.useAI) { c.useAI = false; if (c.methods.length > 1) c.methods = c.methods.filter(x => x !== 'AI'); } e.saveConfig(c); finishSetup(); },
  /** Works only while the mock broker is in use. */
  fault: ({ e }, [k, v]) => { const f = e.broker instanceof MockBroker ? e.broker.faults : no('There is no simulator on a real broker.'); if (k === 'offline' || k === 'slow') f[k as 'offline'] = v === true; else if (['loseNext', 'partialNext', 'rejectNext'].includes(k)) f[k as 'loseNext'] = Math.min(5, f[k as 'loseNext'] + 1); else no('Unknown test.'); },
};
/** Still possible when an app may only view: stop, pause, skip, close and read. */
export const ALWAYS = (name: string, args: unknown[]) => ['stop', 'closePosition', 'skip', 'markRead'].includes(name) || (name === 'setMode' && ['off', 'paused'].includes(String(args[1])));
export const blockedFor = (c: Ctx) => viewOnly(c.scene, features(c.scene, c.who), c.app, c.version);
export const STRATEGY_IDS = STRATEGIES.map(s => s.id);
