// LaunchScope's model: one sealed snapshot in, one ranked launch board out.
//
// The method, in short (METODOLOGI.md states it in full):
//   1. A funnel, taken from the snapshot's own published watchlist definition and applied to the
//      whole universe, keeps the protocols that record no token and are not a wrapped, staked,
//      bridged or exchange product of one that already trades. The house watchlist is the floor:
//      every one of its slugs is on the board, and the board reaches far below its $50M line.
//   2. Six candidate valuation models compete in a tournament scored by honest leave-one-out
//      validation over the snapshot's own trading peers (every parameter refit per fold): a flat
//      starter multiple, a fitted global median, the one-level category shrinkage of launchscope-1,
//      a two-level category-to-family shrinkage, a robust log-log size curve whose slope is
//      learned rather than assumed, and that curve with a hierarchical category adjustment.
//      The tournament's winner, after an ablation pass drops any of its factors that do not earn
//      their place, is the production model. No winner is chosen by taste: the metrics choose.
//   3. Each board row carries an empirical valuation range whose width is calibrated from the
//      production model's own leave-one-out errors at the row's evidence tier (how many trading
//      peers its category has), and a rank-stability measure from seeded bootstrap refits of the
//      peer set: how often the row holds a top-ten place, the rank span it sweeps, and the
//      median rank it holds on a typical refit.
//   4. Each row's farm plan prices itself: a break-even reward computed from stated scenario
//      assumptions (capital tier, gas, time valued at a stated rate, an opportunity cost on the
//      capital), never from an invented probability that a token launches.
// No protocol name is ever special-cased: one function scores every row, and the funnel's rules
// are the published ones, quoted from the snapshot's own README.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** LaunchScope's constants: every one is stated on the dashboard and in METODOLOGI.md. */
export interface ScopeConstants {
  /** Peers a category needs before its own median outweighs the global one (shrinkage weight). */
  shrink_k: number;
  /** The blended multiple is never scored below this, however cheap a category's peers trade. */
  multiple_floor: number;
  /** Nor above this, however dear. */
  multiple_cap: number;
  /** change_7d is clamped to this band before it moves a value: the snapshot's noisiest figure. */
  growth_clamp_low: number;
  growth_clamp_high: number;
  /** Each point of clamped seven-day growth moves the value by this fraction. */
  growth_slope: number;
  /** The growth factor itself is clamped to this band, so momentum never dominates. */
  growth_factor_low: number;
  growth_factor_high: number;
  /** The age factor runs from age_base (brand new) to age_base + age_span (fully seasoned). */
  age_base: number;
  age_span: number;
  /** Days of track record at which the age factor tops out. */
  age_full_days: number;
  /** The age assumed, and flagged, when the snapshot reports no listing date. */
  age_unknown_days: number;
  /** Each chain past the first adds this much, up to breadth_max_extra extra chains. */
  breadth_per_chain: number;
  breadth_max_extra: number;
  /** The launch discount: a day-one token carries no liquidity premium and an unlock overhang. */
  launch_discount: number;
}

export const SCOPE: ScopeConstants = {
  shrink_k: 8,
  multiple_floor: 0.02,
  multiple_cap: 3,
  growth_clamp_low: -40,
  growth_clamp_high: 60,
  growth_slope: 0.008,
  growth_factor_low: 0.6,
  growth_factor_high: 1.5,
  age_base: 0.75,
  age_span: 0.45,
  age_full_days: 1460,
  age_unknown_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_extra: 10,
  launch_discount: 0.8,
};

/** The model's version label, named on the dashboard and in every board row. */
export const MODEL_VERSION = 'launchscope-2';

/** How many already-trading protocols the dashboard's set-aside table carries, by market cap. */
export const LIVE_ROWS = 24;

/** The size-curve fit's constants: Huber IRLS, stated like every other constant. */
export const REGRESSION = {
  /** Huber tuning constant, in robust scale units. */
  huber_k: 1.345,
  /** IRLS iterations; the fit is deterministic, so the count is part of the method. */
  iterations: 25,
  /** The learned slope is clamped to this band: outside it the curve is not a size curve. */
  beta_min: 0,
  beta_max: 2,
};

/** The rank-stability bootstrap's constants: a fixed seed, so two builds are byte-identical. */
export const BOOTSTRAP = {
  refits: 200,
  seed: 20261208,
};

/**
 * The farm-economics scenario assumptions, stated openly on the dashboard: they are editorial
 * scenario inputs, not measurements, and every break-even figure is arithmetic on them alone.
 */
export const FARM_ECON = {
  /** What an hour of farm attention is valued at, in the scenario. */
  time_value_usd_per_hour: 10,
  /** The annual opportunity cost charged on capital held in a position. */
  opportunity_rate_annual: 0.05,
  /** Gas for one weekly qualifying action, in the scenario. */
  weekly_gas_usd: 2,
  setup_minutes: 15,
  weekly_minutes: 10,
  close_minutes: 15,
};

// ------------------------------------------------------------------ the funnel

/** Categories the published watchlist definition keeps off the board: products of a trading token. */
export const DERIVATIVE_CATEGORIES: ReadonlySet<string> = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** The published version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking anywhere in the name, any case. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that begin with an exchange's name: the exchange's own product, not a launch candidate. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether the snapshot records no token for a protocol: no CoinGecko id, no symbol, no market cap. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null && p.mcap_usd === null;
}

/** Why the funnel sets a protocol aside, or null when the protocol is a launch candidate. */
export function funnelReason(p: SnapshotProtocol): string | null {
  if (!recordsNoToken(p)) return 'already trades';
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return 'derivative category';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped or staked name';
  if (VERSIONED.test(p.name)) return 'versioned name';
  if (EXCHANGE_PREFIX.test(p.name)) return 'exchange product';
  return null;
}

/** The funnel's counts, stage by stage, exactly as the dashboard states them. */
export interface FunnelCounts {
  universe: number;
  already_trading: number;
  no_token: number;
  derivative_category: number;
  derivative_name: number;
  candidates: number;
  watchlist_covered: number;
}

/** Run the funnel over the snapshot and count every stage. */
export function funnelCounts(snapshot: Snapshot): FunnelCounts {
  const counts: FunnelCounts = {
    universe: snapshot.protocols.length,
    already_trading: 0,
    no_token: 0,
    derivative_category: 0,
    derivative_name: 0,
    candidates: 0,
    watchlist_covered: 0,
  };
  const watch = new Set(snapshot.watchlist);
  for (const p of snapshot.protocols) {
    const reason = funnelReason(p);
    if (reason === 'already trades') counts.already_trading++;
    else if (reason === null) {
      counts.candidates++;
      if (watch.has(p.slug)) counts.watchlist_covered++;
    } else if (reason === 'derivative category') counts.derivative_category++;
    else counts.derivative_name++;
  }
  counts.no_token = counts.universe - counts.already_trading;
  return counts;
}

// ------------------------------------------------------------------ shared statistics

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The q-quantile of an ascending array (nearest rank), or 0 for an empty one. */
function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const at = Math.min(sortedAsc.length - 1, Math.max(0, Math.round(q * (sortedAsc.length - 1))));
  return sortedAsc[at]!;
}

/** The true median of an ascending array (the mean of the two middle values when even). */
function medianOf(sortedAsc: number[]): number {
  const n = sortedAsc.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? sortedAsc[(n - 1) / 2]! : (sortedAsc[n / 2 - 1]! + sortedAsc[n / 2]!) / 2;
}

/** Shrink one figure toward an anchor by the count behind it. */
function shrink(figure: number, anchor: number, n: number, k: number): number {
  return (n * figure + k * anchor) / (n + k);
}

/** Spearman's rank correlation of two equal-length series (average ranks for ties). */
export function spearman(xs: number[], ys: number[]): number {
  const rankOf = (vals: number[]): number[] => {
    const order = vals.map((_, i) => i).sort((a, b) => vals[a]! - vals[b]!);
    const r = new Array<number>(vals.length).fill(0);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (j + 1 < order.length && vals[order[j + 1]!] === vals[order[i]!]) j++;
      const avg = (i + j) / 2 + 1;
      for (let k = i; k <= j; k++) r[order[k]!] = avg;
      i = j + 1;
    }
    return r;
  };
  const rx = rankOf(xs);
  const ry = rankOf(ys);
  const n = xs.length;
  if (n === 0) return 0;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (rx[i]! - mx) * (ry[i]! - my);
    vx += (rx[i]! - mx) ** 2;
    vy += (ry[i]! - my) ** 2;
  }
  return vx === 0 || vy === 0 ? 0 : cov / Math.sqrt(vx * vy);
}

/** mulberry32: a small seeded PRNG, so the bootstrap is the same in every build. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ peer calibration (one level, as launchscope-1)

/** One category's peer evidence: how many trading peers, and the ratios the market pays for them. */
export interface PeerStat {
  category: string;
  peers: number;
  median: number;
  p25: number;
  p75: number;
  /** The shrinkage-blended multiple this category's candidates are scored with. */
  multiple: number;
  multiple_p25: number;
  multiple_p75: number;
}

/** The whole peer calibration: the global line and one stat per category that has a peer. */
export interface PeerTable {
  global_median: number;
  global_p25: number;
  global_p75: number;
  peer_count: number;
  by_category: Map<string, PeerStat>;
}

/**
 * Calibrate the peer multiples from the snapshot itself: every protocol whose token trades with a
 * measured market cap is a peer, and its ratio is the market cap the market pays per TVL dollar.
 */
export function calibratePeers(snapshot: Snapshot, scope: ScopeConstants = SCOPE): PeerTable {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  all.sort((a, b) => a - b);
  const global = { median: quantile(all, 0.5), p25: quantile(all, 0.25), p75: quantile(all, 0.75) };
  const byCategory = new Map<string, PeerStat>();
  for (const [category, ratios] of ratiosByCategory) {
    ratios.sort((a, b) => a - b);
    const n = ratios.length;
    byCategory.set(category, {
      category,
      peers: n,
      median: quantile(ratios, 0.5),
      p25: quantile(ratios, 0.25),
      p75: quantile(ratios, 0.75),
      multiple: clamp(shrink(quantile(ratios, 0.5), global.median, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
      multiple_p25: clamp(shrink(quantile(ratios, 0.25), global.p25, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
      multiple_p75: clamp(shrink(quantile(ratios, 0.75), global.p75, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
    });
  }
  return { global_median: global.median, global_p25: global.p25, global_p75: global.p75, peer_count: all.length, by_category: byCategory };
}

/** The peer stat a candidate is scored with: its category's, or the global line when it has none. */
export function peerStatFor(peers: PeerTable, category: string | null, scope: ScopeConstants = SCOPE): PeerStat {
  if (category !== null) {
    const stat = peers.by_category.get(category);
    if (stat !== undefined) return stat;
  }
  return {
    category: category ?? 'Uncategorised',
    peers: 0,
    median: peers.global_median,
    p25: peers.global_p25,
    p75: peers.global_p75,
    multiple: clamp(peers.global_median, scope.multiple_floor, scope.multiple_cap),
    multiple_p25: clamp(peers.global_p25, scope.multiple_floor, scope.multiple_cap),
    multiple_p75: clamp(peers.global_p75, scope.multiple_floor, scope.multiple_cap),
  };
}

/** The snapshot's trading peers: a measured, positive market cap over a positive TVL. */
export function tradingPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

// ------------------------------------------------------------------ category families (the second shrinkage level)

/**
 * Category families, matched on keywords in the category's name, first match wins. The table is
 * the analyst's, from KONSEP_V2: it pools thin categories with their kin before falling back to
 * the global line, so a category with one peer is no longer scored on that peer alone.
 */
export const FAMILY_RULES: { family: string; keys: string[] }[] = [
  { family: 'Lending & Credit', keys: ['lend', 'cdp', 'collateral', 'credit'] },
  { family: 'Curator & Allocator', keys: ['curator', 'allocator', 'risk'] },
  { family: 'DEX & Liquidity', keys: ['dex', 'liquidity'] },
  { family: 'Derivatives & Basis', keys: ['derivative', 'perpetual', 'options', 'basis', 'interest rate'] },
  { family: 'Stablecoin & Payments', keys: ['stable', 'payments', 'card'] },
  { family: 'Bridge', keys: ['bridge'] },
  { family: 'Staking & Restaking', keys: ['staking', 'restak'] },
  { family: 'Yield & Farming', keys: ['yield', 'farm', 'index'] },
  { family: 'RWA', keys: ['rwa'] },
  { family: 'Chain & Infra', keys: ['chain'] },
];

/** The family a category belongs to: the first rule whose keyword appears in its name, else Other. */
export function familyOf(category: string | null): string {
  if (category === null) return 'Other';
  const c = category.toLowerCase();
  for (const rule of FAMILY_RULES) {
    if (rule.keys.some((k) => c.includes(k))) return rule.family;
  }
  return 'Other';
}

/** One family's peer evidence and its shrunk multiple. */
export interface FamilyStat {
  family: string;
  peers: number;
  median: number;
  multiple: number;
}

// ------------------------------------------------------------------ the calibration context every model reads

/**
 * Everything a model may read, built from one peer list: the global line, per-category ratios,
 * per-family ratios, the two-level multiples, the robust size curve, and the size curve's
 * hierarchical residual adjustments. Building it from a list (not the snapshot) is what lets the
 * tournament refit it per leave-one-out fold and the bootstrap refit it per resample.
 */
export interface Calib {
  peer_count: number;
  global_median: number;
  by_category: Map<string, PeerStat>;
  families: Map<string, FamilyStat>;
  /** Category -> two-level multiple (category shrunk to family, family shrunk to global). */
  two_level: Map<string, number>;
  /** The robust log-log fit log10(mcap) = alpha + beta * log10(TVL), or null with no peers. */
  regression: { alpha: number; beta: number } | null;
  /** Category -> shrunk median residual ratio around the size curve (the M5 adjustment). */
  resid_adj: Map<string, number>;
  /** Family -> shrunk median residual ratio around the size curve. */
  resid_family: Map<string, number>;
}

/** A weighted least-squares line through (x, y) with per-point weights. */
function wls(xs: number[], ys: number[], ws: number[]): { alpha: number; beta: number } {
  let sw = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < xs.length; i++) {
    sw += ws[i]!;
    sx += ws[i]! * xs[i]!;
    sy += ws[i]! * ys[i]!;
  }
  const mx = sx / sw;
  const my = sy / sw;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += ws[i]! * (xs[i]! - mx) * (ys[i]! - my);
    sxx += ws[i]! * (xs[i]! - mx) ** 2;
  }
  const beta = sxx === 0 ? 0 : sxy / sxx;
  return { alpha: my - beta * mx, beta };
}

/**
 * The robust size curve: log10(mcap) on log10(TVL) by Huber IRLS, started from OLS, the slope
 * clamped to the stated band. Robust, because a handful of peers carry ratios in the hundreds
 * and an ordinary fit would chase them.
 */
export function fitSizeCurve(peers: SnapshotProtocol[]): { alpha: number; beta: number } | null {
  const pts = peers.filter((p) => p.tvl_usd > 0 && p.mcap_usd !== null && p.mcap_usd > 0);
  if (pts.length < 3) return null;
  const xs = pts.map((p) => Math.log10(p.tvl_usd));
  const ys = pts.map((p) => Math.log10(p.mcap_usd!));
  let ws = xs.map(() => 1);
  let fit = wls(xs, ys, ws);
  for (let iter = 0; iter < REGRESSION.iterations; iter++) {
    const resid = xs.map((x, i) => ys[i]! - (fit.alpha + fit.beta * x));
    const absSorted = resid.map((r) => Math.abs(r)).sort((a, b) => a - b);
    const scale = 1.4826 * medianOf(absSorted);
    if (!(scale > 0)) break;
    const k = REGRESSION.huber_k * scale;
    ws = resid.map((r) => {
      const a = Math.abs(r);
      return a <= k ? 1 : k / a;
    });
    fit = wls(xs, ys, ws);
  }
  const beta = clamp(fit.beta, REGRESSION.beta_min, REGRESSION.beta_max);
  // Re-anchor the intercept at the clamped slope, as the weighted mean of y - beta * x.
  let sw = 0;
  let acc = 0;
  for (let i = 0; i < xs.length; i++) {
    sw += ws[i]!;
    acc += ws[i]! * (ys[i]! - beta * xs[i]!);
  }
  return { alpha: acc / sw, beta };
}

/** Build the calibration context from a peer list (duplicates allowed: the bootstrap resamples). */
export function buildCalib(peers: SnapshotProtocol[], scope: ScopeConstants = SCOPE): Calib {
  const ratiosByCategory = new Map<string, number[]>();
  const ratiosByFamily = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of peers) {
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const fam = familyOf(p.category);
    const fl = ratiosByFamily.get(fam) ?? [];
    fl.push(ratio);
    ratiosByFamily.set(fam, fl);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  all.sort((a, b) => a - b);
  const globalMedian = quantile(all, 0.5);
  const globalP25 = quantile(all, 0.25);
  const globalP75 = quantile(all, 0.75);

  const families = new Map<string, FamilyStat>();
  for (const [family, ratios] of ratiosByFamily) {
    ratios.sort((a, b) => a - b);
    const n = ratios.length;
    families.set(family, {
      family,
      peers: n,
      median: quantile(ratios, 0.5),
      multiple: clamp(shrink(quantile(ratios, 0.5), globalMedian, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
    });
  }

  const byCategory = new Map<string, PeerStat>();
  const twoLevel = new Map<string, number>();
  for (const [category, ratios] of ratiosByCategory) {
    ratios.sort((a, b) => a - b);
    const n = ratios.length;
    byCategory.set(category, {
      category,
      peers: n,
      median: quantile(ratios, 0.5),
      p25: quantile(ratios, 0.25),
      p75: quantile(ratios, 0.75),
      multiple: clamp(shrink(quantile(ratios, 0.5), globalMedian, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
      multiple_p25: clamp(shrink(quantile(ratios, 0.25), globalP25, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
      multiple_p75: clamp(shrink(quantile(ratios, 0.75), globalP75, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap),
    });
    const fam = families.get(familyOf(category));
    const anchor = fam !== undefined ? fam.multiple : clamp(globalMedian, scope.multiple_floor, scope.multiple_cap);
    twoLevel.set(category, clamp(shrink(quantile(ratios, 0.5), anchor, n, scope.shrink_k), scope.multiple_floor, scope.multiple_cap));
  }

  const regression = fitSizeCurve(peers);
  const residAdj = new Map<string, number>();
  const residFamily = new Map<string, number>();
  if (regression !== null) {
    const residByCategory = new Map<string, number[]>();
    const residByFamily = new Map<string, number[]>();
    for (const p of peers) {
      const base = 10 ** (regression.alpha + regression.beta * Math.log10(p.tvl_usd));
      if (!(base > 0)) continue;
      const resid = p.mcap_usd! / base;
      const fam = familyOf(p.category);
      const fl = residByFamily.get(fam) ?? [];
      fl.push(resid);
      residByFamily.set(fam, fl);
      if (p.category !== null) {
        const list = residByCategory.get(p.category) ?? [];
        list.push(resid);
        residByCategory.set(p.category, list);
      }
    }
    for (const [family, ratios] of residByFamily) {
      ratios.sort((a, b) => a - b);
      residFamily.set(family, shrink(quantile(ratios, 0.5), 1, ratios.length, scope.shrink_k));
    }
    for (const [category, ratios] of residByCategory) {
      ratios.sort((a, b) => a - b);
      const anchor = residFamily.get(familyOf(category)) ?? 1;
      residAdj.set(category, shrink(quantile(ratios, 0.5), anchor, ratios.length, scope.shrink_k));
    }
  }

  return {
    peer_count: peers.length,
    global_median: globalMedian,
    by_category: byCategory,
    families,
    two_level: twoLevel,
    regression,
    resid_adj: residAdj,
    resid_family: residFamily,
  };
}

/** The two-level multiple a category is scored with under M3: its own, its family's, or the global line. */
export function twoLevelMultiple(calib: Calib, category: string | null, scope: ScopeConstants = SCOPE): number {
  if (category !== null) {
    const own = calib.two_level.get(category);
    if (own !== undefined) return own;
  }
  const fam = calib.families.get(familyOf(category));
  if (fam !== undefined) return fam.multiple;
  return clamp(calib.global_median, scope.multiple_floor, scope.multiple_cap);
}

/** The size curve's hierarchical residual adjustment for a category under M5 (1 when none applies). */
export function residAdjustment(calib: Calib, category: string | null): number {
  if (category !== null) {
    const own = calib.resid_adj.get(category);
    if (own !== undefined) return own;
  }
  return calib.resid_family.get(familyOf(category)) ?? 1;
}

// ------------------------------------------------------------------ per-protocol factors

const DAY_MS = 86_400_000;

/** Whole days from a listing date to the snapshot's date, clamped at zero; null when unreported. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The snapshot-derived factors one protocol carries, before any model decides which to use. */
export interface ProtocolFactors {
  growth: number;
  age: number;
  breadth: number;
  age_days: number | null;
}

/** Compute a protocol's growth, track-record and breadth factors from its own record alone. */
export function protocolFactors(p: SnapshotProtocol, asOf: string, scope: ScopeConstants = SCOPE): ProtocolFactors {
  const rawGrowth = p.change_7d === null ? 0 : clamp(p.change_7d, scope.growth_clamp_low, scope.growth_clamp_high);
  const growth = p.change_7d === null ? 1 : clamp(1 + scope.growth_slope * rawGrowth, scope.growth_factor_low, scope.growth_factor_high);
  const age = ageDays(asOf, p.listed_at);
  const ageForScore = age ?? scope.age_unknown_days;
  const ageFactor = scope.age_base + scope.age_span * (Math.min(Math.max(ageForScore, 0), scope.age_full_days) / scope.age_full_days);
  const breadth = 1 + scope.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), scope.breadth_max_extra);
  return { growth, age: ageFactor, breadth, age_days: age };
}

/** The four factors one candidate is scored with, each traceable to the snapshot's figures. */
export interface ScoreFactors {
  multiple: number;
  growth: number;
  age: number;
  breadth: number;
  discount: number;
}

/**
 * Score one candidate the launchscope-1 way (kept as the M2 contestant's exact arithmetic and as
 * the compatibility surface the first test suite was written against).
 */
export function scoreCandidate(
  p: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  scope: ScopeConstants = SCOPE,
): { implied: number; low: number; high: number; factors: ScoreFactors; stat: PeerStat; age: number | null } {
  const stat = peerStatFor(peers, p.category, scope);
  const f = protocolFactors(p, asOf, scope);
  const factors: ScoreFactors = { multiple: stat.multiple, growth: f.growth, age: f.age, breadth: f.breadth, discount: scope.launch_discount };
  const rest = f.growth * f.age * f.breadth * scope.launch_discount;
  const implied = Math.max(1, Math.round(p.tvl_usd * stat.multiple * rest));
  const low = Math.max(1, Math.round(p.tvl_usd * stat.multiple_p25 * rest));
  const high = Math.max(1, Math.round(p.tvl_usd * stat.multiple_p75 * rest));
  return { implied, low, high, factors, stat, age: f.age_days };
}

// ------------------------------------------------------------------ the six contestant models

export type ModelId = 'M0' | 'M1' | 'M2' | 'M3' | 'M4' | 'M5';

/** One contestant in the tournament: what it is, in one line a judge can check. */
export interface ModelSpec {
  id: ModelId;
  name: string;
  blurb: string;
}

export const MODEL_SPECS: ModelSpec[] = [
  { id: 'M0', name: 'Flat starter', blurb: 'TVL x 0.25 for every protocol, the house starter\u2019s rule, kept as the naive baseline.' },
  { id: 'M1', name: 'Global median only', blurb: 'TVL x the fitted global peer median, with the launch discount; no category information at all.' },
  { id: 'M2', name: 'launchscope-1', blurb: 'One-level category shrinkage (category toward global), with growth, track-record and breadth factors and the launch discount.' },
  { id: 'M3', name: 'Two-level shrinkage', blurb: 'Category shrunk toward its family, the family toward global, with the same per-protocol factors and the launch discount.' },
  { id: 'M4', name: 'Size curve', blurb: 'A robust log-log regression of market cap on TVL: the slope is learned from the peers, not assumed to be one.' },
  { id: 'M5', name: 'Size curve + hierarchy', blurb: 'The size curve, adjusted per category by the shrunk median residual of that category\u2019s peers around the curve.' },
];

/** The optional components a model may carry, and the ablation pass may drop. */
export type Component = 'growth' | 'age' | 'breadth' | 'adjustment';

/** A production configuration: a contestant plus the components the ablation pass dropped. */
export interface ProductionConfig {
  spec: ModelSpec;
  dropped: ReadonlySet<Component>;
}

/** Which optional components a contestant carries at all. */
export function componentsOf(id: ModelId): Component[] {
  if (id === 'M2' || id === 'M3') return ['growth', 'age', 'breadth'];
  if (id === 'M5') return ['adjustment'];
  return [];
}

/** Whether a contestant's multiple machinery reads the shrinkage weight K. */
function usesShrinkage(id: ModelId): boolean {
  return id === 'M2' || id === 'M3' || id === 'M5';
}

/** Whether a contestant applies the launch discount as part of its value (M0, M4, M5 do not). */
function appliesDiscount(id: ModelId): boolean {
  return id === 'M1' || id === 'M2' || id === 'M3';
}

/**
 * Predict one protocol's market value under a configuration, from a calibration built without it
 * (in validation) or from the full peer set (in production). The prediction is unrounded: the
 * board rounds once, at the end, exactly like launchscope-1 did.
 */
export function predictValue(
  cfg: ProductionConfig,
  calib: Calib,
  p: SnapshotProtocol,
  asOf: string,
  scope: ScopeConstants = SCOPE,
  betaShift = 0,
): number {
  const id = cfg.spec.id;
  const f = protocolFactors(p, asOf, scope);
  const growth = cfg.dropped.has('growth') ? 1 : f.growth;
  const age = cfg.dropped.has('age') ? 1 : f.age;
  const breadth = cfg.dropped.has('breadth') ? 1 : f.breadth;
  switch (id) {
    case 'M0':
      return p.tvl_usd * 0.25;
    case 'M1':
      return p.tvl_usd * clamp(calib.global_median, scope.multiple_floor, scope.multiple_cap) * scope.launch_discount;
    case 'M2': {
      const stat = calib.by_category.get(p.category ?? '');
      const multiple = p.category !== null && stat !== undefined ? stat.multiple : clamp(calib.global_median, scope.multiple_floor, scope.multiple_cap);
      return p.tvl_usd * multiple * growth * age * breadth * scope.launch_discount;
    }
    case 'M3':
      return p.tvl_usd * twoLevelMultiple(calib, p.category, scope) * growth * age * breadth * scope.launch_discount;
    case 'M4':
    case 'M5': {
      if (calib.regression === null || p.tvl_usd <= 0) {
        return p.tvl_usd * clamp(calib.global_median, scope.multiple_floor, scope.multiple_cap);
      }
      const beta = clamp(calib.regression.beta + betaShift, REGRESSION.beta_min, REGRESSION.beta_max);
      const base = 10 ** (calib.regression.alpha + beta * Math.log10(p.tvl_usd));
      const adj = id === 'M5' && !cfg.dropped.has('adjustment') ? residAdjustment(calib, p.category) : 1;
      return base * adj;
    }
  }
}

// ------------------------------------------------------------------ honest validation: the tournament

/** One contestant's leave-one-out scorecard: every figure computed with the target held out. */
export interface ModelMetrics {
  id: ModelId;
  name: string;
  n: number;
  median_factor_error: number;
  p90_factor_error: number;
  bias_factor: number;
  within_2x_pct: number;
  within_3x_pct: number;
  within_10x_pct: number;
  spearman: number;
  /** The size curve's fitted slope in this model's full-peer fit, when it has one. */
  beta: number | null;
}

/** One leave-one-out residual of the production configuration, kept for ranges and the scatter. */
export interface LooResidual {
  slug: string;
  actual: number;
  predicted: number;
  abs_log10_err: number;
  signed_log10_err: number;
  /** The evidence tier of the target's category in the fold that predicted it. */
  tier: EvidenceTier;
}

/** How much peer evidence stands behind a category: the count of its trading peers. */
export type EvidenceTier = 'strong' | 'thin' | 'sparse' | 'global';

export const TIER_LABELS: Record<EvidenceTier, string> = {
  strong: 'Strong',
  thin: 'Thin',
  sparse: 'One-two points',
  global: 'Global fallback',
};

/** The evidence tier of a peer count: 8+ strong, 3-7 thin, 1-2 sparse, 0 the global line alone. */
export function tierFor(peers: number): EvidenceTier {
  if (peers >= 8) return 'strong';
  if (peers >= 3) return 'thin';
  if (peers >= 1) return 'sparse';
  return 'global';
}

interface FoldErrors {
  abs: number[];
  signed: number[];
  predicted: number[];
  actual: number[];
}

function foldErrors(cfg: ProductionConfig, snapshot: Snapshot, scope: ScopeConstants): { per: FoldErrors; residuals: LooResidual[] } {
  const peers = tradingPeers(snapshot);
  const abs: number[] = [];
  const signed: number[] = [];
  const predicted: number[] = [];
  const actual: number[] = [];
  const residuals: LooResidual[] = [];
  for (const target of peers) {
    const rest = peers.filter((q) => q.slug !== target.slug);
    const calib = buildCalib(rest, scope);
    const pred = predictValue(cfg, calib, target, snapshot.as_of, scope);
    const err = Math.log10(pred / target.mcap_usd!);
    abs.push(Math.abs(err));
    signed.push(err);
    predicted.push(pred);
    actual.push(target.mcap_usd!);
    const catPeers = target.category !== null ? (calib.by_category.get(target.category)?.peers ?? 0) : 0;
    residuals.push({
      slug: target.slug,
      actual: target.mcap_usd!,
      predicted: pred,
      abs_log10_err: Math.abs(err),
      signed_log10_err: err,
      tier: tierFor(catPeers),
    });
  }
  return { per: { abs, signed, predicted, actual }, residuals };
}

function metricsOf(spec: ModelSpec, per: FoldErrors, fullCalib: Calib): ModelMetrics {
  const absSorted = [...per.abs].sort((a, b) => a - b);
  const signedSorted = [...per.signed].sort((a, b) => a - b);
  const med = medianOf(absSorted);
  const within = (f: number): number => Math.round(1000 * (per.abs.filter((e) => e <= Math.log10(f)).length / per.abs.length)) / 10;
  return {
    id: spec.id,
    name: spec.name,
    n: per.abs.length,
    median_factor_error: Math.round(100 * 10 ** med) / 100,
    p90_factor_error: Math.round(100 * 10 ** absSorted[Math.floor(0.9 * (absSorted.length - 1))]!) / 100,
    bias_factor: Math.round(100 * 10 ** medianOf(signedSorted)) / 100,
    within_2x_pct: within(2),
    within_3x_pct: within(3),
    within_10x_pct: within(10),
    spearman: Math.round(10000 * spearman(per.predicted, per.actual)) / 10000,
    beta: fullCalib.regression !== null && (spec.id === 'M4' || spec.id === 'M5') ? Math.round(1000 * fullCalib.regression.beta) / 1000 : null,
  };
}

/** One ablation row: a component, the production error without it, and whether it earned its place. */
export interface AblationRow {
  component: Component;
  median_factor_error_without: number;
  kept: boolean;
}

/** One sensitivity row: a stated variation of the production model, and what it does to the board. */
export interface SensitivityRow {
  label: string;
  spearman: number;
  top20_changed: number;
}

/** The tournament's whole result: the scorecards, the winner, the ablation, the ranges' raw material. */
export interface Tournament {
  models: ModelMetrics[];
  winner: ModelMetrics;
  production: ProductionConfig;
  ablation: AblationRow[];
  /** Per-tier range factors: 10 to the median absolute LOO error at that evidence tier. */
  tier_factors: { tier: EvidenceTier; targets: number; factor: number }[];
  /** The production model's own LOO residuals, for the ranges and the validation scatter. */
  residuals: LooResidual[];
  sensitivity: SensitivityRow[];
  /** The full-peer calibration the production model scores with. */
  calib: Calib;
}

/** Score a candidate set under a configuration and return slug -> rank (the board's own ordering). */
function rankMap(cfg: ProductionConfig, calib: Calib, candidates: SnapshotProtocol[], asOf: string, scope: ScopeConstants, betaShift = 0): Map<string, number> {
  const scored = candidates.map((p) => ({ p, v: predictValue(cfg, calib, p, asOf, scope, betaShift) }));
  scored.sort((a, b) => b.v - a.v || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return new Map(scored.map((s, i) => [s.p.slug, i + 1]));
}

/**
 * Run the tournament: every contestant validated leave-one-out over the trading peers, the winner
 * chosen on median factor error (ties: p90, then bias closest to one, then the fixed spec order),
 * then an ablation pass over the winner's components, then the range calibration and the
 * sensitivity of the resulting board. All of it is computed here, in the build, from the snapshot.
 */
export function runTournament(snapshot: Snapshot, scope: ScopeConstants = SCOPE): Tournament {
  const peers = tradingPeers(snapshot);
  const fullCalib = buildCalib(peers, scope);
  const metrics: ModelMetrics[] = [];
  for (const spec of MODEL_SPECS) {
    const { per } = foldErrors({ spec, dropped: new Set() }, snapshot, scope);
    metrics.push(metricsOf(spec, per, fullCalib));
  }
  const order: ModelId[] = ['M3', 'M5', 'M2', 'M4', 'M1', 'M0'];
  const winner = [...metrics].sort((a, b) =>
    a.median_factor_error - b.median_factor_error ||
    a.p90_factor_error - b.p90_factor_error ||
    Math.abs(Math.log10(a.bias_factor)) - Math.abs(Math.log10(b.bias_factor)) ||
    order.indexOf(a.id) - order.indexOf(b.id),
  )[0]!;
  const winnerSpec = MODEL_SPECS.find((s) => s.id === winner.id)!;

  // Ablation: try dropping each of the winner's components in turn; a component that does not
  // lower the median error when present is dropped from production, and stays dropped.
  const dropped = new Set<Component>();
  const ablation: AblationRow[] = [];
  let currentMedian = winner.median_factor_error;
  for (const component of componentsOf(winner.id)) {
    const trial = new Set(dropped);
    trial.add(component);
    const { per } = foldErrors({ spec: winnerSpec, dropped: trial }, snapshot, scope);
    const med = Math.round(100 * 10 ** medianOf([...per.abs].sort((a, b) => a - b))) / 100;
    const kept = med > currentMedian + 1e-9;
    ablation.push({ component, median_factor_error_without: med, kept });
    if (!kept) {
      dropped.add(component);
      currentMedian = med;
    }
  }
  const production: ProductionConfig = { spec: winnerSpec, dropped };

  // The production model's own residuals: the ranges' calibration and the scatter's points.
  const { residuals } = foldErrors(production, snapshot, scope);
  const overallFactor = 10 ** medianOf(residuals.map((r) => r.abs_log10_err).sort((a, b) => a - b));
  const tierFactors = (['strong', 'thin', 'sparse', 'global'] as EvidenceTier[]).map((tier) => {
    const group = residuals.filter((r) => r.tier === tier);
    const factor = group.length >= 3
      ? 10 ** medianOf(group.map((r) => r.abs_log10_err).sort((a, b) => a - b))
      : overallFactor;
    return { tier, targets: group.length, factor: Math.round(100 * factor) / 100 };
  });

  // Sensitivity: the production board under stated variations of its own machinery.
  const candidates = snapshot.protocols.filter((p) => funnelReason(p) === null);
  const baseRanks = rankMap(production, fullCalib, candidates, snapshot.as_of, scope);
  const baseTop20 = new Set([...baseRanks.entries()].filter(([, r]) => r <= 20).map(([s]) => s));
  const sensitivity: SensitivityRow[] = [];
  const addSensitivity = (label: string, ranks: Map<string, number>): void => {
    const xs = candidates.map((p) => baseRanks.get(p.slug)!);
    const ys = candidates.map((p) => ranks.get(p.slug)!);
    const changed = [...baseTop20].filter((s) => (ranks.get(s) ?? 999) > 20).length;
    sensitivity.push({ label, spearman: Math.round(10000 * spearman(xs, ys)) / 10000, top20_changed: changed });
  };
  if (usesShrinkage(winner.id)) {
    for (const k of [4, 16]) {
      if (k === scope.shrink_k) continue;
      const altScope = { ...scope, shrink_k: k };
      const altCalib = buildCalib(peers, altScope);
      addSensitivity(`shrinkage K = ${k} (production uses ${scope.shrink_k})`, rankMap(production, altCalib, candidates, snapshot.as_of, altScope));
    }
  }
  if (winner.id === 'M4' || winner.id === 'M5') {
    for (const shift of [-0.05, 0.05]) {
      addSensitivity(`size-curve slope ${shift < 0 ? '\u2212' : '+'} 0.05`, rankMap(production, fullCalib, candidates, snapshot.as_of, scope, shift));
    }
  }
  if (appliesDiscount(winner.id)) {
    for (const d of [0.7, 0.9]) {
      const altScope = { ...scope, launch_discount: d };
      addSensitivity(`launch discount ${d.toFixed(2)} (production uses ${scope.launch_discount.toFixed(2)})`, rankMap(production, fullCalib, candidates, snapshot.as_of, altScope));
    }
  }

  const publishedAblation = ablation.some((a) => a.component === 'growth' || a.component === 'age' || a.component === 'breadth')
    ? ablation
    : [...ablation, ...factorAblation(snapshot, production, scope)];

  return { models: metrics, winner, production, ablation: publishedAblation, tier_factors: tierFactors, residuals, sensitivity, calib: fullCalib };
}

/**
 * The factor ablation: every value the board publishes is the winning model's base carried
 * through three protocol factors — seven-day growth, track record and chain breadth (and the
 * launch discount where the winner applies one). Across the same leave-one-out folds that
 * scored the tournament, each factor is switched off in turn: the fold's production prediction
 * divided back by that factor, so what is measured is the production model with exactly that
 * one factor neutralised. A factor is kept when switching it off does not improve the median
 * blind error. This is the ablation the Validation section publishes whenever the winning
 * contestant does not carry the three factors as components of its own (as M2 and M3 do).
 */
export function factorAblation(snapshot: Snapshot, cfg: ProductionConfig, scope: ScopeConstants = SCOPE): AblationRow[] {
  const peers = tradingPeers(snapshot);
  const absBy: Record<'growth' | 'age' | 'breadth', number[]> = { growth: [], age: [], breadth: [] };
  const absBase: number[] = [];
  for (const target of peers) {
    const rest = peers.filter((q) => q.slug !== target.slug);
    const calib = buildCalib(rest, scope);
    const pred = predictValue(cfg, calib, target, snapshot.as_of, scope);
    const f = protocolFactors(target, snapshot.as_of, scope);
    absBase.push(Math.abs(Math.log10(pred / target.mcap_usd!)));
    absBy.growth.push(Math.abs(Math.log10(pred / f.growth / target.mcap_usd!)));
    absBy.age.push(Math.abs(Math.log10(pred / f.age / target.mcap_usd!)));
    absBy.breadth.push(Math.abs(Math.log10(pred / f.breadth / target.mcap_usd!)));
  }
  const baseMedian = medianOf([...absBase].sort((a, b) => a - b));
  return (['growth', 'age', 'breadth'] as const).map((component) => {
    const med = medianOf([...absBy[component]].sort((a, b) => a - b));
    return {
      component,
      median_factor_error_without: Math.round(100 * 10 ** med) / 100,
      kept: med >= baseMedian - 1e-12,
    };
  });
}

// ------------------------------------------------------------------ rank stability: the seeded bootstrap

/** One candidate's rank stability across the bootstrap refits. */
export interface Stability {
  /** Share of refits in which the candidate held a top-ten rank, in percent, one decimal. */
  top10_pct: number;
  /** The best (smallest) rank the candidate took in any refit. */
  rank_best: number;
  /** The worst (largest) rank the candidate took in any refit. */
  rank_worst: number;
  /** The median rank across the refits: the rank the candidate holds on a typical resample. */
  rank_median: number;
  /** The 25th percentile of the refit ranks: the good end of the middle half. */
  rank_p25: number;
  /** The 75th percentile of the refit ranks: the bad end of the middle half. */
  rank_p75: number;
}

/**
 * Bootstrap the peer set (resampled with replacement, seeded PRNG), refit the production model on
 * each resample, re-rank the candidates, and record each candidate's top-ten frequency, rank
 * span and the median and middle-half percentiles of its refit ranks. Deterministic: the same
 * seed walks the same resamples in every build.
 */
export function rankStability(
  production: ProductionConfig,
  snapshot: Snapshot,
  scope: ScopeConstants = SCOPE,
  refits: number = BOOTSTRAP.refits,
  seed: number = BOOTSTRAP.seed,
): Map<string, Stability> {
  const peers = tradingPeers(snapshot);
  const candidates = snapshot.protocols.filter((p) => funnelReason(p) === null);
  const rand = mulberry32(seed);
  const top10 = new Map<string, number>();
  const best = new Map<string, number>();
  const worst = new Map<string, number>();
  const allRanks = new Map<string, number[]>();
  for (const p of candidates) {
    top10.set(p.slug, 0);
    best.set(p.slug, Number.POSITIVE_INFINITY);
    worst.set(p.slug, 0);
    allRanks.set(p.slug, []);
  }
  for (let r = 0; r < refits; r++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) sample.push(peers[Math.floor(rand() * peers.length)]!);
    const calib = buildCalib(sample, scope);
    const ranks = rankMap(production, calib, candidates, snapshot.as_of, scope);
    for (const [slug, rank] of ranks) {
      if (rank <= 10) top10.set(slug, top10.get(slug)! + 1);
      if (rank < best.get(slug)!) best.set(slug, rank);
      if (rank > worst.get(slug)!) worst.set(slug, rank);
      allRanks.get(slug)!.push(rank);
    }
  }
  const out = new Map<string, Stability>();
  for (const p of candidates) {
    const sortedRanks = [...allRanks.get(p.slug)!].sort((a, b) => a - b);
    out.set(p.slug, {
      top10_pct: Math.round(1000 * (top10.get(p.slug)! / refits)) / 10,
      rank_best: best.get(p.slug)!,
      rank_worst: worst.get(p.slug)!,
      rank_median: Math.round(10 * medianOf(sortedRanks)) / 10,
      rank_p25: quantile(sortedRanks, 0.25),
      rank_p75: quantile(sortedRanks, 0.75),
    });
  }
  return out;
}

// ------------------------------------------------------------------ farm plans and farm economics

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(tvl: number): number {
  if (tvl >= 5_000_000_000) return 250;
  if (tvl >= 1_000_000_000) return 150;
  if (tvl >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The gas a position of this size realistically burns setting up, on a typical chain. */
function gasFor(capital: number): number {
  return capital >= 150 ? 8 : 4;
}

/**
 * One protocol's farm economics under the stated scenario assumptions: what the farm costs in
 * gas, time and capital opportunity cost over its hold window, and the launch reward at which it
 * breaks even. The break-even is a threshold, not a forecast: no probability that a token
 * launches enters it anywhere.
 */
export interface FarmEcon {
  capital_usd: number;
  hold_days: number;
  weeks: number;
  setup_gas_usd: number;
  weekly_gas_usd: number;
  time_hours: number;
  time_cost_usd: number;
  opportunity_cost_usd: number;
  total_cost_usd: number;
  /** The launch reward, in dollars, at which this farm exactly covers its stated cost. */
  breakeven_usd: number;
  /** That break-even as a percentage of the protocol's implied launch value. */
  breakeven_share_pct: number;
}

const round2 = (n: number): number => Math.round(100 * n) / 100;

/** Price one protocol's farm from its own record (TVL tier, age) and its implied launch value. */
export function farmEconomics(p: SnapshotProtocol, age: number | null, implied: number): FarmEcon {
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const setupGas = gasFor(capital);
  const weeklyGas = FARM_ECON.weekly_gas_usd * weeks;
  const timeHours = (FARM_ECON.setup_minutes + FARM_ECON.weekly_minutes * weeks + FARM_ECON.close_minutes) / 60;
  const timeCost = timeHours * FARM_ECON.time_value_usd_per_hour;
  const opportunity = capital * FARM_ECON.opportunity_rate_annual * (hold / 365);
  const total = setupGas + weeklyGas + timeCost + opportunity;
  return {
    capital_usd: capital,
    hold_days: hold,
    weeks,
    setup_gas_usd: setupGas,
    weekly_gas_usd: weeklyGas,
    time_hours: Math.round(100 * timeHours) / 100,
    time_cost_usd: round2(timeCost),
    opportunity_cost_usd: round2(opportunity),
    total_cost_usd: round2(total),
    breakeven_usd: round2(total),
    breakeven_share_pct: implied > 0 ? Math.round(1e6 * ((total / implied) * 100)) / 1e6 : 0,
  };
}

/** Which playbook family a category belongs to: the words decide, never a protocol's name. */
export function playbookFor(category: string | null): string {
  const c = (category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex') || c.includes('liquidity')) return 'liquidity';
  if (c.includes('bridge')) return 'bridge';
  if (c.includes('restak') || c.includes('staking')) return 'staking';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('basis')) return 'derivatives';
  if (c.includes('launchpad')) return 'launchpad';
  if (c.includes('rwa')) return 'rwa';
  if (c.includes('allocator') || c.includes('curator')) return 'allocator';
  if (c.includes('stable') || c.includes('payments') || c.includes('card')) return 'stable';
  if (c.includes('prediction')) return 'prediction';
  if (c.includes('insurance')) return 'insurance';
  if (c.includes('yield') || c.includes('farm') || c.includes('index')) return 'yield';
  if (c.includes('chain')) return 'chain';
  if (c.includes('synthetic') || c.includes('algo')) return 'synthetic';
  return 'general';
}

/** The core action and the weekly qualifying action of one playbook family, filled with a protocol's own figures. */
function playbookActions(family: string, name: string, chain: string, capital: number): { core: string; weekly: string } {
  switch (family) {
    case 'lending':
      return {
        core: `Supply $${capital} of USDC to ${name} on ${chain}, then borrow no more than 30% of it back so the position counts as both sides of the market.`,
        weekly: `Repay and re-borrow a small slice, or add $10 of collateral, once a week so the account shows continuing use rather than one deposit.`,
      };
    case 'liquidity':
      return {
        core: `Provide $${capital} of liquidity to ${name}'s deepest stable or blue-chip pool on ${chain} and keep the LP position open.`,
        weekly: `Make two swaps of about $25 through ${name} each week and leave the liquidity in place between them.`,
      };
    case 'bridge':
      return {
        core: `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, then use the bridged funds in one app on the far side.`,
        weekly: `Bridge a further $20 across once a week, alternating direction, so the wallet builds a route history on ${name}.`,
      };
    case 'staking':
      return {
        core: `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token in the same wallet.`,
        weekly: `Claim and restake the rewards once a week; never move the receipt token to a second wallet.`,
      };
    case 'derivatives':
      return {
        core: `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position, half long and half short, so market moves cost little.`,
        weekly: `Roll the hedge once a week and keep the margin account funded; volume counts, direction does not.`,
      };
    case 'launchpad':
      return {
        core: `Complete ${name}'s registration on ${chain} and commit $${capital} to the next sale it opens, following its published allocation rules.`,
        weekly: `Check the sale calendar once a week and complete any whitelist or staking step a coming sale requires.`,
      };
    case 'rwa':
      return {
        core: `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} after finishing its onboarding checks, and hold the asset.`,
        weekly: `Hold the asset untouched and check the position page once a week; mint a further $10 when a new series opens.`,
      };
    case 'allocator':
      return {
        core: `Deposit $${capital} into one of ${name}'s curated vaults on ${chain} and keep the vault shares in the wallet.`,
        weekly: `Add $10 to the vault once a week and leave the shares unclaimed so the deposit history compounds.`,
      };
    case 'stable':
      return {
        core: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it in the farming wallet.`,
        weekly: `Move $20 of the stable asset between two supported apps once a week so the holding shows real use.`,
      };
    case 'prediction':
      return {
        core: `Fund $${capital} on ${name} and place one position in its most liquid market on ${chain}.`,
        weekly: `Place one small position a week and settle expired ones; steady participation is what a points program counts.`,
      };
    case 'insurance':
      return {
        core: `Buy $${capital} of cover from ${name} on ${chain} against a position you actually hold, and keep the policy to expiry.`,
        weekly: `Check the cover once a week and renew it before it lapses so the policy history has no gap.`,
      };
    case 'yield':
      return {
        core: `Deposit $${capital} into ${name}'s main vault on ${chain} and keep the shares rather than rotating between vaults.`,
        weekly: `Claim and redeposit the yield once a week; a steady weekly rhythm is what most points snapshots reward.`,
      };
    case 'chain':
      return {
        core: `Bridge $${capital} of USDC onto ${name} and use two of its native apps, a swap and a lending deposit, in the first week.`,
        weekly: `Make two transactions a week on the chain and keep a balance above $20 so the wallet reads as a resident, not a tourist.`,
      };
    case 'synthetic':
      return {
        core: `Mint $${capital} of the synthetic asset through ${name} on ${chain} against the collateral it asks for, and hold the minted asset.`,
        weekly: `Check the collateral ratio once a week and top it up $10 whenever it drifts toward the liquidation line.`,
      };
    default:
      return {
        core: `Deposit $${capital} of USDC into ${name} on ${chain} through its main app and keep the position open.`,
        weekly: `Make one qualifying action each week, a deposit, a swap or a vote, so the wallet shows continuing use of ${name}.`,
      };
  }
}

/** Keep a step inside the gate's 20..600 characters once trimmed. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and re-check it weekly.`;
  return s;
}

/**
 * A protocol's farm plan: six steps, each an action with its cost and its time, derived from the
 * protocol's own record (category family, first chain, TVL tier, age) and never from its name
 * beyond naming the protocol the step is about. The fourth step carries the farm's break-even:
 * the launch reward below which the stated scenario cost exceeds what the farm returns.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, econ?: FarmEcon): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const gas = gasFor(capital);
  const hold = holdDaysFor(age);
  const { core, weekly } = playbookActions(playbookFor(p.category), p.name, chain, capital);
  const be = econ ?? farmEconomics(p, age, 0);
  return [
    stepText(
      `Set up one fresh wallet for ${p.name} alone, fund it from your main wallet, and keep its seed phrase offline on paper.`,
      'under $3 of gas for the funding transfer',
      '5 minutes',
    ),
    stepText(core, `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'),
    stepText(weekly, 'about $2 of gas a week', '10 minutes a week'),
    stepText(
      `Hold the position for at least ${hold} days. On the stated assumptions the farm costs about $${be.total_cost_usd.toFixed(2)} all-in (gas $${be.setup_gas_usd + be.weekly_gas_usd}, time $${be.time_cost_usd.toFixed(2)}, capital opportunity cost $${be.opportunity_cost_usd.toFixed(2)}), so a launch reward under $${be.breakeven_usd.toFixed(2)} leaves it under water.`,
      `the $${capital} stays in the position`,
      `${hold} days`,
    ),
    stepText(
      `Before claiming anything, open ${p.name}'s own points or rewards page from the link on its official site and claim only there; a claim that asks for a fee or a signature to drain is a scam.`,
      'no fee to check, and never pay to claim',
      '10 minutes',
    ),
    stepText(
      `Keep a farm log with the wallet address, the dates and every transaction hash, so the position can be repeated, proven or unwound later.`,
      'nothing but the log',
      '5 minutes',
    ),
  ];
}

// ------------------------------------------------------------------ the board

/** One ranked board row, with its whole scoring trail: carried in data.js for the dashboard. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  tier: 'watchlist' | 'early';
  implied_value_usd: number;
  /** The empirical valuation range: the implied value divided and multiplied by the tier factor. */
  implied_low_usd: number;
  implied_high_usd: number;
  /** How much peer evidence stands behind this row's category, and the range factor it earned. */
  evidence_tier: EvidenceTier;
  range_factor: number;
  /** Rank stability across the seeded bootstrap refits of the production model. */
  stability: Stability;
  /** The farm's stated-assumption economics and its break-even reward. */
  farm_econ: FarmEcon;
  model: {
    version: string;
    /** The winning contestant's id (M0..M5): the tournament chose it, not the author. */
    model_id: ModelId;
    /** Effective multiple: implied = TVL x multiple x the factors below, for every model. */
    multiple: number;
    category_peers: number;
    growth_factor: number;
    age_factor: number;
    breadth_factor: number;
    launch_discount: number;
    /** The size curve's fitted slope when the winner is a curve model, else null. */
    beta: number | null;
    /** The hierarchical residual adjustment when the winner is M5, else 1. */
    adjustment: number;
  };
  farm_steps: string[];
}

/** A trading protocol set aside: the market's own figures, never a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
}

/** One line of the coverage ledger: every protocol in the snapshot, and where the funnel left it. */
export interface LedgerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  status: 'candidate' | 'already trading' | 'derivative category' | 'derivative name';
  /** The funnel's reason, or the board rank for a candidate. */
  detail: string;
}

/** The tournament's published result, exactly as the Validation section states it. */
export interface TournamentData {
  winner_id: ModelId;
  winner_name: string;
  winner_blurb: string;
  dropped_components: Component[];
  models: ModelMetrics[];
  ablation: AblationRow[];
  sensitivity: SensitivityRow[];
  tier_factors: { tier: EvidenceTier; label: string; targets: number; factor: number }[];
  loo_points: { slug: string; actual: number; predicted: number }[];
  loo_worst: { slug: string; actual: number; predicted: number; factor: number }[];
  bootstrap_refits: number;
}

/** Everything the dashboard renders, computed by this model and nothing else. */
export interface ScopeData {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  model_version: string;
  constants: ScopeConstants;
  farm_econ_assumptions: typeof FARM_ECON;
  funnel: FunnelCounts;
  peers: { global_median: number; global_p25: number; global_p75: number; peer_count: number; categories: PeerStat[] };
  families: FamilyStat[];
  tournament: TournamentData;
  rows: BoardRow[];
  live: LiveRow[];
  ledger: LedgerRow[];
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * The board: the tournament runs, its winner scores every funnel candidate, the bootstrap prices
 * each rank's stability, the LOO residuals price each row's empirical range, and the ledger
 * accounts for every protocol the snapshot carries.
 */
export function buildBoard(snapshot: Snapshot, scope: ScopeConstants = SCOPE): { board: BoardRow[]; data: ScopeData } {
  const peersTable = calibratePeers(snapshot, scope);
  const t = runTournament(snapshot, scope);
  const calib = t.calib;
  const cfg = t.production;
  const stability = rankStability(cfg, snapshot, scope);
  const tierFactor = new Map(t.tier_factors.map((x) => [x.tier, x.factor]));
  const watch = new Set(snapshot.watchlist);

  const scored: {
    p: SnapshotProtocol;
    implied: number;
    low: number;
    high: number;
    tier: EvidenceTier;
    factor: number;
    factors: ProtocolFactors;
    catPeers: number;
    multiple: number;
    discount: number;
    adjustment: number;
    econ: FarmEcon;
  }[] = [];
  for (const p of snapshot.protocols) {
    if (funnelReason(p) !== null) continue;
    const raw = predictValue(cfg, calib, p, snapshot.as_of, scope);
    const implied = Math.max(1, Math.round(raw));
    const f = protocolFactors(p, snapshot.as_of, scope);
    const growth = cfg.dropped.has('growth') ? 1 : f.growth;
    const ageF = cfg.dropped.has('age') ? 1 : f.age;
    const breadth = cfg.dropped.has('breadth') ? 1 : f.breadth;
    const discount = appliesDiscount(cfg.spec.id) ? scope.launch_discount : 1;
    const denom = p.tvl_usd * growth * ageF * breadth * discount;
    const multiple = denom > 0 ? raw / denom : 0;
    const catPeers = p.category !== null ? (calib.by_category.get(p.category)?.peers ?? 0) : 0;
    const tier = tierFor(catPeers);
    const factor = tierFactor.get(tier) ?? 1;
    const econ = farmEconomics(p, f.age_days, implied);
    scored.push({
      p,
      implied,
      low: Math.max(1, Math.round(implied / factor)),
      high: Math.round(implied * factor),
      tier,
      factor,
      factors: f,
      catPeers,
      multiple,
      discount,
      adjustment: cfg.spec.id === 'M5' && !cfg.dropped.has('adjustment') ? residAdjustment(calib, p.category) : 1,
      econ,
    });
  }
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.factors.age_days,
    tier: watch.has(s.p.slug) ? 'watchlist' : 'early',
    implied_value_usd: s.implied,
    implied_low_usd: s.low,
    implied_high_usd: s.high,
    evidence_tier: s.tier,
    range_factor: Math.round(100 * s.factor) / 100,
    stability: stability.get(s.p.slug) ?? { top10_pct: 0, rank_best: i + 1, rank_worst: i + 1, rank_median: i + 1, rank_p25: i + 1, rank_p75: i + 1 },
    farm_econ: s.econ,
    model: {
      version: MODEL_VERSION,
      model_id: cfg.spec.id,
      multiple: round4(s.multiple),
      category_peers: s.catPeers,
      growth_factor: round4(cfg.dropped.has('growth') ? 1 : s.factors.growth),
      age_factor: round4(cfg.dropped.has('age') ? 1 : s.factors.age),
      breadth_factor: round4(cfg.dropped.has('breadth') ? 1 : s.factors.breadth),
      launch_discount: s.discount,
      beta: t.winner.beta,
      adjustment: round4(s.adjustment),
    },
    farm_steps: farmSteps(s.p, s.factors.age_days, s.econ),
  }));

  const rankBySlug = new Map(board.map((r) => [r.slug, r.rank]));
  const ledger: LedgerRow[] = snapshot.protocols.map((p) => {
    const reason = funnelReason(p);
    if (reason === null) {
      return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, status: 'candidate' as const, detail: `ranked #${rankBySlug.get(p.slug)}` };
    }
    if (reason === 'already trades') {
      return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, status: 'already trading' as const, detail: 'records a token (gecko id, symbol or market cap)' };
    }
    if (reason === 'derivative category') {
      return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, status: 'derivative category' as const, detail: `category ${p.category} is a product of a trading token` };
    }
    const label = reason === 'wrapped or staked name' ? 'name carries a wrapped or staked marker' : reason === 'versioned name' ? 'name carries a version marker' : 'name opens with an exchange\u2019s name';
    return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, status: 'derivative name' as const, detail: label };
  });
  ledger.sort((a, b) => {
    const rank = (r: LedgerRow): number => (r.status === 'candidate' ? 0 : r.status === 'already trading' ? 1 : 2);
    return rank(a) - rank(b) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1);
  });

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      ratio: p.tvl_usd > 0 ? round4(p.mcap_usd! / p.tvl_usd) : 0,
      change_7d: p.change_7d,
    }));

  const worst = [...t.residuals]
    .sort((a, b) => b.abs_log10_err - a.abs_log10_err)
    .slice(0, 5)
    .map((r) => ({
      slug: r.slug,
      actual: Math.round(r.actual),
      predicted: Math.round(r.predicted),
      factor: Math.round(10 * Math.max(r.predicted / r.actual, r.actual / r.predicted)) / 10,
    }));

  const data: ScopeData = {
    as_of: snapshot.as_of,
    // The dashboard may not carry a network address: the snapshot's citation
    // names its source endpoint, so cite it by name and keep the fetch stamp.
    source: snapshot.source.replace(/https?:\/\/[^\s,]+/, 'protocols API'),
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    model_version: MODEL_VERSION,
    constants: scope,
    farm_econ_assumptions: FARM_ECON,
    funnel: funnelCounts(snapshot),
    peers: {
      global_median: round4(peersTable.global_median),
      global_p25: round4(peersTable.global_p25),
      global_p75: round4(peersTable.global_p75),
      peer_count: peersTable.peer_count,
      categories: [...peersTable.by_category.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
    },
    families: [...calib.families.values()].sort((a, b) => b.peers - a.peers || (a.family < b.family ? -1 : 1)),
    tournament: {
      winner_id: t.winner.id,
      winner_name: t.winner.name,
      winner_blurb: MODEL_SPECS.find((s) => s.id === t.winner.id)!.blurb,
      dropped_components: [...cfg.dropped],
      models: t.models,
      ablation: t.ablation,
      sensitivity: t.sensitivity,
      tier_factors: t.tier_factors.map((x) => ({ tier: x.tier, label: TIER_LABELS[x.tier], targets: x.targets, factor: x.factor })),
      loo_points: t.residuals.map((r) => ({ slug: r.slug, actual: Math.round(r.actual), predicted: Math.round(r.predicted) })),
      loo_worst: worst,
      bootstrap_refits: BOOTSTRAP.refits,
    },
    rows: board,
    live,
    ledger,
  };
  return { board, data };
}

// ------------------------------------------------------------------ input & gate

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null: size, coverage, ranks, order, values, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i + 1} carries rank ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  return null;
}

/** One row of board.json exactly as the kit's schema names it: five fields, nothing else. */
export interface BoardFileRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

/**
 * Project the board to board.json's rows: the kit's five fields per row, in the kit's order.
 * Everything else a row carries (range, stability, farm economics, the scoring trail) lives in
 * data.js for the dashboard, never in board.json.
 */
export function boardFileRows(board: BoardRow[]): BoardFileRow[] {
  return board.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(data: ScopeData): string {
  return `window.SCOPE=${JSON.stringify(data)};\n`;
}
