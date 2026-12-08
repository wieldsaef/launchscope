// LaunchScope's model: one sealed snapshot in, one ranked launch board out.
//
// The method, in short (METODOLOGI.md states it in full):
//   1. A funnel, taken from the snapshot's own published watchlist definition and applied to the
//      whole universe, keeps the protocols that record no token and are not a wrapped, staked,
//      bridged or exchange product of one that already trades. The house watchlist is the floor:
//      every one of its slugs is on the board, and the board reaches far below its $50M line.
//   2. An implied launch value anchored in the snapshot's own market: the protocols whose token
//      already trades and carries a market cap are the peers. Each peer pays mcap_usd / tvl_usd
//      for a dollar of TVL; the category median of that ratio, shrunk toward the global median
//      by the peer count, is the multiple a pre-token protocol in that category is scored with.
//   3. Three per-protocol adjustments from the snapshot's figures alone (seven-day momentum,
//      track record without a token, chain breadth) and one stated launch discount.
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
export const MODEL_VERSION = 'launchscope-1';

/** How many already-trading protocols the dashboard's set-aside table carries, by market cap. */
export const LIVE_ROWS = 24;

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

// ------------------------------------------------------------------ peer multiples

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

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** The q-quantile of an ascending array (nearest rank), or 0 for an empty one. */
function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  const at = Math.min(sortedAsc.length - 1, Math.max(0, Math.round(q * (sortedAsc.length - 1))));
  return sortedAsc[at]!;
}

/** Shrink one category figure toward the global one by the category's peer count. */
function shrink(categoryFigure: number, globalFigure: number, peers: number, k: number): number {
  return (peers * categoryFigure + k * globalFigure) / (peers + k);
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

// ------------------------------------------------------------------ scoring

const DAY_MS = 86_400_000;

/** Whole days from a listing date to the snapshot's date, clamped at zero; null when unreported. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The four factors one candidate is scored with, each traceable to the snapshot's figures. */
export interface ScoreFactors {
  multiple: number;
  growth: number;
  age: number;
  breadth: number;
  discount: number;
}

/** Score one candidate: the factors and the implied launch value they produce. */
export function scoreCandidate(
  p: SnapshotProtocol,
  asOf: string,
  peers: PeerTable,
  scope: ScopeConstants = SCOPE,
): { implied: number; low: number; high: number; factors: ScoreFactors; stat: PeerStat; age: number | null } {
  const stat = peerStatFor(peers, p.category, scope);
  const rawGrowth = p.change_7d === null ? 0 : clamp(p.change_7d, scope.growth_clamp_low, scope.growth_clamp_high);
  const growth = p.change_7d === null ? 1 : clamp(1 + scope.growth_slope * rawGrowth, scope.growth_factor_low, scope.growth_factor_high);
  const age = ageDays(asOf, p.listed_at);
  const ageForScore = age ?? scope.age_unknown_days;
  const ageFactor = scope.age_base + scope.age_span * (Math.min(Math.max(ageForScore, 0), scope.age_full_days) / scope.age_full_days);
  const breadth = 1 + scope.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), scope.breadth_max_extra);
  const factors: ScoreFactors = { multiple: stat.multiple, growth, age: ageFactor, breadth, discount: scope.launch_discount };
  const rest = growth * ageFactor * breadth * scope.launch_discount;
  const implied = Math.max(1, Math.round(p.tvl_usd * stat.multiple * rest));
  const low = Math.max(1, Math.round(p.tvl_usd * stat.multiple_p25 * rest));
  const high = Math.max(1, Math.round(p.tvl_usd * stat.multiple_p75 * rest));
  return { implied, low, high, factors, stat, age };
}

// ------------------------------------------------------------------ farm plans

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
 * beyond naming the protocol the step is about.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const gas = gasFor(capital);
  const hold = holdDaysFor(age);
  const { core, weekly } = playbookActions(playbookFor(p.category), p.name, chain, capital);
  return [
    stepText(
      `Set up one fresh wallet for ${p.name} alone, fund it from your main wallet, and keep its seed phrase offline on paper.`,
      'under $3 of gas for the funding transfer',
      '5 minutes',
    ),
    stepText(core, `$${capital} of capital and about $${gas} of gas`, '15 minutes to set up'),
    stepText(weekly, 'about $2 of gas a week', '10 minutes a week'),
    stepText(
      `Hold the position for at least ${hold} days so the activity appears in more than one weekly snapshot the protocol might take.`,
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

/** One row of board.json: the ranked board's row, with its whole scoring trail. */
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
  implied_low_usd: number;
  implied_high_usd: number;
  model: {
    version: string;
    multiple: number;
    category_peers: number;
    growth_factor: number;
    age_factor: number;
    breadth_factor: number;
    launch_discount: number;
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

/** Everything the dashboard renders, computed by this model and nothing else. */
export interface ScopeData {
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  model_version: string;
  constants: ScopeConstants;
  funnel: FunnelCounts;
  peers: { global_median: number; global_p25: number; global_p75: number; peer_count: number; categories: PeerStat[] };
  rows: BoardRow[];
  live: LiveRow[];
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The board: every funnel candidate scored, ranked by implied value, ranks exactly 1..N. */
export function buildBoard(snapshot: Snapshot, scope: ScopeConstants = SCOPE): { board: BoardRow[]; data: ScopeData } {
  const peers = calibratePeers(snapshot, scope);
  const watch = new Set(snapshot.watchlist);
  const scored: { p: SnapshotProtocol; implied: number; low: number; high: number; factors: ScoreFactors; stat: PeerStat; age: number | null }[] = [];
  for (const p of snapshot.protocols) {
    if (funnelReason(p) !== null) continue;
    scored.push({ p, ...scoreCandidate(p, snapshot.as_of, peers, scope) });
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
    age_days: s.age,
    tier: watch.has(s.p.slug) ? 'watchlist' : 'early',
    implied_value_usd: s.implied,
    implied_low_usd: s.low,
    implied_high_usd: s.high,
    model: {
      version: MODEL_VERSION,
      multiple: round4(s.factors.multiple),
      category_peers: s.stat.peers,
      growth_factor: round4(s.factors.growth),
      age_factor: round4(s.factors.age),
      breadth_factor: round4(s.factors.breadth),
      launch_discount: scope.launch_discount,
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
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
  const data: ScopeData = {
    as_of: snapshot.as_of,
    // The dashboard may not carry a network address: the snapshot's citation
    // names its source endpoint, so cite it by name ("DefiLlama protocols
    // API") and keep the fetch stamp, never the URL itself.
    source: snapshot.source.replace(/https?:\/\/[^\s,]+/, 'protocols API'),
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    model_version: MODEL_VERSION,
    constants: scope,
    funnel: funnelCounts(snapshot),
    peers: {
      global_median: round4(peers.global_median),
      global_p25: round4(peers.global_p25),
      global_p75: round4(peers.global_p75),
      peer_count: peers.peer_count,
      categories: [...peers.by_category.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1)),
    },
    rows: board,
    live,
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

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(data: ScopeData): string {
  return `window.SCOPE=${JSON.stringify(data)};\n`;
}
