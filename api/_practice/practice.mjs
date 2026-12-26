import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
var INSTRUMENTS = [
	[
		"NIFTYF",
		"NIFTY 50 Jan FUT",
		"Futures",
		"India",
		"India",
		25940,
		1,
		65,
		.5,
		"INR",
		7e-4,
		.6,
		.8,
		.13,
		"in"
	],
	[
		"BANKF",
		"BANKNIFTY Jan FUT",
		"Futures",
		"India",
		"India",
		59410,
		1,
		30,
		1,
		"INR",
		9e-4,
		.7,
		.8,
		.14,
		"in"
	],
	[
		"ESF",
		"US 500 Mar FUT",
		"Futures",
		"US",
		"Global",
		6840,
		2,
		5,
		.25,
		"USD",
		6e-4,
		.5,
		.4,
		.08,
		"us"
	],
	[
		"RELIANCE",
		"RELIANCE",
		"Equities",
		"India",
		"India",
		1558,
		2,
		1,
		.05,
		"INR",
		.0011,
		1.2,
		1.5,
		.25,
		"in"
	],
	[
		"TCS",
		"TCS",
		"Equities",
		"India",
		"India",
		3240,
		2,
		1,
		.05,
		"INR",
		.001,
		1.2,
		1.5,
		.25,
		"in"
	],
	[
		"INFY",
		"INFY",
		"Equities",
		"India",
		"India",
		1602,
		2,
		1,
		.05,
		"INR",
		.0011,
		1.2,
		1.5,
		.25,
		"in"
	],
	[
		"AAPL",
		"AAPL",
		"Equities",
		"US",
		"Global",
		274,
		2,
		1,
		.01,
		"USD",
		.001,
		.8,
		1,
		.5,
		"us"
	],
	[
		"NIFTYCE",
		"NIFTY 26000 call",
		"Options",
		"India",
		"India",
		430,
		1,
		65,
		.05,
		"INR",
		.012,
		12,
		6,
		1,
		"in"
	],
	[
		"EURUSD",
		"EUR/USD",
		"Forex",
		"Global",
		"Global",
		1.168,
		5,
		1e3,
		1e-5,
		"USD",
		35e-5,
		.7,
		.3,
		.033,
		"usd"
	],
	[
		"GBPUSD",
		"GBP/USD",
		"Forex",
		"Global",
		"Global",
		1.339,
		5,
		1e3,
		1e-5,
		"USD",
		4e-4,
		.8,
		.3,
		.033,
		"usd"
	],
	[
		"USDJPY",
		"USD/JPY",
		"Forex",
		"Global",
		"Global",
		156.2,
		3,
		1e3,
		.001,
		"JPY",
		4e-4,
		.8,
		.3,
		.033,
		"jpy"
	],
	[
		"BTC",
		"BTC/USDT perpetual",
		"Crypto",
		"Global",
		"Digital",
		88400,
		1,
		.001,
		.1,
		"USD",
		.0018,
		1,
		4,
		.2,
		"coin"
	],
	[
		"ETH",
		"ETH/USDT perpetual",
		"Crypto",
		"Global",
		"Digital",
		2960,
		2,
		.01,
		.01,
		"USD",
		.0023,
		1.2,
		4,
		.2,
		"coin"
	],
	[
		"GOLD",
		"Gold Feb FUT",
		"Commodities",
		"India",
		"Global",
		138200,
		0,
		1,
		1,
		"INR",
		7e-4,
		1,
		1.2,
		.1,
		"metal"
	],
	[
		"CRUDE",
		"Crude oil Jan FUT",
		"Commodities",
		"India",
		"Global",
		5284,
		0,
		10,
		1,
		"INR",
		.0014,
		2,
		1.2,
		.2,
		"oil"
	],
	[
		"US10Y",
		"US 10-year note FUT",
		"Bonds",
		"US",
		"Bonds",
		112.4,
		3,
		10,
		.015,
		"USD",
		3e-4,
		1,
		.3,
		.03,
		"rate"
	]
].map(([id, name, asset, region, account, price, decimals, lot, tick, currency, vol, spreadBps, feeBps, margin, group]) => ({
	id,
	name,
	asset,
	region,
	account,
	price,
	decimals,
	lot,
	tick,
	currency,
	vol,
	spreadBps,
	feeBps,
	margin,
	group
}));
var INS = Object.fromEntries(INSTRUMENTS.map((i) => [i.id, i]));
/** Fixed sample rates to INR. Replace with the live feed's own FX rates. */
var FX = {
	INR: 1,
	USD: 90,
	JPY: .577,
	EUR: 105
};
var RELATED = {
	TCS: "INFY",
	INFY: "TCS",
	RELIANCE: "NIFTYF",
	AAPL: "ESF",
	ETH: "BTC",
	GBPUSD: "EURUSD",
	EURUSD: "GBPUSD",
	BANKF: "NIFTYF"
};
var inr = (id, qty, price) => qty * price * FX[INS[id].currency];
var floorLot = (id, q) => {
	const l = INS[id].lot;
	return Math.max(0, Number((Math.floor(q / l + 1e-9) * l).toFixed(6)));
};
var roundTick = (id, p) => {
	const i = INS[id];
	return Number((Math.round(p / i.tick) * i.tick).toFixed(i.decimals));
};
// packages/core/indicators.ts
/** Every function reads only the candles passed in, so nothing here can see the future. */
var mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
var stdev = (a) => {
	const m = mean(a);
	return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};
var closes = (c, n = c.length) => c.slice(-n).map((x) => x.c);
var sma = (c, n) => mean(closes(c, n));
var highest = (c, n) => Math.max(...c.slice(-n - 1, -1).map((x) => x.h));
var lowest = (c, n) => Math.min(...c.slice(-n - 1, -1).map((x) => x.l));
var atr = (c, n) => {
	const s = c.slice(-n - 1);
	let t = 0;
	for (let i = 1; i < s.length; i++) t += Math.max(s[i].h - s[i].l, Math.abs(s[i].h - s[i - 1].c), Math.abs(s[i].l - s[i - 1].c));
	return t / Math.max(1, s.length - 1);
};
var zscore = (v) => {
	const s = stdev(v);
	return s ? (v[v.length - 1] - mean(v)) / s : 0;
};
var volumeRatio = (c, n = 20) => c[c.length - 1].v / (mean(c.slice(-n - 1, -1).map((x) => x.v)) || 1);
var rsi = (c, n = 14) => {
	const s = closes(c, n + 1);
	let u = 0, d = 0;
	for (let i = 1; i < s.length; i++) {
		const k = s[i] - s[i - 1];
		if (k > 0) u += k;
		else d -= k;
	}
	return u + d ? 100 * u / (u + d) : 50;
};
// packages/core/options.ts
var cdf = (x) => {
	const t = 1 / (1 + .2316419 * Math.abs(x));
	const p = .3989423 * Math.exp(-x * x / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
	return x > 0 ? 1 - p : p;
};
/** Black-Scholes price and Greeks. Years, yearly volatility, no dividends. */
function blackScholes(spot, strike, years, vol, call, rate = .065) {
	const q = vol * Math.sqrt(years), d1 = (Math.log(spot / strike) + (rate + vol * vol / 2) * years) / q, d2 = d1 - q, df = Math.exp(-rate * years), pdf = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);
	return {
		price: call ? spot * cdf(d1) - strike * df * cdf(d2) : strike * df * cdf(-d2) - spot * cdf(-d1),
		delta: call ? cdf(d1) : cdf(d1) - 1,
		gamma: pdf / (spot * q),
		vega: spot * pdf * Math.sqrt(years) / 100,
		theta: (-(spot * pdf * vol) / (2 * Math.sqrt(years)) - (call ? 1 : -1) * rate * strike * df * cdf(call ? d2 : -d2)) / 365
	};
}
// packages/core/rng.ts
/** Small seeded generator. The state is one number, so a simulation can be saved and resumed. */
var Rng = class {
	s;
	constructor(s) {
		this.s = s;
	}
	next() {
		this.s = this.s + 0x6d2b79f5 | 0;
		let t = Math.imul(this.s ^ this.s >>> 15, 1 | this.s);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	}
	gauss() {
		const u = 1 - this.next(), v = this.next();
		return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
	}
	chance(p) {
		return this.next() < p;
	}
	int(n) {
		return Math.floor(this.next() * n);
	}
}, 
// packages/core/mockExchange.ts
BAR = 3e5, TICK = 6e4;
var GROUPS = [...new Set(INSTRUMENTS.map((i) => i.group))];
var CALL_YEARS = 34 / 365;
/** Invented prices for building, testing and demos. Profit made here proves nothing about real markets. */
var MockExchange = class {
	label = "Mock exchange";
	simulated = true;
	t;
	rng;
	sims = {};
	constructor(end, seed = 7, bars = 320) {
		this.rng = new Rng(seed);
		this.t = Math.floor(end / BAR) * BAR - bars * BAR;
		for (const i of INSTRUMENTS) this.sims[i.id] = {
			price: i.price,
			anchor: i.price,
			regime: "Sideways",
			drift: 0,
			bar: this.open(i.price),
			candles: [],
			staleUntil: 0,
			quoteAt: this.t
		};
		for (let k = 0; k < bars * 5; k++) this.step();
	}
	open(p) {
		return {
			t: this.t,
			o: p,
			h: p,
			l: p,
			c: p,
			v: 0
		};
	}
	now() {
		return this.t;
	}
	/** One simulated minute. Returns true when a 5-minute candle has just closed. */
	step() {
		const r = this.rng, g = {};
		for (const k of GROUPS) g[k] = r.gauss();
		const hour = new Date(this.t).getUTCHours(), busy = hour >= 3 && hour <= 17 ? 1.15 : .75;
		for (const i of INSTRUMENTS) {
			if (i.id === "NIFTYCE") continue;
			const s = this.sims[i.id];
			if (r.chance(1 / 700)) {
				const x = r.next();
				s.regime = x < .42 ? "Trending" : x < .9 ? "Sideways" : "Stressed";
				s.drift = (r.chance(.5) ? 1 : -1) * (.035 + r.next() * .05);
				s.anchor = s.price;
			}
			const v = i.vol / Math.sqrt(5) * busy * (s.regime === "Stressed" ? 2.3 : 1), pull = s.regime === "Sideways" ? .01 * (s.anchor - s.price) / s.price : 0, home = 6e-5 * (i.price - s.price) / s.price;
			const move = v * (.6 * g[i.group] + .8 * r.gauss()) + (s.regime === "Trending" ? v * s.drift : 0) + pull + home;
			this.put(i.id, s.price * (1 + move), Math.abs(move) / v);
		}
		const spot = this.sims.NIFTYF.price, iv = this.sims.NIFTYF.regime === "Stressed" ? .17 : .125;
		this.put("NIFTYCE", Math.max(1, blackScholes(spot, 26e3, CALL_YEARS, iv, true).price), 1);
		this.t += TICK;
		if (this.t % 3e5) return false;
		for (const i of INSTRUMENTS) {
			const s = this.sims[i.id];
			s.candles.push(s.bar);
			if (s.candles.length > 700) s.candles.shift();
			s.bar = this.open(s.price);
		}
		return true;
	}
	put(id, p, size) {
		const s = this.sims[id], i = INS[id];
		s.price = Number(p.toFixed(i.decimals + 1));
		s.bar.c = s.price;
		s.bar.h = Math.max(s.bar.h, s.price);
		s.bar.l = Math.min(s.bar.l, s.price);
		s.bar.v += Math.round(200 * (.4 + this.rng.next() + size * .8));
		if (this.t >= s.staleUntil) s.quoteAt = this.t;
	}
	candles(id, limit = 700) {
		return this.sims[id].candles.slice(-limit);
	}
	forming(id) {
		return this.sims[id].bar;
	}
	regime(id) {
		return this.sims[id === "NIFTYCE" ? "NIFTYF" : id].regime;
	}
	quote(id) {
		const i = INS[id], s = this.sims[id], wide = this.regime(id) === "Stressed" ? 2.5 : 1, h = s.price * i.spreadBps * wide / 2e4;
		return {
			id,
			t: s.quoteAt,
			last: s.price,
			bid: s.price - h,
			ask: s.price + h,
			age: Math.max(0, (this.t - TICK - s.quoteAt) / 1e3)
		};
	}
	/** For screens that follow a server: what changed since the last message, and how to apply it. */
	pulse() {
		return {
			t: this.t,
			q: Object.fromEntries(Object.entries(this.sims).map(([k, s]) => [k, [
				s.price,
				s.bar.t,
				s.bar.o,
				s.bar.h,
				s.bar.l,
				s.bar.c,
				s.bar.v,
				s.quoteAt,
				s.regime
			]]))
		};
	}
	follow(p) {
		this.t = p.t;
		for (const [k, c] of Object.entries(p.closed ?? {})) for (const x of c) {
			const a = this.sims[k].candles;
			if (!a.length || a[a.length - 1].t < x[0]) a.push({
				t: x[0],
				o: x[1],
				h: x[2],
				l: x[3],
				c: x[4],
				v: x[5]
			});
			if (a.length > 700) a.shift();
		}
		for (const [k, v] of Object.entries(p.q)) {
			const s = this.sims[k];
			if (!s) continue;
			s.price = v[0];
			s.bar = {
				t: v[1],
				o: v[2],
				h: v[3],
				l: v[4],
				c: v[5],
				v: v[6]
			};
			s.quoteAt = v[7];
			s.regime = v[8];
		}
	}
	/** Test controls. */
	shock(id, pct) {
		for (const k of id === "all" ? Object.keys(this.sims) : [id]) if (k !== "NIFTYCE") {
			this.put(k, this.sims[k].price * (1 + pct / 100), 6);
			this.sims[k].anchor = this.sims[k].price;
		}
	}
	freeze(id, minutes) {
		for (const k of id === "all" ? Object.keys(this.sims) : [id]) this.sims[k].staleUntil = this.t + minutes * TICK;
	}
	save() {
		return {
			t: this.t,
			s: this.rng.s,
			sims: Object.fromEntries(Object.entries(this.sims).map(([k, v]) => [k, {
				...v,
				candles: v.candles.slice(-320).map((c) => [
					c.t,
					c.o,
					c.h,
					c.l,
					c.c,
					c.v
				])
			}]))
		};
	}
	load(d) {
		this.t = d.t;
		this.rng = new Rng(d.s);
		for (const k of Object.keys(this.sims)) if (d.sims[k]) this.sims[k] = {
			...d.sims[k],
			candles: d.sims[k].candles.map((c) => ({
				t: c[0],
				o: c[1],
				h: c[2],
				l: c[3],
				c: c[4],
				v: c[5]
			}))
		};
	}
};
// packages/core/mockBroker.ts
/** Pretend broker. Resting stops live here, so they still work while the platform is paused or disconnected. */
var MockBroker = class {
	md;
	rng;
	label = "Mock broker";
	simulated = true;
	book = {};
	queue = [];
	active = /* @__PURE__ */ new Set();
	n = 1e3;
	ticks = 0;
	duplicatesBlocked = 0;
	faults = {
		rejectNext: 0,
		loseNext: 0,
		partialNext: 0,
		offline: false,
		slow: false
	};
	fn = () => {};
	constructor(md, rng = new Rng(99)) {
		this.md = md;
		this.rng = rng;
	}
	onEvent(fn) {
		this.fn = fn;
	}
	online() {
		return !this.faults.offline;
	}
	emit(e) {
		this.queue.push(e);
	}
	submit(o) {
		if (this.book[o.clientId]) {
			this.duplicatesBlocked++;
			return;
		}
		const f = this.faults, h = {
			o: { ...o },
			brokerId: `MB-${++this.n}`,
			state: "Sent",
			filled: 0,
			avg: 0,
			fee: 0,
			due: this.ticks + (f.slow ? 3 : 0),
			silent: false
		};
		if (f.rejectNext > 0 && o.purpose === "entry") {
			f.rejectNext--;
			h.state = "Rejected";
			this.book[o.clientId] = h;
			this.emit({
				kind: "rejected",
				clientId: o.clientId,
				reason: "Broker: margin check failed (simulated)",
				t: this.md.now()
			});
			return;
		}
		if (f.loseNext > 0 && o.purpose === "entry") {
			f.loseNext--;
			h.silent = true;
		}
		this.book[o.clientId] = h;
		this.active.add(o.clientId);
		if (o.type === "Stop") h.state = "Waiting";
		if (!h.silent) this.emit({
			kind: "accepted",
			clientId: o.clientId,
			brokerId: h.brokerId,
			t: this.md.now()
		});
	}
	cancel(id) {
		const h = this.book[id];
		if (h && [
			"Sent",
			"Waiting",
			"Partial"
		].includes(h.state)) {
			h.state = "Cancelled";
			this.emit({
				kind: "cancelled",
				clientId: id,
				t: this.md.now()
			});
		}
	}
	modify(id, c) {
		const h = this.book[id];
		if (h && h.state === "Waiting") {
			if (c.price != null) h.o.price = c.price;
			if (c.qty != null) h.o.qty = c.qty;
		}
	}
	query(id) {
		const h = this.book[id];
		if (h) h.silent = false;
		this.emit({
			kind: "status",
			clientId: id,
			found: !!h,
			filled: h?.filled ?? 0,
			avg: h?.avg ?? 0,
			fee: h?.fee ?? 0,
			state: h?.state ?? "Rejected",
			t: this.md.now()
		});
	}
	/** Runs once for every simulated minute. */
	step() {
		this.ticks++;
		for (const id of this.active) {
			const h = this.book[id];
			if (![
				"Sent",
				"Waiting",
				"Partial"
			].includes(h.state)) {
				this.active.delete(id);
				continue;
			}
			if (this.ticks <= h.due) continue;
			const q = this.md.quote(h.o.instrument), i = INS[h.o.instrument], buy = h.o.side === "Buy";
			if (h.o.type === "Stop" && (buy ? q.last < h.o.price : q.last > h.o.price)) continue;
			if (h.o.type === "Limit" && (buy ? q.ask > h.o.price : q.bid < h.o.price)) {
				h.state = "Waiting";
				continue;
			}
			const left = h.o.qty - h.filled;
			let qty = left;
			if (this.faults.partialNext > 0 && h.o.purpose === "entry" && !h.filled && left >= i.lot * 2) {
				this.faults.partialNext--;
				qty = Math.floor(left / i.lot / 2) * i.lot;
				h.due = this.ticks + 2;
			}
			const slip = q.last * (i.spreadBps / 1e4) * this.rng.next() * .5, price = roundTick(i.id, buy ? q.ask + slip : q.bid - slip), fee = inr(i.id, qty, price) * i.feeBps / 1e4;
			h.avg = (h.avg * h.filled + price * qty) / (h.filled + qty);
			h.filled = Number((h.filled + qty).toFixed(6));
			h.fee += fee;
			h.state = h.filled >= h.o.qty - 1e-9 ? "Filled" : "Partial";
			if (!h.silent) this.emit({
				kind: "fill",
				clientId: h.o.clientId,
				qty,
				price,
				fee,
				t: this.md.now()
			});
		}
		this.flush();
	}
	/** Nothing reaches the platform while the connection is down. It all arrives on reconnect. */
	flush() {
		if (this.faults.offline) return;
		while (this.queue.length) this.fn(this.queue.shift());
	}
	save() {
		const keep = Object.entries(this.book).slice(-250).concat(Object.entries(this.book).filter(([, h]) => h.state === "Waiting"));
		return {
			book: Object.fromEntries(keep),
			queue: this.queue,
			n: this.n,
			ticks: this.ticks,
			dup: this.duplicatesBlocked,
			s: this.rng.s,
			faults: this.faults
		};
	}
	load(d) {
		this.book = d.book;
		this.active = new Set(Object.keys(this.book));
		this.queue = d.queue;
		this.n = d.n;
		this.ticks = d.ticks;
		this.duplicatesBlocked = d.dup;
		this.rng = new Rng(d.s);
		this.faults = d.faults;
	}
};
// packages/core/strategies.ts
var P = (key, label, unit, min, max, step, def) => ({
	key,
	label,
	unit,
	min,
	max,
	step,
	def
});
var STOP = P("stop", "Stop distance", "× average range", 1, 5, .1, 2.5), HOLD = P("hold", "Longest holding", "candles", 12, 600, 12, 240);
var f = (n, d = 2) => n.toFixed(d);
var trend = (c) => {
	const a = sma(c, 60), b = sma(c, 240);
	return {
		a,
		b,
		up: a > b,
		gap: (a - b) / (atr(c, 48) || 1)
	};
};
var ratioZ = (c, r, n) => {
	if (!r || r.length < n || c.length < n) return 0;
	const a = closes(c, n), b = closes(r, n);
	return zscore(a.map((x, i) => x / b[i]));
};
var STRATEGIES = [
	{
		id: "trend-breakout",
		name: "Trend breakout",
		version: "1.0",
		family: "Trend",
		short: "Buys when price leaves a range on strong volume. Sells short in a falling trend.",
		markets: [
			"Futures",
			"Equities",
			"Commodities",
			"Crypto",
			"Options"
		],
		styles: [
			"Intraday",
			"Swing",
			"Multi-timeframe"
		],
		weak: "Markets move sideways",
		rules: [
			["Enter", "The longer trend is up. A candle closes above the highest price of the last {look} candles. Volume is at least {vol}× normal. The reverse for short trades."],
			["Size", "Set by the loss-per-trade limit, then reduced for exposure, margin and lot size."],
			["Stop", "{stop}× the average candle range from entry. It follows price and never moves back."],
			["Exit", "The stop is hit, the longer trend turns, or {hold} candles pass."],
			["Stay out", "Wide spread, old data, a major event nearby, or methods disagree."]
		],
		params: [
			P("look", "Breakout look-back", "candles", 10, 60, 1, 20),
			P("vol", "Volume needed", "× normal", 1, 3, .1, 1.2),
			STOP,
			HOLD
		],
		evaluate(c, p) {
			const t = trend(c), last = c[c.length - 1].c, hi = highest(c, p.look), lo = lowest(c, p.look), v = volumeRatio(c), a = atr(c, 48), side = last > hi && t.up ? "Buy" : last < lo && !t.up ? "Sell" : null;
			const reasons = [
				{
					label: "Longer trend",
					value: t.up ? "Up" : "Down",
					ok: true
				},
				{
					label: `Close beyond ${p.look}-candle range`,
					value: last > hi ? "Above high" : last < lo ? "Below low" : "Inside",
					needed: "Outside, with trend",
					ok: !!side
				},
				{
					label: "Volume",
					value: `${f(v)}×`,
					needed: `${p.vol}×`,
					ok: v >= p.vol
				}
			];
			if (!side || v < p.vol) return { reasons };
			return {
				reasons,
				setup: {
					side,
					stopDist: p.stop * a,
					technical: true,
					statistical: Math.abs(t.gap) > .6,
					reasons,
					summary: `${side === "Buy" ? "Broke above" : "Fell below"} the ${p.look}-candle range on ${f(v, 1)}× volume`
				}
			};
		},
		exit(c, side, bars, p) {
			const t = trend(c);
			if (bars >= p.hold) return "Longest holding time reached";
			return side === "Buy" !== t.up && bars > 12 ? "Longer trend turned" : null;
		}
	},
	{
		id: "range-return",
		name: "Range return",
		version: "1.0",
		family: "Range",
		short: "Trades back to average after an unusual move.",
		markets: [
			"Forex",
			"Commodities",
			"Bonds",
			"Equities"
		],
		styles: ["Intraday", "Swing"],
		weak: "A strong trend starts",
		rules: [
			["Enter", "Price is {z} standard deviations from its {look}-candle average while the longer trend is weak."],
			["Size", "Set by the loss-per-trade limit, then reduced for exposure, margin and lot size."],
			["Stop", "{stop}× the average candle range from entry."],
			["Exit", "Price returns to its average, the stop is hit, or {hold} candles pass."],
			["Stay out", "A strong trend is running, spread is wide, or methods disagree."]
		],
		params: [
			P("look", "Average length", "candles", 20, 120, 1, 48),
			P("z", "Unusual move", "deviations", 1.5, 3.5, .1, 2.2),
			STOP,
			{
				...HOLD,
				def: 96
			}
		],
		evaluate(c, p) {
			const z = zscore(closes(c, p.look)), t = trend(c), flat = Math.abs(t.gap) < 3, r = rsi(c), side = z < 0 ? "Buy" : "Sell";
			const reasons = [
				{
					label: "Distance from average",
					value: `${f(z)} deviations`,
					needed: `${p.z} either way`,
					ok: Math.abs(z) >= p.z
				},
				{
					label: "Longer trend",
					value: flat ? "Weak" : "Strong",
					needed: "Weak",
					ok: flat
				},
				{
					label: "Momentum index",
					value: f(r, 0),
					needed: "Below 35 or above 65",
					ok: r < 35 || r > 65
				}
			];
			if (Math.abs(z) < p.z || !flat) return { reasons };
			return {
				reasons,
				setup: {
					side,
					stopDist: p.stop * atr(c, 48),
					technical: side === "Buy" ? r < 35 : r > 65,
					statistical: true,
					reasons,
					summary: `Price is ${f(Math.abs(z), 1)} deviations ${z < 0 ? "below" : "above"} average in a flat market`
				}
			};
		},
		exit(c, side, bars, p) {
			const z = zscore(closes(c, p.look));
			if (bars >= p.hold) return "Longest holding time reached";
			return (side === "Buy" ? z >= 0 : z <= 0) ? "Price returned to average" : null;
		}
	},
	{
		id: "session-momentum",
		name: "Session momentum",
		version: "1.0",
		family: "Trend",
		short: "Follows a fresh change of direction that agrees with the longer trend.",
		markets: [
			"Forex",
			"Equities",
			"Futures",
			"Bonds"
		],
		styles: ["Intraday", "Multi-timeframe"],
		weak: "News reverses price",
		rules: [
			["Enter", "The {fast}-candle average crosses the {slow}-candle average in the direction of the longer trend."],
			["Size", "Set by the loss-per-trade limit, then reduced for exposure, margin and lot size."],
			["Stop", "{stop}× the average candle range from entry, following price."],
			["Exit", "The averages cross back, the stop is hit, or {hold} candles pass."],
			["Stay out", "Wide spread, a major event nearby, or methods disagree."]
		],
		params: [
			P("fast", "Fast average", "candles", 5, 30, 1, 12),
			P("slow", "Slow average", "candles", 30, 120, 1, 48),
			STOP,
			{
				...HOLD,
				def: 144
			}
		],
		evaluate(c, p) {
			const a = sma(c, p.fast), b = sma(c, p.slow), prev = c.slice(0, -1), a0 = sma(prev, p.fast), b0 = sma(prev, p.slow), t = trend(c), up = a > b && a0 <= b0, dn = a < b && a0 >= b0, side = up && t.up ? "Buy" : dn && !t.up ? "Sell" : null, r = rsi(c);
			const reasons = [
				{
					label: "Averages",
					value: up ? "Crossed up" : dn ? "Crossed down" : "No cross",
					needed: "A fresh cross",
					ok: up || dn
				},
				{
					label: "Longer trend",
					value: t.up ? "Up" : "Down",
					needed: "Same direction",
					ok: !!side
				},
				{
					label: "Momentum index",
					value: f(r, 0),
					ok: true
				}
			];
			if (!side) return { reasons };
			return {
				reasons,
				setup: {
					side,
					stopDist: p.stop * atr(c, 48),
					technical: true,
					statistical: side === "Buy" ? r > 50 && r < 75 : r < 50 && r > 25,
					reasons,
					summary: `Momentum turned ${side === "Buy" ? "up" : "down"} with the longer trend`
				}
			};
		},
		exit(c, side, bars, p) {
			if (bars >= p.hold) return "Longest holding time reached";
			return bars > 6 && (side === "Buy" ? sma(c, p.fast) < sma(c, p.slow) : sma(c, p.fast) > sma(c, p.slow)) ? "Momentum turned back" : null;
		}
	},
	{
		id: "volatility-fade",
		name: "Volatility fade",
		version: "1.0",
		family: "Volatility",
		short: "Trades when a sudden volatility jump starts to settle.",
		markets: [
			"Crypto",
			"Futures",
			"Commodities"
		],
		styles: ["Intraday"],
		weak: "Shocks continue",
		rules: [
			["Enter", "Recent movement is {jump}× normal, price is stretched, and the last candle turns back."],
			["Size", "Set by the loss-per-trade limit, then reduced for exposure, margin and lot size."],
			["Stop", "{stop}× the average candle range from entry."],
			["Exit", "Price returns to its 24-candle average, the stop is hit, or {hold} candles pass."],
			["Stay out", "Movement is normal, spread is wide, or methods disagree."]
		],
		params: [
			P("jump", "Movement needed", "× normal", 1.2, 3, .1, 1.4),
			{
				...STOP,
				def: 3
			},
			{
				...HOLD,
				def: 72
			}
		],
		evaluate(c, p) {
			const k = atr(c, 12) / (atr(c, 144) || 1), z = zscore(closes(c, 24)), l = c[c.length - 1], turn = z > 0 ? l.c < l.o : l.c > l.o, side = z > 0 ? "Sell" : "Buy";
			const reasons = [
				{
					label: "Movement against normal",
					value: `${f(k)}×`,
					needed: `${p.jump}×`,
					ok: k >= p.jump
				},
				{
					label: "Price stretch",
					value: `${f(z)} deviations`,
					needed: "1.2 either way",
					ok: Math.abs(z) >= 1.2
				},
				{
					label: "Last candle",
					value: turn ? "Turning back" : "Still running",
					needed: "Turning back",
					ok: turn
				}
			];
			if (k < p.jump || Math.abs(z) < 1.2 || !turn) return { reasons };
			return {
				reasons,
				setup: {
					side,
					stopDist: p.stop * atr(c, 48),
					technical: true,
					statistical: Math.abs(z) > 1.5,
					reasons,
					summary: `A ${f(k, 1)}× volatility jump is settling`
				}
			};
		},
		exit(c, side, bars, p) {
			const z = zscore(closes(c, 24));
			if (bars >= p.hold) return "Longest holding time reached";
			return (side === "Buy" ? z >= 0 : z <= 0) ? "Price returned to average" : null;
		}
	},
	{
		id: "relative-value",
		name: "Relative value",
		version: "1.0",
		family: "Pairs",
		short: "Trades one asset when its gap to a related one is unusual.",
		markets: [
			"Equities",
			"Forex",
			"Crypto"
		],
		styles: ["Intraday", "Swing"],
		weak: "The relationship breaks",
		rules: [
			["Enter", "The price ratio to the related asset is {z} deviations from its {look}-candle average."],
			["Size", "Set by the loss-per-trade limit, then reduced for exposure, margin and lot size."],
			["Stop", "{stop}× the average candle range from entry."],
			["Exit", "The ratio returns to average, the stop is hit, or {hold} candles pass."],
			["Stay out", "No related asset, spread is wide, or methods disagree."]
		],
		params: [
			P("look", "Average length", "candles", 40, 200, 5, 96),
			P("z", "Unusual gap", "deviations", 1.5, 3.5, .1, 2.3),
			STOP,
			{
				...HOLD,
				def: 192
			}
		],
		evaluate(c, p, rel) {
			const z = ratioZ(c, rel, p.look), side = z < 0 ? "Buy" : "Sell", r = rsi(c);
			const reasons = [{
				label: "Gap to related asset",
				value: rel ? `${f(z)} deviations` : "No pair",
				needed: `${p.z} either way`,
				ok: Math.abs(z) >= p.z
			}, {
				label: "Momentum index",
				value: f(r, 0),
				needed: "Below 45 or above 55",
				ok: side === "Buy" ? r < 45 : r > 55
			}];
			if (Math.abs(z) < p.z) return { reasons };
			return {
				reasons,
				setup: {
					side,
					stopDist: p.stop * atr(c, 48),
					technical: side === "Buy" ? r < 45 : r > 55,
					statistical: true,
					reasons,
					summary: `Priced ${f(Math.abs(z), 1)} deviations ${z < 0 ? "low" : "high"} against its related asset`
				}
			};
		},
		exit(c, side, bars, p, rel) {
			if (bars >= p.hold) return "Longest holding time reached";
			const z = ratioZ(c, rel, p.look);
			return (side === "Buy" ? z >= 0 : z <= 0) ? "Gap closed" : null;
		}
	},
	{
		id: "options-buyer",
		name: "Options buyer",
		version: "1.0",
		family: "Options",
		short: "Buys options when price starts to run. Never sells options.",
		markets: ["Options"],
		styles: ["Intraday", "Swing"],
		weak: "Prices stay still and time value drains",
		rules: [
			["Enter", "The option closes above its highest price of the last {look} candles and its short trend is up."],
			["Size", "Set by the loss-per-trade limit. The most that can be lost is the premium paid."],
			["Stop", "{stop}× the average candle range below entry, following price."],
			["Exit", "The short trend turns, the stop is hit, or {hold} candles pass."],
			["Stay out", "Wide spread, or methods disagree. Selling options is not supported."]
		],
		params: [
			P("look", "Breakout look-back", "candles", 10, 60, 1, 24),
			{
				...STOP,
				def: 3
			},
			{
				...HOLD,
				def: 96
			}
		],
		evaluate(c, p) {
			const last = c[c.length - 1].c, hi = highest(c, p.look), up = sma(c, 12) > sma(c, 48), k = stdev(closes(c, 24)) / (mean(closes(c, 24)) || 1);
			const reasons = [
				{
					label: "Close above recent high",
					value: last > hi ? "Yes" : "No",
					needed: "Yes",
					ok: last > hi
				},
				{
					label: "Short trend",
					value: up ? "Up" : "Down",
					needed: "Up",
					ok: up
				},
				{
					label: "Price movement",
					value: `${f(k * 100, 1)}%`,
					needed: "Above 1%",
					ok: k > .01
				}
			];
			if (last <= hi || !up) return { reasons };
			return {
				reasons,
				setup: {
					side: "Buy",
					stopDist: p.stop * atr(c, 48),
					technical: true,
					statistical: k > .01,
					reasons,
					summary: "Option price broke out while its short trend is up"
				}
			};
		},
		exit(c, _s, bars, p) {
			if (bars >= p.hold) return "Longest holding time reached";
			return bars > 6 && sma(c, 12) < sma(c, 48) ? "Short trend turned" : null;
		}
	}
];
var STRAT = Object.fromEntries(STRATEGIES.map((s) => [s.id, s]));
var defaults = (s) => Object.fromEntries(s.params.map((p) => [p.key, p.def]));
// packages/core/scorer.ts
/** A small logistic model, trained in-house. No outside AI service is called. It scores setups and can never place an order. */
var FEATURES = [
	"Trend agreement",
	"Volume",
	"Distance from average",
	"Movement against normal",
	"Momentum"
];
function features$1(c, side) {
	const s = side === "Buy" ? 1 : -1, a = atr(c, 48) || 1;
	return [
		s * (sma(c, 60) - sma(c, 240)) / a,
		Math.min(4, volumeRatio(c)),
		s * zscore(closes(c, 48)),
		Math.min(4, atr(c, 12) / (atr(c, 144) || 1)),
		s * (rsi(c) - 50) / 20
	];
}
var sig = (x) => 1 / (1 + Math.exp(-x));
function score(m, x) {
	const parts = x.map((v, i) => m.w[i] * ((v - m.mu[i]) / m.sd[i]));
	return {
		p: sig(m.bias + parts.reduce((a, b) => a + b, 0)),
		parts
	};
}
function train(sets, ahead = 24) {
	const X = [], y = [], when = [];
	for (const c of sets) for (let i = 260; i < c.length - ahead; i += 7) {
		const w = c.slice(i - 259, i + 1), side = sma(w, 12) > sma(w, 48) ? "Buy" : "Sell", s = side === "Buy" ? 1 : -1;
		X.push(features$1(w, side));
		y.push(s * (c[i + ahead].c - c[i].c) > 0 ? 1 : 0);
		when.push((i - 260) / Math.max(1, c.length - ahead - 260));
	}
	const tr = X.map((_, i) => i).filter((i) => when[i] < .72), te = X.map((_, i) => i).filter((i) => when[i] > .8), k = FEATURES.length;
	if (tr.length < 200 || te.length < 60) throw new Error("Not enough history to train the scorer.");
	const mu = Array.from({ length: k }, (_, j) => tr.reduce((s, i) => s + X[i][j], 0) / tr.length), sd = mu.map((u, j) => Math.sqrt(tr.reduce((s, i) => s + (X[i][j] - u) ** 2, 0) / tr.length) || 1);
	const w = Array(k).fill(0);
	let bias = 0;
	const N = X.map((x) => x.map((v, j) => (v - mu[j]) / sd[j]));
	for (let e = 0; e < 250; e++) {
		const g = Array(k).fill(0);
		let gb = 0;
		for (const i of tr) {
			const d = sig(bias + N[i].reduce((s, v, j) => s + v * w[j], 0)) - y[i];
			gb += d;
			for (let j = 0; j < k; j++) g[j] += d * N[i][j];
		}
		bias -= .5 * gb / tr.length;
		for (let j = 0; j < k; j++) w[j] -= .5 * (g[j] / tr.length + .002 * w[j]);
	}
	const pr = te.map((i) => [sig(bias + N[i].reduce((s, v, j) => s + v * w[j], 0)), y[i]]).sort((a, b) => a[0] - b[0]), q = 6;
	const bins = Array.from({ length: q }, (_, b) => {
		const s = pr.slice(Math.floor(b * pr.length / q), Math.floor((b + 1) * pr.length / q));
		return {
			p: s.reduce((a, x) => a + x[0], 0) / s.length,
			actual: s.reduce((a, x) => a + x[1], 0) / s.length,
			n: s.length
		};
	});
	const ones = pr.filter((x) => x[1]).length / pr.length;
	return {
		version: "1.0",
		w,
		bias,
		mu,
		sd,
		trained: tr.length,
		tested: te.length,
		bins,
		base: mu,
		accuracy: pr.filter((x) => x[0] > .5 === !!x[1]).length / pr.length,
		baseline: Math.max(ones, 1 - ones)
	};
}
/** Trains on a separate invented market, never on the one being traded. */
var trainOnMock = (now, seed = 4242) => {
	const m = new MockExchange(now, seed, 700);
	return train(INSTRUMENTS.map((i) => m.candles(i.id)));
};
/** How far recent inputs sit from the training data, in training deviations. */
var drift = (m, recent) => recent.length < 5 ? 0 : m.mu.reduce((s, u, j) => s + Math.abs(recent.reduce((a, x) => a + x[j], 0) / recent.length - u) / m.sd[j], 0) / m.mu.length;
// packages/core/risk.ts
var exposure = (ps, mark) => ps.reduce((s, p) => s + inr(p.instrument, p.qty, mark(p.instrument)), 0);
/** Runs before every new entry. Exits that reduce risk never come through here, so they can never be blocked by it. */
function checkEntry(r) {
	const gates = [], i = INS[r.instrument], fx = FX[i.currency], L = r.limits;
	let reason = "", note;
	const add = (name, fail, good, warn = false) => {
		if (reason) gates.push({
			name,
			state: "skip",
			detail: "Not reached"
		});
		else if (fail) {
			gates.push({
				name,
				state: "fail",
				detail: fail
			});
			reason = fail;
		} else gates.push({
			name,
			state: warn ? "warn" : "pass",
			detail: good
		});
	};
	add("Platform", r.stopLevel ? "Trading is stopped" : r.blockedBy ? r.blockedBy : r.dataAge > r.maxAge ? `Price is ${Math.round(r.dataAge)} s old` : r.eventNear ? "Major event nearby" : null, "Open, data fresh");
	const gross = exposure(r.positions, r.mark), mkt = exposure(r.positions.filter((p) => INS[p.instrument].asset === i.asset), r.mark), marginUsed = r.positions.reduce((s, p) => s + inr(p.instrument, p.qty, r.mark(p.instrument)) * INS[p.instrument].margin, 0);
	const unit = r.price * fx, usable = r.capital * (1 - r.reservePct / 100), risk = r.capital * (L.perTradePct / 100) * (r.half ? .5 : 1);
	const [why, min] = [
		["Loss per trade", risk / (r.stopDist * fx)],
		["Gross exposure", (r.capital * L.grossX - gross) / unit],
		[`${i.asset} share`, (r.capital * L.grossX * (L.marketPct / 100) - mkt) / unit],
		["Cash and margin", (usable - marginUsed) / (unit * i.margin)]
	].reduce((a, b) => b[1] < a[1] ? b : a), qty = floorLot(r.instrument, Math.max(0, min)), wanted = Math.max(qty, floorLot(r.instrument, risk / (r.stopDist * fx)));
	const dd = r.peak ? (r.peak - r.equity) / r.peak * 100 : 0;
	add("Portfolio", r.dayStopped || -r.dayPnl >= r.capital * (L.perDayPct / 100) ? "Daily loss limit reached" : dd >= L.drawdownPct ? "Drop-from-peak limit reached" : r.positions.length + r.pending >= L.maxOpen ? `${L.maxOpen} positions already open` : qty <= 0 ? why === "Loss per trade" ? "Smallest size risks more than your loss-per-trade limit" : `${why} limit would be passed` : qty < wanted * .1 ? `Too little room left under the ${why.toLowerCase()} limit` : null, qty < wanted ? `Size cut by ${why.toLowerCase()}` : "Within limits", qty < wanted);
	if (qty < wanted && !reason) note = `Reduced from ${wanted} to ${qty} by the ${why.toLowerCase()} limit`;
	add("Strategy", r.strategyOk ? null : r.strategyNote, r.strategyNote);
	add("Signal", null, r.signalNote);
	add("Execution", !r.brokerOnline ? "Broker is offline" : r.spreadBps > i.spreadBps * 3 ? "Spread is too wide" : r.sentLastSecond >= L.ordersPerSec ? "Order-rate limit reached" : null, r.spreadBps > i.spreadBps * 1.5 ? "Spread wider than usual" : "Spread normal", r.spreadBps > i.spreadBps * 1.5);
	gates.push({
		name: "Order",
		state: reason ? "skip" : "pass",
		detail: reason ? "Not reached" : "Sent once"
	});
	return {
		ok: !reason,
		qty: reason ? 0 : qty,
		wanted,
		gates,
		reason,
		note
	};
}
// packages/core/signal.ts
/** Combines a strategy's own rules with the user's chosen methods. When too few agree, the answer is Abstain. */
function decide(s, c, p, cfg, model, related) {
	const r = s.evaluate(c, p, related);
	if (!r.setup) return {
		decision: "Wait",
		score: 0,
		agree: 0,
		methods: 0,
		reasons: r.reasons,
		summary: r.reasons.find((x) => !x.ok)?.label + ": " + r.reasons.find((x) => !x.ok)?.value
	};
	const x = features$1(c, r.setup.side), ai = cfg.useAI && model && cfg.methods.includes("AI") ? score(model, x).p : null, votes = [], reasons = [...r.setup.reasons];
	if (cfg.methods.includes("Technical")) votes.push(r.setup.technical);
	if (cfg.methods.includes("Statistical")) votes.push(r.setup.statistical);
	if (ai != null) {
		votes.push(ai >= cfg.minScore);
		reasons.push({
			label: "AI score",
			value: ai.toFixed(2),
			needed: cfg.minScore.toFixed(2),
			ok: ai >= cfg.minScore
		});
	}
	const agree = votes.filter(Boolean).length, need = Math.min(cfg.minAgree, votes.length);
	reasons.push({
		label: "Methods agreeing",
		value: `${agree} of ${votes.length}`,
		needed: `${need} of ${votes.length}`,
		ok: agree >= need
	});
	const out = {
		side: r.setup.side,
		stopDist: r.setup.stopDist,
		score: ai ?? agree / Math.max(1, votes.length),
		agree,
		methods: votes.length,
		reasons,
		x
	};
	return agree >= need ? {
		...out,
		decision: "Trade",
		summary: r.setup.summary
	} : {
		...out,
		decision: "Abstain",
		summary: `Methods disagree, ${agree} of ${votes.length} agree`
	};
}
// packages/core/engine.ts
var SAFE_LIMITS = {
	perTradePct: .5,
	perDayPct: 2,
	drawdownPct: 10,
	grossX: 2,
	marketPct: 55,
	maxOpen: 8,
	ordersPerSec: 4
};
var FIRM_LIMITS = {
	perTradePct: 1,
	perDayPct: 3,
	drawdownPct: 15,
	grossX: 3,
	marketPct: 60,
	maxOpen: 12,
	ordersPerSec: 8
}, DAY = 864e5, IST = 198e5;
var newConfig = (t) => ({
	version: 1,
	savedAt: t,
	markets: [
		"Equities",
		"Futures",
		"Forex",
		"Crypto",
		"Commodities",
		"Bonds"
	],
	styles: [
		"Intraday",
		"Swing",
		"Multi-timeframe"
	],
	capital: 25e5,
	reservePct: 20,
	methods: [
		"Statistical",
		"Technical",
		"AI"
	],
	minAgree: 2,
	minScore: .5,
	onDisagree: "abstain",
	automation: "full",
	limits: { ...SAFE_LIMITS },
	overnight: true,
	skipEvents: true,
	useAI: true
});
var book = () => ({
	real: 0,
	fees: 0,
	slip: 0,
	peak: 0,
	dayStart: 0,
	dayStopped: false,
	halted: false,
	curve: []
});
var eventAt = (t) => Math.floor((t + IST) / DAY) * DAY - IST + 684e5;
/** The whole trading loop. It has no screen code, so it can move unchanged into a server worker. */
var Engine = class {
	md;
	broker;
	config;
	history = [];
	strategies = {};
	positions = [];
	orders = [];
	trades = [];
	events = [];
	decisions = [];
	refusals = [];
	approvals = [];
	latest = {};
	tally = {
		Trade: 0,
		Wait: 0,
		Stop: 0,
		Abstain: 0
	};
	books = {
		paper: book(),
		live: book()
	};
	control = {
		level: 0,
		since: 0,
		reason: "",
		auto: false
	};
	seq = 0;
	ticks = 0;
	accountsOff = [];
	recentX = [];
	model = null;
	stale = /* @__PURE__ */ new Set();
	sent = [];
	wasOnline = true;
	constructor(md, broker) {
		this.md = md;
		this.broker = broker;
		this.config = newConfig(md.now());
		for (const s of STRATEGIES) this.strategies[s.id] = {
			mode: "off",
			params: defaults(s),
			version: s.version,
			versions: [{
				version: s.version,
				params: defaults(s),
				t: md.now()
			}],
			paperDays: 0
		};
		broker.onEvent((e) => this.onBroker(e));
	}
	/** Set by the server. Returns why a new entry is not allowed, or an empty string. Exits never ask. */
	guard = () => "";
	/** Whether half-size trades are allowed when methods disagree. */
	halfOk = () => true;
	/** Ceilings from the firm and the platform, for one market. The tighter value always wins. */
	caps = () => ({});
	limitsFor(asset) {
		const c = this.caps(asset), o = { ...this.config.limits };
		for (const k of Object.keys(o)) if (c[k] != null) o[k] = Math.min(o[k], c[k]);
		return o;
	}
	mark = (id) => this.md.quote(id).last;
	day = (t = this.md.now()) => Math.floor((t + IST) / DAY);
	pnl(p) {
		return inr(p.instrument, p.qty, (this.mark(p.instrument) - p.avg) * (p.side === "Buy" ? 1 : -1)) - p.fees;
	}
	open(m) {
		return this.positions.filter((p) => p.mode === m && p.qty > 0);
	}
	equity(m) {
		return this.config.capital + this.books[m].real + this.open(m).reduce((s, p) => s + this.pnl(p), 0);
	}
	dayPnl(m) {
		return this.equity(m) - this.config.capital - this.books[m].dayStart;
	}
	drawdown(m) {
		const e = this.equity(m), k = Math.max(this.books[m].peak + this.config.capital, e);
		return (k - e) / k * 100;
	}
	modelDrift() {
		return this.model ? drift(this.model, this.recentX.slice(-60)) : 0;
	}
	note(level, kind, title, detail, link) {
		this.events.unshift({
			id: `E${++this.seq}`,
			t: this.md.now(),
			level,
			title,
			detail,
			link,
			kind
		});
		if (this.events.length > 300) {
			const i = this.events.findLastIndex((e) => ["fill", "signal"].includes(e.kind));
			this.events.splice(i > 100 ? i : this.events.length - 1, 1);
		}
	}
	/** Call once per simulated minute, after the market has moved. */
	tick(barClosed) {
		this.ticks++;
		const t = this.md.now();
		this.sent = this.sent.filter((x) => x > this.ticks - 1);
		const on = this.broker.online();
		if (on !== this.wasOnline) {
			this.wasOnline = on;
			this.note(on ? "Resolved" : "Critical", "broker", on ? "Broker connection restored" : "Broker connection lost", on ? "Orders are being checked against the broker record." : "New entries are blocked. Stops held at the broker stay active.", "/orders");
			if (on) {
				for (const o of this.orders) if ([
					"Sent",
					"Partial",
					"Unknown"
				].includes(o.state) && o.mode === "live") this.broker.query(o.id);
			}
		}
		this.checkPending(t);
		this.checkStops();
		this.approvals = this.approvals.filter((a) => a.expires > t);
		if (!barClosed) return;
		this.checkData();
		this.limits(t);
		for (const s of STRATEGIES) {
			const st = this.strategies[s.id];
			if (st.mode === "paper" && st.lastDay !== this.day()) {
				st.lastDay = this.day();
				st.paperDays++;
			}
		}
		{
			const i = INSTRUMENTS[Math.round(t / 3e5) % INSTRUMENTS.length], c = this.md.candles(i.id, 260);
			if (c.length >= 241) {
				this.recentX.push(features$1(c, sma(c, 12) > sma(c, 48) ? "Buy" : "Sell"));
				if (this.recentX.length > 200) this.recentX.shift();
			}
		}
		this.manage(t);
		this.scan(t);
		for (const m of ["paper", "live"]) {
			const c = this.books[m].curve;
			c.push([t, Math.round(this.equity(m) - this.config.capital)]);
			if (c.length > 4e3) c.splice(0, c.length - 4e3);
		}
	}
	checkData() {
		for (const i of INSTRUMENTS) {
			const old = this.md.quote(i.id).age > 120;
			if (old && !this.stale.has(i.id)) {
				this.stale.add(i.id);
				this.note("Warning", "data", `Price data stopped: ${i.name}`, "New entries are paused for this market. Existing stops stay active.", `/markets/${i.id}`);
			}
			if (!old && this.stale.delete(i.id)) this.note("Resolved", "data", `Price data is back: ${i.name}`, "New entries can start again.");
		}
	}
	/** Why new entries are off for this mode, or an empty string. Paper problems never stop live trading. */
	blocked(m) {
		return this.control.level ? "Trading is stopped" : this.books[m].halted ? "Drop-from-peak limit reached" : this.books[m].dayStopped ? "Daily loss limit reached" : "";
	}
	isStale = (id) => this.stale.has(id);
	limits(t) {
		const L = this.limitsFor();
		for (const m of ["paper", "live"]) {
			const b = this.books[m], e = this.equity(m) - this.config.capital, last = b.curve[b.curve.length - 1];
			if (last && this.day(last[0]) !== this.day(t)) {
				b.dayStart = e;
				if (b.dayStopped) {
					b.dayStopped = false;
					this.note("Resolved", "limit", `New day: ${m} entries allowed again`, "The daily loss count has been reset.");
				}
			}
			b.peak = Math.max(b.peak, e);
			if (!b.dayStopped && e - b.dayStart <= -(this.config.capital * L.perDayPct) / 100) {
				b.dayStopped = true;
				this.note("Critical", "limit", `Daily loss limit reached (${m})`, "New entries are blocked until the next day. Stops and exits continue.", "/risk");
			}
			if (!b.halted && this.drawdown(m) >= L.drawdownPct) {
				b.halted = true;
				this.approvals = this.approvals.filter((a) => a.mode !== m);
				this.note("Critical", "stop", `Drop from peak passed ${L.drawdownPct}% (${m})`, `New ${m} entries are stopped until you resume. Stops and exits continue.`, "/risk");
			}
		}
	}
	bars(p) {
		return Math.round((this.md.now() - p.openedAt) / 3e5);
	}
	manage(t) {
		for (const p of [...this.positions]) {
			if (p.closing || !p.qty || this.isStale(p.instrument)) continue;
			const s = STRAT[p.strategy], st = this.strategies[p.strategy], c = this.md.candles(p.instrument, 260), last = c[c.length - 1].c, d = p.side === "Buy" ? 1 : -1;
			const why = s.exit(c, p.side, this.bars(p), st.params, RELATED[p.instrument] ? this.md.candles(RELATED[p.instrument], 260) : void 0);
			const minute = Math.floor((t + IST) / 6e4) % 1440;
			const night = !this.config.overnight && minute >= 1410;
			if (why || night) {
				this.close(p, why ?? "Closed before the day ended");
				continue;
			}
			if (s.family === "Trend" || s.family === "Options") {
				p.peak = d > 0 ? Math.max(p.peak, last) : Math.min(p.peak, last);
				const dist = p.riskAtEntry, ns = roundTick(p.instrument, p.peak - d * dist);
				if (d * (ns - p.stop) > INS[p.instrument].tick) {
					p.stop = ns;
					if (p.stopOrder) this.broker.modify(p.stopOrder, { price: ns });
				}
			}
		}
	}
	scan(t) {
		const near = this.config.skipEvents && Math.abs(t - eventAt(t)) <= 18e5;
		for (const s of STRATEGIES) {
			const st = this.strategies[s.id];
			if (st.mode !== "paper" && st.mode !== "live") continue;
			const mode = st.mode;
			if (this.blocked(mode)) continue;
			for (const i of INSTRUMENTS) {
				if (this.accountsOff.includes(i.account) || !s.markets.includes(i.asset) || !this.config.markets.includes(i.asset) || this.guard(s.id, i.id, mode)) continue;
				if (this.positions.some((p) => p.instrument === i.id && p.mode === mode) || this.orders.some((o) => o.instrument === i.id && o.mode === mode && o.purpose === "entry" && [
					"Sent",
					"Partial",
					"Unknown"
				].includes(o.state))) continue;
				const c = this.md.candles(i.id, 260);
				if (c.length < 241) continue;
				const sig = decide(s, c, st.params, this.config, this.model, RELATED[i.id] ? this.md.candles(RELATED[i.id], 260) : void 0);
				let half = false;
				if (sig.decision === "Abstain" && this.config.onDisagree === "half" && this.halfOk(mode) && sig.agree > 0) {
					sig.decision = "Trade";
					half = true;
					sig.summary += ". Half size used";
				}
				const log = {
					t,
					strategy: s.id,
					instrument: i.id,
					decision: sig.decision,
					score: sig.score,
					agree: sig.agree,
					methods: sig.methods,
					summary: sig.summary,
					reasons: sig.reasons,
					gates: [],
					mode
				};
				this.latest[`${s.id}|${i.id}`] = log;
				if (sig.decision !== "Trade") {
					this.tally[sig.decision]++;
					if (sig.decision === "Abstain") this.log(log);
					continue;
				}
				if (this.config.automation === "full") this.enter(s.id, i.id, sig.side, sig.stopDist, sig, mode, near, half, log);
				else {
					log.summary += this.config.automation === "ask" ? ". Waiting for your approval" : ". Signal only";
					this.tally.Trade++;
					this.log(log);
					if (this.config.automation === "ask") this.approvals.push({
						id: `A${++this.seq}`,
						t,
						expires: t + 9e5,
						strategy: s.id,
						instrument: i.id,
						side: sig.side,
						stopDist: sig.stopDist,
						signal: sig,
						mode,
						half
					});
					this.note("Information", "signal", `${sig.side} idea: ${i.name}`, sig.summary, "/live");
				}
			}
		}
	}
	log(d) {
		this.decisions.unshift(d);
		if (this.decisions.length > 250) this.decisions.pop();
	}
	approve(id) {
		const a = this.approvals.find((x) => x.id === id);
		this.approvals = this.approvals.filter((x) => x.id !== id);
		if (!a || a.expires <= this.md.now()) return "This idea has expired.";
		const near = this.config.skipEvents && Math.abs(this.md.now() - eventAt(this.md.now())) <= 18e5;
		return this.enter(a.strategy, a.instrument, a.side, a.stopDist, a.signal, a.mode, near, a.half);
	}
	skip(id) {
		this.approvals = this.approvals.filter((x) => x.id !== id);
	}
	/** Six gates, then exactly one order. Returns a reason when the trade is refused. */
	enter(sid, iid, side, stopDist, sig, mode, eventNear = false, half = false, log) {
		const st = this.strategies[sid], q = this.md.quote(iid), t = this.md.now(), px = side === "Buy" ? q.ask : q.bid, b = this.books[mode];
		const pending = this.orders.filter((o) => o.mode === mode && o.purpose === "entry" && ["Sent", "Unknown"].includes(o.state));
		const refuse = this.guard(sid, iid, mode), cap = this.caps(INS[iid].asset), r = checkEntry({
			instrument: iid,
			side,
			price: px,
			stopDist,
			capital: this.config.capital,
			reservePct: this.config.reservePct,
			equity: this.equity(mode),
			dayPnl: this.dayPnl(mode),
			peak: b.peak + this.config.capital,
			limits: this.limitsFor(INS[iid].asset),
			positions: [...this.open(mode), ...pending.map((o) => ({
				instrument: o.instrument,
				qty: o.qty - o.filled
			}))],
			mark: this.mark,
			stopLevel: this.control.level || (b.halted ? 1 : 0),
			dayStopped: b.dayStopped,
			brokerOnline: mode === "paper" || this.broker.online(),
			dataAge: q.age,
			maxAge: Math.min(120, cap.maxAge ?? 120),
			blockedBy: refuse,
			spreadBps: (q.ask - q.bid) / q.last * 1e4,
			eventNear,
			sentLastSecond: this.sent.length,
			strategyOk: st.mode === mode && !this.accountsOff.includes(INS[iid].account),
			strategyNote: this.accountsOff.includes(INS[iid].account) ? "Account is disconnected" : st.mode === mode ? `Version ${st.version} active` : "Strategy is not running",
			signalNote: `${sig.agree} of ${sig.methods} agree`,
			half,
			pending: 0
		});
		log ??= {
			t,
			strategy: sid,
			instrument: iid,
			decision: "Trade",
			score: sig.score,
			agree: sig.agree,
			methods: sig.methods,
			summary: sig.summary,
			reasons: sig.reasons,
			gates: [],
			mode
		};
		log.gates = r.gates;
		log.decision = r.ok ? "Trade" : "Stop";
		if (!r.ok) log.summary = r.reason;
		const before = this.latest[`${sid}|${iid}|refused`], repeat = !r.ok && before?.summary === r.reason && t - before.t < 36e5;
		this.tally[log.decision]++;
		if (!r.ok && !repeat) this.latest[`${sid}|${iid}|refused`] = log;
		if (!repeat) {
			this.log(log);
			if (!r.ok) {
				this.refusals.unshift(log);
				if (this.refusals.length > 60) this.refusals.pop();
			}
		}
		if (!r.ok) return r.reason;
		this.sent.push(this.ticks);
		const o = this.make(iid, side, r.qty, "Market", "entry", sid, mode, {
			asked: r.wanted,
			gates: r.gates,
			reasons: sig.reasons,
			score: sig.score,
			stopDist
		});
		o.timeline.unshift({
			t,
			step: "Signal created",
			detail: `${side}, score ${sig.score.toFixed(2)}. ${sig.summary}`
		}, {
			t,
			step: "Risk check",
			detail: r.note ?? "All limits passed"
		});
		log.order = o.id;
		o.stopDist = stopDist;
		this.send(o);
		return "";
	}
	make(iid, side, qty, type, purpose, strategy, mode, x = {}) {
		const t = this.md.now(), o = {
			id: `${mode === "live" ? "L" : "P"}-${1e5 + ++this.seq}`,
			t,
			instrument: iid,
			side,
			qty,
			filled: 0,
			avg: 0,
			fee: 0,
			type,
			purpose,
			strategy,
			state: "Sent",
			mode,
			asked: x.asked ?? qty,
			decisionPrice: this.mark(iid),
			gates: x.gates ?? [],
			reasons: x.reasons ?? [],
			score: x.score ?? 0,
			price: x.price,
			reason: x.reason,
			timeline: [],
			queries: 0,
			sentAt: this.ticks,
			versions: {
				strategy: this.strategies[strategy].version,
				model: this.model?.version ?? "none",
				config: this.config.version
			}
		};
		this.orders.unshift(o);
		if (this.orders.length % 50 === 0) this.orders = this.keep(300);
		return o;
	}
	/** Newest finished orders for each mode, plus everything still open. One busy mode never pushes out the other. */
	keep(n) {
		const seen = {
			paper: 0,
			live: 0
		};
		return this.orders.filter((o) => ![
			"Filled",
			"Rejected",
			"Cancelled"
		].includes(o.state) || ++seen[o.mode] <= n);
	}
	send(o) {
		const t = this.md.now();
		o.timeline.push({
			t,
			step: "Order sent",
			detail: o.mode === "live" ? `Once, to ${this.broker.label}` : "To the paper simulator"
		});
		if (o.mode === "live") {
			this.broker.submit({
				clientId: o.id,
				instrument: o.instrument,
				side: o.side,
				qty: o.qty,
				type: o.type,
				price: o.price,
				purpose: o.purpose,
				tag: `ALGO-${o.strategy}`
			});
			return;
		}
		const q = this.md.quote(o.instrument), i = INS[o.instrument], px = roundTick(i.id, (o.side === "Buy" ? q.ask : q.bid) * (1 + (o.side === "Buy" ? 1 : -1) * (i.spreadBps / 4e4)));
		this.fill(o, o.qty, px, inr(i.id, o.qty, px) * i.feeBps / 1e4, t);
	}
	onBroker(e) {
		const o = this.orders.find((x) => x.id === e.clientId);
		if (!o) return;
		if (e.kind === "accepted") {
			o.brokerId = e.brokerId;
			if (o.state === "Sent" && o.purpose === "stop") o.state = "Waiting";
			o.timeline.push({
				t: e.t,
				step: "Broker accepted",
				detail: e.brokerId
			});
		}
		if (e.kind === "fill") this.fill(o, e.qty, e.price, e.fee, e.t);
		if (e.kind === "rejected") this.reject(o, e.reason, e.t);
		if (e.kind === "cancelled") {
			o.state = "Cancelled";
			o.timeline.push({
				t: e.t,
				step: "Cancelled",
				detail: o.purpose === "stop" ? "Replaced by an exit order" : "Cancelled at the broker"
			});
			const p = this.positions.find((x) => x.stopOrder === o.id);
			if (p) {
				p.stopOrder = void 0;
				if (p.closing) this.sendExit(p);
			}
		}
		if (e.kind === "status") {
			const known = o.state === "Unknown";
			o.timeline.push({
				t: e.t,
				step: "Broker checked",
				detail: e.found ? `Broker says: ${e.state}, ${e.filled} filled` : "Broker has no record yet"
			});
			if (e.found) {
				const more = Number((e.filled - o.filled).toFixed(6));
				if (more > 0) this.fill(o, more, (e.avg * e.filled - o.avg * o.filled) / more, e.fee - o.fee, e.t);
				else if (["Rejected", "Cancelled"].includes(e.state)) this.reject(o, `Broker status: ${e.state}`, e.t);
				else if (known) o.state = e.state === "Waiting" ? "Waiting" : "Sent";
				o.sentAt = this.ticks;
				if (known) this.note("Resolved", "order", `Order confirmed: ${INS[o.instrument].name}`, `The broker record was used. State: ${e.state}. It was not sent twice.`, `/orders/${o.id}`);
			} else if (++o.queries >= 3) this.reject(o, "Broker has no record of this order. It was not resent.", e.t);
		}
	}
	reject(o, reason, t) {
		o.state = "Rejected";
		o.reason = reason;
		o.timeline.push({
			t,
			step: "Rejected",
			detail: reason
		});
		this.note(o.purpose === "entry" ? "Warning" : "Critical", "order", `Order rejected: ${INS[o.instrument].name}`, reason, `/orders/${o.id}`);
		const p = this.positions.find((x) => x.instrument === o.instrument && x.mode === o.mode);
		if (!p) return;
		if (o.purpose === "stop") {
			p.stopOrder = void 0;
			this.close(p, "Stop order was rejected");
		}
		if (o.purpose === "exit") p.closing = void 0;
	}
	fill(o, qty, price, fee, t) {
		o.avg = (o.avg * o.filled + price * qty) / (o.filled + qty);
		o.filled = Number((o.filled + qty).toFixed(6));
		o.fee += fee;
		o.state = o.filled >= o.qty - 1e-9 ? "Filled" : "Partial";
		o.timeline.push({
			t,
			step: o.state === "Filled" ? "Filled" : "Partly filled",
			detail: `${qty} at ${price.toFixed(INS[o.instrument].decimals)}`
		});
		const b = this.books[o.mode], d = o.side === "Buy" ? 1 : -1, slip = Math.max(0, inr(o.instrument, qty, d * (price - o.decisionPrice)));
		if (o.purpose === "entry") {
			let p = this.positions.find((x) => x.instrument === o.instrument && x.mode === o.mode);
			const dist = o.stopDist;
			if (p) {
				p.avg = (p.avg * p.qty + price * qty) / (p.qty + qty);
				p.qty = Number((p.qty + qty).toFixed(6));
				p.fees += fee;
				if (p.stopOrder) this.broker.modify(p.stopOrder, { qty: p.qty });
			} else {
				p = {
					instrument: o.instrument,
					strategy: o.strategy,
					mode: o.mode,
					side: o.side,
					qty,
					avg: price,
					stop: roundTick(o.instrument, price - d * dist),
					openedAt: t,
					riskAtEntry: dist,
					fees: fee,
					peak: price
				};
				this.positions.push(p);
				if (o.mode === "live") {
					const s = this.make(o.instrument, d > 0 ? "Sell" : "Buy", qty, "Stop", "stop", o.strategy, "live", { price: p.stop });
					p.stopOrder = s.id;
					this.send(s);
				}
				o.timeline.push({
					t,
					step: "Stop placed",
					detail: `${p.stop}${o.mode === "live" ? ", held at the broker" : ", simulated"}`
				});
			}
			if (p.stopOrder) {
				const s = this.orders.find((x) => x.id === p.stopOrder);
				if (s) s.qty = p.qty;
			}
			b.slip += slip;
			p.slip = (p.slip ?? 0) + slip;
			if (o.state === "Filled") this.note("Information", "fill", `${o.side === "Buy" ? "Bought" : "Sold short"} ${o.filled} ${INS[o.instrument].name}`, `${STRAT[o.strategy].name}, ${o.mode}`, `/orders/${o.id}`);
			return;
		}
		const p = this.positions.find((x) => x.instrument === o.instrument && x.mode === o.mode);
		if (!p) return;
		const part = qty / p.qty, gross = inr(p.instrument, qty, (price - p.avg) * (p.side === "Buy" ? 1 : -1)), fees = p.fees * part + fee, net = gross - fees;
		b.real += net;
		b.fees += fees;
		b.slip += slip;
		this.trades.unshift({
			id: `T${++this.seq}`,
			instrument: p.instrument,
			strategy: p.strategy,
			mode: p.mode,
			side: p.side,
			qty,
			entry: p.avg,
			exit: price,
			openedAt: p.openedAt,
			closedAt: t,
			gross,
			fees,
			slippage: (p.slip ?? 0) * part + slip,
			net,
			why: o.purpose === "stop" ? "Stop reached" : p.closing ?? "Closed"
		});
		if (this.trades.length > 2e3) this.trades.pop();
		p.fees -= p.fees * part;
		p.qty = Number((p.qty - qty).toFixed(6));
		if (p.qty <= 1e-9) {
			this.positions = this.positions.filter((x) => x !== p);
			if (p.stopOrder && o.purpose !== "stop") this.broker.cancel(p.stopOrder);
			this.note("Information", "fill", `Closed ${INS[o.instrument].name}`, `${this.trades[0].why}. Net ${net >= 0 ? "+" : "−"}₹${Math.abs(Math.round(net)).toLocaleString("en-IN")}, ${o.mode}`, `/orders/${o.id}`);
		}
	}
	checkStops() {
		for (const p of [...this.positions]) if (p.mode === "paper" && !this.isStale(p.instrument)) {
			const l = this.mark(p.instrument);
			if (p.side === "Buy" ? l <= p.stop : l >= p.stop) {
				const o = this.make(p.instrument, p.side === "Buy" ? "Sell" : "Buy", p.qty, "Stop", "stop", p.strategy, "paper", { price: p.stop });
				this.send(o);
			}
		}
	}
	/** A live exit first cancels the resting stop, so the two can never both fill. */
	close(p, why) {
		if (p.closing) return;
		p.closing = why;
		if (p.mode === "live" && p.stopOrder) this.broker.cancel(p.stopOrder);
		else this.sendExit(p);
	}
	sendExit(p) {
		this.send(this.make(p.instrument, p.side === "Buy" ? "Sell" : "Buy", p.qty, "Market", "exit", p.strategy, p.mode, { reason: p.closing }));
	}
	checkPending(_t) {
		if (!this.broker.online()) return;
		for (const o of this.orders) {
			if (o.mode !== "live" || !["Sent", "Unknown"].includes(o.state) || o.purpose === "stop" && o.brokerId) continue;
			const age = this.ticks - o.sentAt;
			if (o.state === "Sent" && age >= 4) {
				o.state = "Unknown";
				o.sentAt = this.ticks;
				o.timeline.push({
					t: this.md.now(),
					step: "No reply",
					detail: "Marked unknown. Asking the broker, not resending."
				});
				this.note("Critical", "order", `Order state unknown: ${INS[o.instrument].name}`, "The broker did not reply. We are checking and will not send it again.", `/orders/${o.id}`);
			} else if (o.state === "Unknown" && age > 0 && age % 6 === 0) this.broker.query(o.id);
		}
	}
	stop(level, reason, auto = false) {
		this.control = {
			level,
			since: this.md.now(),
			reason,
			auto
		};
		this.approvals = [];
		let n = 0;
		if (level >= 2) {
			for (const o of this.orders) if (o.purpose === "entry" && o.mode === "live" && [
				"Sent",
				"Waiting",
				"Partial",
				"Unknown"
			].includes(o.state)) {
				this.broker.cancel(o.id);
				n++;
			}
		}
		if (level === 3) for (const p of [...this.positions]) this.close(p, "Closed by stop control");
		this.note("Critical", "stop", auto ? "Trading stopped automatically" : "Trading stopped by you", `${reason}. ${level === 3 ? "Exit orders sent." : level === 2 ? `${n} waiting orders cancelled. Protective stops stay active.` : "Protective stops stay active."}`, "/live");
	}
	/** Cancels live entries that are still waiting. Protective stops are never touched. */
	cancelWaiting(which = () => true) {
		let n = 0;
		for (const o of this.orders) if (o.purpose === "entry" && o.mode === "live" && [
			"Sent",
			"Waiting",
			"Partial",
			"Unknown"
		].includes(o.state) && which(o)) {
			this.broker.cancel(o.id);
			n++;
		}
		return n;
	}
	markRead() {
		for (const e of this.events) e.read = true;
	}
	setAccounts(off) {
		this.accountsOff = off;
	}
	closePosition(instrument, mode) {
		const p = this.positions.find((x) => x.instrument === instrument && x.mode === mode);
		if (p) this.close(p, "Closed by you");
		return p ? "" : "This position is already closed.";
	}
	staleIds() {
		return [...this.stale];
	}
	setStale(ids) {
		this.stale = new Set(ids);
	}
	resume() {
		for (const m of ["paper", "live"]) {
			this.books[m].peak = this.equity(m) - this.config.capital;
			this.books[m].halted = false;
		}
		this.control = {
			level: 0,
			since: this.md.now(),
			reason: "",
			auto: false
		};
		this.note("Information", "stop", "Trading resumed", "New entries are allowed again.", "/live");
	}
	setMode(id, mode) {
		const s = this.strategies[id];
		if (mode === "paused") s.was = s.mode === "live" ? "live" : "paper";
		s.mode = mode;
		if (mode === "paper") s.paperSince ??= this.md.now();
		this.note("Information", "strategy", `${STRAT[id].name}: ${mode}`, mode === "paused" || mode === "off" ? "New entries stopped. Open positions keep their stops and exits." : `Running in ${mode} mode.`, `/strategies/${id}`);
	}
	saveParams(id, params) {
		const s = this.strategies[id], [a, b] = s.version.split(".").map(Number), version = `${a}.${Math.max(b, ...s.versions.map((v) => Number(v.version.split(".")[1]))) + 1}`;
		s.versions.push({
			version,
			params,
			t: this.md.now()
		});
		s.params = params;
		s.version = version;
		const live = s.mode === "live" || s.was === "live";
		if (s.mode === "live" || s.mode === "paper") s.mode = "paper";
		s.paperDays = 0;
		s.paperSince = this.md.now();
		s.was = "paper";
		this.note("Information", "strategy", `${STRAT[id].name} ${version} saved`, live ? "Moved to paper. A changed strategy must pass paper trading again before live." : "The new version is ready to test.", `/strategies/${id}`);
		return version;
	}
	saveConfig(c) {
		this.history.push(this.config);
		if (this.history.length > 30) this.history.shift();
		this.config = {
			...c,
			version: this.config.version + 1,
			savedAt: this.md.now()
		};
		this.note("Information", "config", `Setup version ${this.config.version} saved`, "It applies to new entries. Open positions keep their own stops.", "/setup");
	}
	readiness(id) {
		const s = this.strategies[id], t = this.trades.filter((x) => x.strategy === id && x.mode === "paper" && x.openedAt >= (s.paperSince ?? 0)), net = t.reduce((a, x) => a + x.net, 0);
		return [
			{
				label: `20 days in paper mode`,
				ok: s.paperDays >= 20,
				value: `${Math.min(s.paperDays, 20)} of 20`
			},
			{
				label: "At least 10 paper trades",
				ok: t.length >= 10,
				value: `${t.length}`
			},
			{
				label: "Paper loss inside your drop-from-peak limit",
				ok: net > -this.config.capital * this.config.limits.drawdownPct / 100,
				value: `${net >= 0 ? "+" : "−"}₹${Math.abs(Math.round(net)).toLocaleString("en-IN")}`
			},
			{
				label: "Broker connected",
				ok: this.broker.online(),
				value: this.broker.online() ? "Yes" : "No"
			}
		];
	}
	save() {
		return {
			config: this.config,
			history: this.history,
			strategies: this.strategies,
			positions: this.positions,
			orders: this.keep(150),
			trades: this.trades.slice(0, 600),
			events: [...this.events.slice(0, 60), ...this.events.slice(60).filter((e) => !["fill", "signal"].includes(e.kind)).slice(0, 90)],
			refusals: this.refusals,
			decisions: this.decisions.slice(0, 120),
			tally: this.tally,
			books: this.books,
			control: this.control,
			seq: this.seq,
			ticks: this.ticks,
			accountsOff: this.accountsOff,
			recentX: this.recentX.slice(-60)
		};
	}
	load(d) {
		Object.assign(this, d);
	}
};
// server/rules.ts
/** Which row of the platform's market list an instrument belongs to. */
function coverage(id) {
	const i = INS[id];
	if (i.region === "India" || i.group === "in") return "Indian equities and derivatives";
	return {
		Equities: "US equities",
		Futures: "US options and futures",
		Options: "US options and futures",
		Forex: "Forex, spot and CFDs",
		Crypto: "Crypto perpetuals",
		Commodities: "Metals and energy",
		Bonds: "Government bonds"
	}[i.asset];
}
/** Everything the platform and the firm switch on or off for traders, in one place. The server enforces it and the apps show it. */
function features(s, u) {
	const F = s.firm, P = s.platform, M = P.firms.find((f) => f.id === s.mine)?.modules ?? {}, on = (module, option) => M[module] !== false && (!option || F.product[option] !== false), flag = (id, m) => {
		const v = P.flags.find((f) => f.id === id)?.on;
		return v === "Everyone" || v === "Paper only" && m === "paper";
	}, row = F.countries.find((x) => x.id === u.country);
	return {
		web: on("Trader web app"),
		mobile: on("Android and iOS apps"),
		backtest: on("Backtesting", "Backtesting"),
		settings: F.product["Strategy settings"] !== false,
		ai: on("AI scoring", "AI scoring"),
		options: on("Options", "Buying options"),
		mobileLive: F.product["Mobile live trading"] !== false,
		automation: {
			full: !!F.product["Fully automated"],
			ask: !!F.product["Ask me first"],
			signals: !!F.product["Signals only"]
		},
		askMobile: {
			paper: flag("ask-mobile", "paper"),
			live: flag("ask-mobile", "live")
		},
		half: {
			paper: flag("half-size", "paper"),
			live: flag("half-size", "live")
		},
		markets: Object.fromEntries([
			"Equities",
			"Futures",
			"Options",
			"Forex",
			"Crypto",
			"Commodities",
			"Bonds"
		].map((a) => [a, a === "Options" && !on("Options", "Buying options") ? "Off" : row?.[a] ?? "Paper"]))
	};
}
/** Why this app may only view, stop and close, or an empty string. Nobody is ever locked out of closing a position. */
function viewOnly(s, f, app, version) {
	if (!f[app]) return `Your firm has switched off the ${app === "web" ? "web" : "mobile"} app for new trades`;
	return app === "mobile" && s.firm.brand.minVersion && Number(version.split(".")[0]) < Number(s.platform.latest.split(".")[0]) ? "Update the app to start trades again" : "";
}
/** Every reason a new entry can be refused by people, not prices. Exits and protective stops never come here. */
function refuse(s, u, automation, sid, iid, mode) {
	const P = s.platform, F = s.firm, i = INS[iid], c = F.controls[u.id] ?? {}, reg = P.registry.find((r) => r.id === sid), offer = F.offers.find((o) => o.id === sid), firm = P.firms.find((f) => f.id === s.mine), place = F.countries.find((x) => x.id === u.country)?.[i.asset] ?? "Paper";
	if (c.state === "Suspended") return "Your account is suspended. Contact support.";
	if (c.state === "Exits only") return "Your firm allows exits only on this account";
	if (firm?.state === "Suspended") return "Trading is paused for this firm";
	if (s.linkLost) return "The link to the platform is lost";
	if (F.firmStop.level > 0 && (F.firmStop.scope === "Whole firm" || F.firmStop.scope === STRAT[sid].name)) return "Your firm has stopped trading";
	for (const x of P.stops) if (x.state === "Active" && (x.kind === "Whole platform" || x.kind === "Firm" && x.target === firm?.name || x.kind === "Strategy version" && reg && x.target === `${reg.name} ${reg.version}` || x.kind === "Market" && x.target === coverage(iid) || x.kind === "Venue" && mode === "live" && F.connections.some((k) => k.name === x.target))) return `Stopped by operations: ${x.target}`;
	if (P.feeds.some((f) => !f.on)) return "The price feed is switched off";
	if (reg?.stage === "Retired") return "This strategy is retired";
	if (offer?.state === "Paused") return "Your firm has paused this strategy";
	if (place === "Off" || place === "Not allowed") return `${i.asset} is not available in ${u.country}`;
	if (i.asset === "Options" && !features(s, u).options) return "Options are switched off by your firm";
	if (!F.product[{
		full: "Fully automated",
		ask: "Ask me first",
		signals: "Signals only"
	}[automation]]) return "Your firm does not allow this kind of automation";
	return mode === "live" ? notLive(s, u, sid, i.asset) : "";
}
/** What must be true before this person may trade this strategy live. */
function notLive(s, u, sid, asset) {
	const P = s.platform, F = s.firm, firm = P.firms.find((f) => f.id === s.mine), offer = F.offers.find((o) => o.id === sid), row = F.countries.find((x) => x.id === u.country);
	if (firm?.state !== "Live") return "Your firm is not open for live trading yet";
	if (P.registry.find((r) => r.id === sid)?.stage !== "Approved") return "This strategy is not approved for live trading yet";
	if (offer?.state !== "Active" || !offer.countries.includes(u.country)) return `Your firm does not offer this strategy in ${u.country}`;
	if (F.connections.every((k) => !k.on)) return "The broker connection is switched off by your firm";
	if (u.kyc !== "verified") return "Finish your identity check first";
	if (u.accepted < F.disclosures[0].version) return "Accept the latest risk disclosure first";
	if (F.controls[u.id]?.mode !== "Live") return "Your firm must approve live access for your account first";
	if (asset ? row?.[asset] !== "Live" : !STRAT[sid].markets.some((a) => row?.[a] === "Live")) return asset ? `${asset} is paper only in ${u.country}` : `No market for this strategy is live in ${u.country}`;
	return "";
}
function ceilings(s, u, asset) {
	const own = s.firm.controls[u.id]?.limits ?? {}, d = s.firm.policy.defaults, top = s.firm.policy.ceilings, out = {};
	for (const k of Object.keys(top)) out[k] = k === "ordersPerSec" ? top[k] : Math.min(top[k], own[k] ?? ([
		"perDayPct",
		"drawdownPct",
		"grossX"
	].includes(k) ? d[k] : top[k]));
	const firm = s.platform.firms.find((f) => f.id === s.mine);
	if (firm) out.perDayPct = Math.min(out.perDayPct, firm.ceilings.perDayPct);
	const c = asset ? s.platform.ceilings[asset] : void 0;
	if (c) {
		out.perTradePct = Math.min(out.perTradePct, c[0]);
		out.perDayPct = Math.min(out.perDayPct, c[1]);
		out.marketPct = Math.min(out.marketPct, c[2] / out.grossX * 100);
		return {
			...out,
			maxAge: Math.max(5, c[5])
		};
	}
	return out;
}
// server/commands.ts
var Refused = class extends Error {};
var no = (m) => {
	throw new Refused(m);
}, need = (ok, m = "That request was not understood.") => {
	if (!ok) no(m);
};
var list = (v, from, min = 0) => {
	need(Array.isArray(v) && v.length >= min && new Set(v).size === v.length && v.every((x) => from.includes(x)));
	return v;
};
var num = (v, lo, hi, name) => {
	need(typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi, `${name} must be between ${lo.toLocaleString("en-IN")} and ${hi.toLocaleString("en-IN")}.`);
	return v;
};
var strat = (v) => {
	need(typeof v === "string" && Object.hasOwn(STRAT, v));
	return STRAT[v];
};
var ASSETS = [
	"Equities",
	"Futures",
	"Options",
	"Forex",
	"Crypto",
	"Commodities",
	"Bonds"
];
var LIMIT_NAMES = [
	"perTradePct",
	"perDayPct",
	"drawdownPct",
	"grossX",
	"marketPct",
	"maxOpen",
	"ordersPerSec"
];
/** Rebuilds the setup from known fields only, so nothing unexpected from a browser is ever stored. */
function cleanConfig(v, old) {
	need(v && typeof v === "object");
	const methods = list(v.methods, [
		"Statistical",
		"Technical",
		"AI"
	], 1), one = (x, a) => {
		need(a.includes(x));
		return x;
	};
	return {
		version: old.version,
		savedAt: old.savedAt,
		markets: list(v.markets, ASSETS, 1),
		styles: list(v.styles, [
			"Intraday",
			"Swing",
			"Positional",
			"Multi-timeframe"
		], 1),
		capital: num(v.capital, 1e4, 1e10, "Capital"),
		reservePct: num(v.reservePct, 0, 90, "Unused capital"),
		methods,
		minAgree: Math.round(num(v.minAgree, 1, 3, "Methods agreeing")),
		minScore: num(v.minScore, 0, 1, "AI score"),
		onDisagree: one(v.onDisagree, ["abstain", "half"]),
		automation: one(v.automation, [
			"full",
			"ask",
			"signals"
		]),
		limits: Object.fromEntries(LIMIT_NAMES.map((k) => [k, num(v.limits?.[k], .01, FIRM_LIMITS[k], "Each limit")])),
		overnight: !!v.overnight,
		skipEvents: !!v.skipEvents,
		useAI: !!v.useAI
	};
}
var looser = (a, b) => b.capital > a.capital || LIMIT_NAMES.some((k) => b.limits[k] > a.limits[k]);
/** Every action a trader's app can ask for. The server checks each one again. Stopping and closing are always allowed. */
var COMMANDS = {
	stop: ({ e }, [lv]) => {
		need([
			1,
			2,
			3
		].includes(lv));
		if (e.control.level && lv < e.control.level) no("A stronger stop is already active.");
		e.stop(lv, [
			"",
			"Pause new entries",
			"Pause and cancel waiting orders",
			"Pause, cancel and close positions"
		][lv]);
	},
	resume: ({ e, proof }) => {
		need(proof("resume"), "Confirm with the code from your email first.");
		e.resume();
	},
	closePosition: ({ e }, [id, m]) => {
		need(Object.hasOwn(INS, id) && ["paper", "live"].includes(m));
		return e.closePosition(id, m);
	},
	approve: ({ e, app, scene, who }, [id]) => {
		const a = e.approvals.find((x) => x.id === id), f = features(scene, who);
		if (a && app === "mobile") {
			if (!f.askMobile[a.mode]) no("Approving ideas on the phone is switched off. Use the web app.");
			if (a.mode === "live" && !f.mobileLive) no("Your firm allows live trading only in the web app.");
		}
		return e.approve(String(id));
	},
	skip: ({ e }, [id]) => e.skip(String(id)),
	markRead: ({ e }) => e.markRead(),
	setAccounts: ({ e }, [off]) => e.setAccounts(list(off, [...new Set(INSTRUMENTS.map((i) => i.account))])),
	setMode: ({ e, who, scene, proof, room, app }, [id, m]) => {
		const s = strat(id), st = e.strategies[s.id];
		need([
			"off",
			"paper",
			"live",
			"paused"
		].includes(m));
		if (m === st.mode) return;
		if (m === "paused") need(["paper", "live"].includes(st.mode), "This strategy is not running.");
		if (scene.firm.controls[who.id]?.state === "Suspended" && ["paper", "live"].includes(m)) no("Your account is suspended. Contact support.");
		if (m === "live" && app === "mobile" && !features(scene, who).mobileLive) no("Your firm allows live trading only in the web app.");
		if (m === "live") {
			const why = notLive(scene, who, s.id) || room(s.id);
			if (why) no(`${why}.`);
			if (!(st.mode === "paused" && st.was === "live")) {
				const miss = e.readiness(s.id).find((r) => !r.ok);
				if (miss) no(`Not ready for live: ${miss.label.toLowerCase()}, now ${miss.value}.`);
				need(proof("live"), "Confirm with the code from your email first.");
			}
		}
		e.setMode(s.id, m);
	},
	saveParams: ({ e, scene, who }, [id, p]) => {
		const s = strat(id), out = {};
		need(features(scene, who).settings, "Your firm does not allow changes to strategy settings.");
		for (const x of s.params) out[x.key] = num(p?.[x.key], x.min, x.max, x.label);
		return e.saveParams(s.id, out);
	},
	saveConfig: ({ e, proof, setupDone, finishSetup, scene, who }, [v]) => {
		const c = cleanConfig(v, e.config), f = features(scene, who);
		if (setupDone() && looser(e.config, c)) need(proof("raise"), "Confirm with the code from your email first.");
		const shut = c.markets.find((a) => ["Off", "Not allowed"].includes(f.markets[a]) && !e.config.markets.includes(a));
		if (shut) no(`${shut} is not available in ${who.country}.`);
		if (!f.automation[c.automation] && c.automation !== e.config.automation) no("Your firm does not allow this kind of automation.");
		if (c.onDisagree === "half" && !f.half.paper && !f.half.live) c.onDisagree = "abstain";
		if (!f.ai && c.useAI) {
			c.useAI = false;
			if (c.methods.length > 1) c.methods = c.methods.filter((x) => x !== "AI");
		}
		e.saveConfig(c);
		finishSetup();
	},
	/** Works only while the mock broker is in use. */
	fault: ({ e }, [k, v]) => {
		const f = e.broker instanceof MockBroker ? e.broker.faults : no("There is no simulator on a real broker.");
		if (k === "offline" || k === "slow") f[k] = v === true;
		else if ([
			"loseNext",
			"partialNext",
			"rejectNext"
		].includes(k)) f[k] = Math.min(5, f[k] + 1);
		else no("Unknown test.");
	}
};
/** Still possible when an app may only view: stop, pause, skip, close and read. */
var ALWAYS = (name, args) => [
	"stop",
	"closePosition",
	"skip",
	"markRead"
].includes(name) || name === "setMode" && ["off", "paused"].includes(String(args[1]));
var blockedFor = (c) => viewOnly(c.scene, features(c.scene, c.who), c.app, c.version);
STRATEGIES.map((s) => s.id);
// server/tokens.js
var sign = (secret, body) => createHmac("sha256", secret).update(`ticket:${body}`).digest("base64url");
function openTicket(secret, t, kind, now) {
	const [b, s] = String(t ?? "").split(".");
	if (!b || !s) return null;
	const a = Buffer.from(sign(secret, b)), c = Buffer.from(s);
	if (a.length !== c.length || !timingSafeEqual(a, c)) return null;
	const d = JSON.parse(Buffer.from(b, "base64url"));
	return d.k === kind && d.e > now ? d : null;
}
// server/worker.ts
var SECTIONS = [
	"config",
	"strategies",
	"positions",
	"approvals",
	"control",
	"tally",
	"accountsOff"
], MIN = 6e4;
/** Runs every trader's engine on one shared market, all day, whether or not anyone has the app open. Only one worker can run for each database. */
var Worker = class {
	s;
	opts;
	md;
	model;
	accounts = /* @__PURE__ */ new Map();
	scene;
	rev = "";
	timers = [];
	busy = false;
	saving = null;
	used = /* @__PURE__ */ new Map();
	started = 0;
	stepMs = 0;
	stepOrders = 0;
	ready = false;
	linkAt = 0;
	stats = {
		day: 0,
		orders: 0,
		rejected: {},
		decisions: {},
		gates: {},
		duplicates: 0
	};
	perMin = [];
	reply = [];
	speed;
	constructor(s, opts = {}) {
		this.s = s;
		this.opts = opts;
		this.speed = Math.max(1, Math.min(60, Number(s.env.MARKET_SPEED) || 1));
	}
	get now() {
		return this.s.now();
	}
	async start() {
		await this.s.init();
		if (!await this.s.store.lock()) throw new Error("Another trading worker already runs on this database.");
		this.started = this.now;
		const m = await this.s.store.doc("market");
		this.md = new MockExchange(m ? m.data.md.t : this.now, this.opts.seed ?? 1 + Math.floor(Math.random() * 1e6), m ? 0 : 320);
		if (m) this.md.load(m.data.md);
		this.model = m?.data.model ?? trainOnMock(this.md.now());
		this.linkAt = this.now;
		await this.scan();
		for (const a of await this.s.store.accounts()) {
			const u = await this.s.store.user(a.user_id);
			if (u) this.open(u, a.data);
		}
		this.ready = true;
		if (this.opts.manual) return this;
		const every = (ms, f, name) => this.timers.push(setInterval(() => {
			Promise.resolve().then(f).catch((e) => console.error(`${name} failed:`, e.message));
		}, ms));
		every(1e3, () => this.beat(), "Trading step");
		every(2e3, () => this.scan(), "Reading controls");
		every(1e4, () => this.saving ? void 0 : this.save(), "Saving");
		every(5e3, () => this.report(), "Status");
		every(3e4, () => this.sweep(), "Session check");
		if (this.s.env.PLATFORM_URL) {
			every(1e4, () => this.link(), "Platform link");
			await this.link().catch((e) => console.error("Platform link failed:", e.message));
		}
		return this;
	}
	/** Reads what staff changed. A stop from the firm or operations reaches every account within two seconds. */
	async scan() {
		const { world, env } = this.s, [p, f] = [await world.read("platform"), await world.read("firm")], linkLost = !!env.PLATFORM_URL && this.now - this.linkAt > 15 * MIN, rev = `${p.rev}.${f.rev}.${linkLost}`;
		if (rev !== this.rev) {
			this.rev = rev;
			this.scene = {
				platform: p.data,
				firm: f.data,
				mine: world.mine,
				linkLost
			};
			for (const a of this.accounts.values()) this.applyStops(a);
		}
		for (const u of await this.s.store.users()) {
			const a = this.accounts.get(u.id);
			if (a) Object.assign(a.who, {
				country: u.country,
				kyc: u.kyc,
				accepted: u.accepted
			});
		}
	}
	applyStops(a) {
		const F = this.scene.firm, P = this.scene.platform, f = features(this.scene, a.who), bad = !f.ai || P.models.some((m) => m.id.startsWith("scorer") && m.stage === "Safe mode");
		a.e.halfOk = (m) => f.half[m];
		a.e.model = bad ? null : this.model;
		for (const id of [...a.e.approvals]) if (this.why(a, id.strategy, id.instrument, id.mode)) a.e.skip(id.id);
		const hard = [F.firmStop.level >= 2 ? `f${F.firmStop.at}` : "", ...P.stops.filter((s) => s.state === "Active" && s.level >= 2).map((s) => s.id)].filter(Boolean).join();
		if (hard && hard !== a.stopKey) {
			const n = a.e.cancelWaiting((o) => !!this.why(a, o.strategy, o.instrument, "live"));
			if (n) {
				a.e.note("Critical", "stop", "Waiting orders cancelled by your firm", `${n} waiting ${n === 1 ? "order was" : "orders were"} cancelled. Protective stops stay active.`, "/orders");
				a.dirty = true;
			}
		}
		a.stopKey = hard;
	}
	why(a, sid, iid, m) {
		const firm = this.scene.platform.firms.find((f) => f.id === this.scene.mine);
		if (m === "live" && firm && this.stepOrders >= firm.ceilings.orders) return "Your firm's order limit is reached for this moment";
		return refuse(this.scene, a.who, a.e.config.automation, sid, iid, m);
	}
	open(u, saved) {
		const have = this.accounts.get(u.id);
		if (have) return have;
		const b = new MockBroker(this.md, new Rng(1 + Math.floor(Math.random() * 1e9))), e = new Engine(this.md, b), who = {
			id: u.id,
			country: u.country,
			kyc: u.kyc,
			accepted: u.accepted ?? 0
		};
		const a = {
			who,
			e,
			b,
			setup: false,
			dirty: false,
			clients: /* @__PURE__ */ new Set(),
			sent: {},
			points: {
				paper: 0,
				live: 0
			},
			stopKey: "",
			automation: () => e.config.automation
		};
		if (saved) {
			b.load(saved.broker);
			e.load(saved.engine);
			a.setup = saved.setup;
		}
		e.model = this.model;
		e.guard = (s, i, m) => this.why(a, s, i, m);
		e.caps = (asset) => ceilings(this.scene, who, asset);
		const submit = b.submit.bind(b);
		b.submit = (o) => {
			this.count();
			this.stats.orders++;
			this.stepOrders++;
			const min = Math.floor(this.now / MIN) * MIN, last = this.perMin[this.perMin.length - 1];
			if (last?.[0] === min) last[1]++;
			else this.perMin.push([min, 1]);
			if (this.perMin.length > 90) this.perMin.shift();
			submit(o);
		};
		this.accounts.set(u.id, a);
		this.applyStops(a);
		return a;
	}
	count() {
		const d = Math.floor((this.now + 198e5) / 864e5);
		if (this.stats.day !== d) this.stats = {
			day: d,
			orders: 0,
			rejected: {},
			decisions: {},
			gates: {},
			duplicates: 0
		};
	}
	/** One second of real time. The market moves first, then brokers answer, then every engine thinks. */
	beat(minutes = this.speed) {
		if (this.busy || !this.ready) return;
		this.busy = true;
		const t0 = performance.now(), closed = {}, live = [...this.accounts.values()].filter((a) => a.setup);
		try {
			for (let k = 0; k < minutes; k++) {
				this.stepOrders = 0;
				const bar = this.md.step();
				if (bar) for (const id of Object.keys(INS)) {
					const c = this.md.candles(id, 1)[0];
					(closed[id] ??= []).push([
						c.t,
						c.o,
						c.h,
						c.l,
						c.c,
						c.v
					]);
				}
				for (const a of live) {
					const n = a.e.decisions[0], last = a.e.orders[0], r = a.e.orders.filter((o) => o.state === "Rejected").length;
					try {
						a.b.step();
						a.e.tick(bar);
					} catch (err) {
						console.error(`Account ${a.who.id} failed and is stopped:`, err.message);
						if (!a.e.control.level) a.e.stop(1, "The engine met an error", true);
					}
					if (bar || a.e.decisions[0] !== n || a.e.orders[0] !== last) a.dirty = true;
					this.learn(a, n, r);
				}
			}
		} finally {
			this.stepMs = performance.now() - t0;
			this.busy = false;
		}
		this.reply.push([this.now, this.stepMs]);
		if (this.reply.length > 90) this.reply.shift();
		this.push({
			type: "tick",
			...this.md.pulse(),
			closed
		});
	}
	learn(a, before, rejected) {
		this.count();
		for (const d of a.e.decisions) {
			if (d === before) break;
			this.stats.decisions[d.decision] = (this.stats.decisions[d.decision] ?? 0) + 1;
			for (const g of d.gates) if (g.state !== "skip") this.stats.gates[g.name] = (this.stats.gates[g.name] ?? 0) + 1;
		}
		const r = a.e.orders.filter((o) => o.state === "Rejected");
		for (const o of r.slice(0, Math.max(0, r.length - rejected))) {
			const w = o.reason ?? "Other";
			this.stats.rejected[w] = (this.stats.rejected[w] ?? 0) + 1;
		}
	}
	parts(a) {
		const e = a.e, o = {};
		for (const k of SECTIONS) o[k] = e[k];
		const b = (m) => {
			const { curve: _c, ...x } = e.books[m];
			return x;
		};
		return {
			...o,
			orders: e.orders.slice(0, 160),
			trades: e.trades.slice(0, 400),
			events: e.events.slice(0, 120),
			decisions: e.decisions.slice(0, 80),
			refusals: e.refusals.slice(0, 40),
			latest: Object.fromEntries(Object.entries(e.latest).filter(([k]) => !k.endsWith("|refused"))),
			books: {
				paper: b("paper"),
				live: b("live")
			},
			meta: {
				setup: a.setup,
				features: features(this.scene, a.who),
				viewOnly: {
					web: viewOnly(this.scene, features(this.scene, a.who), "web", ""),
					minMobile: this.scene.firm.brand.minVersion ? this.scene.platform.latest : ""
				},
				stale: e.staleIds(),
				faults: a.b.faults,
				book: { duplicates: a.b.duplicatesBlocked },
				limits: e.limitsFor(),
				caps: e.caps(),
				hasModel: !!e.model,
				drift: e.modelDrift(),
				speed: this.speed,
				access: Object.fromEntries(Object.keys(STRAT).map((s) => [s, this.access(a, s)]))
			}
		};
	}
	access(a, sid) {
		for (const i of Object.values(INS)) if (STRAT[sid].markets.includes(i.asset)) {
			if (!this.why(a, sid, i.id, "live")) return "";
		}
		return this.why(a, sid, Object.values(INS).find((i) => STRAT[sid].markets.includes(i.asset)).id, "live");
	}
	changed(a) {
		const out = {};
		for (const [k, v] of Object.entries(this.parts(a))) {
			const s = JSON.stringify(v);
			if (a.sent[k] !== s) {
				a.sent[k] = s;
				out[k] = v;
			}
		}
		return out;
	}
	curves(a) {
		const out = {};
		for (const m of ["paper", "live"]) {
			const c = a.e.books[m].curve, i = c.findLastIndex((x) => x[0] <= a.points[m]);
			if (i < c.length - 1) {
				out[m] = c.slice(i + 1);
				a.points[m] = c[c.length - 1][0];
			}
		}
		return out;
	}
	push(tick) {
		const all = JSON.stringify(tick);
		for (const a of this.accounts.values()) if (a.clients.size) {
			const c = this.changed(a), v = this.curves(a), msg = Object.keys(c).length || Object.keys(v).length ? JSON.stringify({
				type: "acc",
				parts: c,
				curve: v
			}) : "";
			for (const ws of a.clients) {
				if (ws.bufferedAmount > 4e6) {
					ws.close(1013, "Too slow");
					continue;
				}
				ws.send(all);
				if (msg) ws.send(msg);
			}
		}
	}
	flush(a) {
		const c = this.changed(a), v = this.curves(a);
		if (Object.keys(c).length || Object.keys(v).length) {
			const m = JSON.stringify({
				type: "acc",
				parts: c,
				curve: v
			});
			for (const ws of a.clients) ws.send(m);
		}
	}
	snapshot(a) {
		this.flush(a);
		return JSON.stringify({
			type: "snap",
			md: this.md.save(),
			model: this.model,
			parts: this.parts(a),
			curve: {
				paper: a.e.books.paper.curve,
				live: a.e.books.live.curve
			}
		});
	}
	/** Runs one command for one person. Used by the socket and by tests. */
	command(a, name, args, proof, app = "web", version = "1.0.0") {
		if (!Object.hasOwn(COMMANDS, name) || !Array.isArray(args) || args.length > 4) throw new Refused("Unknown request.");
		let spent = "";
		const ctx = {
			app,
			version,
			e: a.e,
			who: a.who,
			scene: this.scene,
			setupDone: () => a.setup,
			finishSetup: () => {
				a.setup = true;
			},
			room: (sid) => this.room(a, sid),
			proof: (needs) => {
				const t = openTicket(this.s.secret, proof, "proof", this.now), words = {
					resume: "resume trading",
					live: "go live",
					raise: "raise a limit or capital"
				}[needs];
				if (!t || t.u !== a.who.id || t.a !== words || this.used.has(t.n)) return false;
				spent = t.n;
				return true;
			}
		};
		const shut = ALWAYS(name, args) ? "" : blockedFor(ctx);
		if (shut) throw new Refused(`${shut}. You can still stop trading and close positions.`);
		const r = COMMANDS[name](ctx, args);
		if (spent) this.used.set(spent, this.now + 10 * MIN);
		a.dirty = true;
		return r ?? "";
	}
	/** The firm can cap how much client money follows one strategy. */
	room(a, sid) {
		const cap = this.scene.firm.offers.find((o) => o.id === sid)?.cap ?? 0, share = (x) => {
			const n = Object.entries(x.e.strategies).filter(([k, s]) => s.mode === "live" || x === a && k === sid).length;
			return x.e.config.capital / Math.max(1, n);
		};
		let sum = share(a);
		for (const x of this.accounts.values()) if (x !== a && x.e.strategies[sid].mode === "live") sum += share(x);
		if (sum > cap) return "Your firm's capital cap for this strategy is full";
		const lim = this.scene.platform.firms.find((f) => f.id === this.scene.mine)?.ceilings.capital ?? 1e400;
		let all = a.e.config.capital;
		for (const x of this.accounts.values()) if (x !== a && Object.values(x.e.strategies).some((s) => s.mode === "live")) all += x.e.config.capital;
		return all > lim ? "Your firm's total live capital is full" : "";
	}
	attach(server) {
		const allow = (this.s.env.APP_ORIGIN ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).filter(Boolean), prod = this.s.env.NODE_ENV === "production", wss = new WebSocketServer({
			noServer: true,
			maxPayload: 65536,
			perMessageDeflate: { threshold: 2048 }
		});
		server.on("upgrade", (q, sock, head) => {
			if (q.url?.split("?")[0] !== "/live") return sock.destroy();
			const o = q.headers.origin;
			if (prod && (!o || !allow.includes(o))) {
				sock.write("HTTP/1.1 403 Forbidden\r\n\r\n");
				return sock.destroy();
			}
			wss.handleUpgrade(q, sock, head, (ws) => wss.emit("connection", ws));
		});
		wss.on("connection", (ws) => {
			ws.alive = true;
			ws.used = 0;
			ws.on("pong", () => {
				ws.alive = true;
			});
			ws.on("error", () => ws.terminate());
			const late = setTimeout(() => ws.close(4401, "No pass"), 1e4);
			ws.on("close", () => {
				clearTimeout(late);
				this.accounts.get(ws.uid ?? "")?.clients.delete(ws);
			});
			ws.on("message", (raw) => {
				this.hear(ws, String(raw), late).catch((e) => {
					console.error("Socket message failed:", e.message);
					ws.close(1011, "Error");
				});
			});
		});
		this.timers.push(setInterval(() => {
			for (const ws of wss.clients) {
				ws.used = 0;
				if (!ws.alive) ws.terminate();
				else {
					ws.alive = false;
					ws.ping();
				}
			}
		}, 2e4));
		return wss;
	}
	async hear(ws, raw, late) {
		let m;
		try {
			m = JSON.parse(raw);
		} catch {
			return ws.close(1003, "Not JSON");
		}
		if (!ws.uid) {
			const t = m?.type === "hello" && openTicket(this.s.secret, m.pass, "live", this.now);
			if (!t || !await this.s.store.sessionAlive(t.s)) return ws.close(4401, "Sign in again");
			const u = await this.s.store.user(t.u);
			if (!u) return ws.close(4401, "Sign in again");
			clearTimeout(late);
			const a = this.open(u);
			if (a.clients.size >= 6) a.clients.values().next().value?.close(4409, "Too many windows");
			ws.uid = u.id;
			ws.sid = t.s;
			ws.app = m.app === "mobile" ? "mobile" : "web";
			ws.version = String(m.version ?? "0").slice(0, 12);
			ws.send(this.snapshot(a));
			a.clients.add(ws);
			return;
		}
		const a = this.accounts.get(ws.uid);
		if (!a || typeof m?.id !== "number") return;
		if (++ws.used > 120) return ws.send(JSON.stringify({
			id: m.id,
			error: "Too many requests. Wait a moment."
		}));
		try {
			const r = this.command(a, String(m.cmd), m.args ?? [], m.proof, ws.app, ws.version);
			if (this.s.env.SAVE_EACH !== "false") await this.save();
			this.flush(a);
			ws.send(JSON.stringify({
				id: m.id,
				result: r
			}));
		} catch (e) {
			if (!(e instanceof Refused)) console.error("Command failed:", m.cmd, e);
			ws.send(JSON.stringify({
				id: m.id,
				error: e instanceof Refused ? e.message : "That did not work. Nothing was changed."
			}));
		}
	}
	summary(a) {
		const m = Object.values(a.e.strategies).some((s) => s.mode === "live" || s.was === "live") || a.e.open("live").length ? "live" : "paper", L = a.e.limitsFor(), C = a.e.config.capital, d = a.e.dayPnl(m);
		return {
			mode: m,
			strategies: Object.entries(a.e.strategies).filter(([, s]) => s.mode === "live" || s.mode === "paper").map(([k]) => k),
			capital: C,
			today: Number((d / C * 100).toFixed(2)),
			limitUsed: Math.max(0, Math.round(-d / (C * L.perDayPct) * 1e4)),
			stopped: !!a.e.blocked(m),
			paperDays: Math.max(0, ...Object.values(a.e.strategies).map((s) => s.mode === "live" ? 20 : Math.min(20, s.paperDays))),
			positions: a.e.positions.length
		};
	}
	rows() {
		const saved = this.now;
		return [...this.accounts.values()].filter((a) => a.dirty).map((a) => {
			a.dirty = false;
			return {
				user_id: a.who.id,
				data: {
					broker: a.b.save(),
					engine: a.e.save(),
					setup: a.setup
				},
				summary: this.summary(a),
				saved
			};
		});
	}
	async save() {
		while (this.saving) await this.saving;
		const run = async () => {
			const rev = (await this.s.store.docRevs(["market"])).market ?? 0, data = this.rows();
			try {
				await this.s.store.saveAccounts(data);
				await this.s.store.putDoc("market", {
					md: this.md.save(),
					model: this.model
				}, rev);
			} catch (e) {
				for (const d of data) {
					const a = this.accounts.get(d.user_id);
					if (a) a.dirty = true;
				}
				throw e;
			}
		};
		this.saving = run().finally(() => {
			this.saving = null;
		});
		await this.saving;
	}
	/** Feeds the operations console. */
	async report() {
		this.count();
		let dup = 0, watching = 0;
		const unknown = [];
		for (const a of this.accounts.values()) {
			dup += a.b.duplicatesBlocked;
			watching += a.clients.size;
			for (const o of a.e.orders) if (o.state === "Unknown") unknown.push({
				id: `${a.who.id.slice(0, 8)}-${o.id}`,
				item: `${INS[o.instrument].name} ${o.side.toLowerCase()} ${o.qty}`,
				t: this.now - (a.e.ticks - o.sentAt) * 1e3 / this.speed
			});
		}
		const { day: _d, ...today } = this.stats, data = {
			t: this.now,
			up: this.now - this.started,
			market: this.md.now(),
			label: this.md.label,
			accounts: [...this.accounts.values()].filter((a) => a.setup).length,
			watching,
			stepMs: Number(this.stepMs.toFixed(1)),
			orders: this.perMin,
			reply: this.reply,
			today: {
				...today,
				duplicates: dup
			},
			unknown: unknown.slice(0, 200),
			feedAge: Math.max(...Object.keys(INS).map((i) => this.md.quote(i).age)),
			link: this.s.env.PLATFORM_URL ? this.scene.linkLost ? "Lost" : "Connected" : "Not needed"
		};
		const o = await this.s.store.doc("live");
		await this.s.store.putDoc("live", data, o?.rev ?? 0);
		for (const [k, t] of this.used) if (t < this.now) this.used.delete(k);
	}
	/** Signing out, or losing a session, also ends the live connection. */
	async sweep() {
		for (const a of this.accounts.values()) for (const ws of [...a.clients]) if (!await this.s.store.sessionAlive(ws.sid)) ws.close(4401, "Signed out");
		for (const [id, a] of this.accounts) if (!await this.s.store.user(id)) {
			for (const ws of a.clients) ws.close(4401, "Account closed");
			this.accounts.delete(id);
		}
	}
	/** A firm with its own server tells the platform it is alive, and collects the platform's stops, ceilings and approvals. */
	async link() {
		const { env, world, store } = this.s, live = [...this.accounts.values()].filter((a) => this.scene.firm.controls[a.who.id]?.mode === "Live").length, r = await fetch(`${env.PLATFORM_URL.replace(/\/$/, "")}/api/link`, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Origin: env.PLATFORM_URL.replace(/\/$/, "")
			},
			body: JSON.stringify({
				firm: world.mine,
				key: env.PLATFORM_KEY,
				status: {
					live,
					version: "1.0"
				}
			}),
			signal: AbortSignal.timeout(8e3)
		});
		if (!r.ok) throw new Error(`the platform answered ${r.status}`);
		const { platform } = await r.json();
		this.linkAt = this.now;
		const old = await world.read("platform");
		if (JSON.stringify({
			...old.data,
			firms: old.data.firms.map((f) => ({
				...f,
				lastSeen: 0
			}))
		}) !== JSON.stringify({
			...platform,
			firms: platform.firms.map((f) => ({
				...f,
				lastSeen: 0
			}))
		})) await store.putDoc("platform", platform, old.rev);
	}
	async stop() {
		for (const t of this.timers) clearInterval(t);
		this.timers = [];
		if (!this.ready) return;
		this.ready = false;
		await this.save();
		await this.s.store.unlock();
	}
};
// server/practice.ts
var SAVE_MS = 3e4, SCAN_MS = 15e3, REPORT_MS = 15e3, MOST = 720;
/** The database returns the same values in another order, so the order of names must not matter. */
var sorted = (_k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v;
var tag = (v) => createHash("sha256").update(JSON.stringify(v, sorted) ?? "").digest("base64url").slice(0, 12);
/**
* Practice trading for hosts that only run code during a request, such as Vercel. Mock market and mock broker only.
* There is no clock running: each request moves the market on to the present minute, then answers.
* The market and engines continue exactly from their saved numbers, so any copy of this code reaches the same result.
*/
var Practice = class extends Worker {
	at = 0;
	savedAt = 0;
	scanAt = 0;
	reportAt = 0;
	market = -1;
	revs = "";
	line = Promise.resolve();
	/** One request at a time, in this copy and across all copies. */
	turn(f) {
		const go = this.line.then(() => this.s.init()).then(() => this.s.store.alone(async () => {
			try {
				return await f();
			} catch (e) {
				if (!(e instanceof Refused)) this.market = -1;
				throw e;
			}
		}));
		this.line = go.catch(() => {});
		return go;
	}
	async fresh() {
		const r = await this.s.store.docRevs([
			"market",
			"firm",
			"platform"
		]), revs = `${r.firm}.${r.platform}`;
		let first = false;
		if (this.market < 0 || (r.market ?? 0) !== this.market) {
			const m = await this.s.store.doc("market");
			first = !m;
			this.accounts.clear();
			this.md = new MockExchange(m ? m.data.md.t : this.now, 1 + Math.floor(Math.random() * 1e6), m ? 0 : 320);
			if (m) this.md.load(m.data.md);
			this.model = m?.data.model ?? trainOnMock(this.md.now());
			this.at = m?.data.at ?? this.now;
			this.savedAt = this.at;
			this.used = new Map(m?.data.used ?? []);
			if (m?.data.stats) this.stats = m.data.stats;
			this.linkAt = this.now;
			await this.scan();
			this.scanAt = this.now;
			for (const a of await this.s.store.accounts()) {
				const u = await this.s.store.user(a.user_id);
				if (u) this.open(u, a.data);
			}
			this.market = m?.rev ?? 0;
			this.ready = true;
			if (!this.started) this.started = this.now;
		} else if (revs !== this.revs || this.now - this.scanAt > SCAN_MS) {
			await this.scan();
			this.scanAt = this.now;
		}
		this.revs = revs;
		const s = Math.floor((this.now - this.at) / 1e3);
		if (s > 0) {
			const n = Math.min(MOST, s * this.speed);
			this.beat(n);
			this.at += s * 1e3;
		}
		if (first || s > 60 || this.now - this.savedAt > SAVE_MS) await this.save();
		if (this.now - this.reportAt > REPORT_MS) {
			this.reportAt = this.now;
			await this.report();
		}
	}
	/** Everything is written together, so another copy can continue from the same minute. */
	async save() {
		for (const a of this.accounts.values()) if (a.setup) a.dirty = true;
		const rows = this.rows();
		await this.s.store.saveAccounts(rows);
		for (const [k, t] of this.used) if (t < this.now) this.used.delete(k);
		this.market = await this.s.store.putDoc("market", {
			md: this.md.save(),
			model: this.model,
			at: this.at,
			used: [...this.used],
			stats: this.stats
		}, Math.max(0, this.market));
		if (!this.market) {
			this.market = -1;
			throw new Error("The practice market was saved by someone else at the same moment.");
		}
		this.savedAt = this.now;
	}
	person(u) {
		const a = this.open(u);
		Object.assign(a.who, {
			country: u.country,
			kyc: u.kyc,
			accepted: u.accepted ?? 0
		});
		return a;
	}
	/** Only what this screen does not have yet. */
	answer(a, x) {
		const parts = this.parts(a), have = {}, out = {}, was = x.have ?? {};
		for (const [k, v] of Object.entries(parts)) {
			have[k] = tag(v);
			if (have[k] !== was[k]) out[k] = v;
		}
		if (!x.t || !x.bar || x.t > this.md.t || x.bar < this.md.candles("NIFTYF")[0]?.t) return {
			have,
			msgs: [{
				type: "snap",
				md: this.md.save(),
				model: this.model,
				parts,
				curve: {
					paper: a.e.books.paper.curve,
					live: a.e.books.live.curve
				}
			}]
		};
		const closed = Object.fromEntries(Object.keys(INS).map((id) => [id, this.md.candles(id).filter((c) => c.t > x.bar).map((c) => [
			c.t,
			c.o,
			c.h,
			c.l,
			c.c,
			c.v
		])])), curve = Object.fromEntries(["paper", "live"].map((m) => [m, a.e.books[m].curve.filter((c) => c[0] > (x.curve?.[m] ?? 0))]));
		return {
			have,
			msgs: [{
				type: "tick",
				...this.md.pulse(),
				closed
			}, {
				type: "acc",
				parts: out,
				curve
			}]
		};
	}
	poll(u, x) {
		return this.turn(async () => {
			await this.fresh();
			return this.answer(this.person(u), x);
		});
	}
	ask(u, x) {
		return this.turn(async () => {
			await this.fresh();
			const a = this.person(u), app = x.app === "mobile" ? "mobile" : "web";
			let result, error = "";
			try {
				result = this.command(a, String(x.cmd), x.args ?? [], x.proof, app, String(x.version ?? "0").slice(0, 12));
			} catch (e) {
				if (!(e instanceof Refused)) {
					console.error("Command failed:", x.cmd, e);
					this.market = -1;
					return {
						error: "That did not work. Nothing was changed.",
						msgs: [],
						have: x.have ?? {}
					};
				}
				error = e.message;
			}
			if (!error) await this.save();
			return {
				...this.answer(a, x),
				...error ? { error } : { result }
			};
		});
	}
};
export { Practice };
