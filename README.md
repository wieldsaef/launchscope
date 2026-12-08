# LaunchScope — Token Launch Radar

[![Token Radar on make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![LaunchScope rank](https://make.fun/badge/token-radar-01/wieldsaef/launchscope/rank.svg)](https://make.fun/bounty/token-radar-01)
[![LaunchScope reward](https://make.fun/badge/token-radar-01/wieldsaef/launchscope/reward.svg)](https://make.fun/bounty/token-radar-01)

An entry for make.fun's [Token Radar](https://make.fun/bounty/token-radar-01)
bounty: every protocol in the sealed DefiLlama snapshot (14 Nov 2026) that
records no token, ranked by what its token could be worth on launch day —
with the working shown on the page, not hidden in the code.

## The model (launchscope-1)

No protocol name is hardcoded anywhere; the funnel, the multiples and the
ranking are all functions of the snapshot's own fields. Full write-up:
[METODOLOGI.md](METODOLOGI.md).

**The funnel.** The organiser's own watchlist definition, applied to the
whole universe, not just above its $50M floor: 758 protocols → 416 already
trading set aside → 342 record no token → 128 derivative categories out
(bridges, liquid staking, CEX and kin) → 16 derivative names out → **198
launch candidates ranked**, all 40 watchlist protocols covered.

**Implied launch value.** The anchor is what the market already pays for
the trading peers: the 128 protocols with a real market cap give a
market-cap-per-TVL multiple per category (global median 0.223x). Each
category's median is shrunk toward the global line (K = 8) and clamped,
then adjusted per protocol — seven-day TVL momentum (clamped hard, at
most ±50%), years run with no token (0.75–1.20), chain breadth (up to
+20%) — and a flat, openly stated 0.80 launch discount:

```
implied value = TVL x peer multiple (category) x growth x track record x chain breadth x 0.80
```

**Farm plans.** Every row carries a six-step plan built from its category
playbook: a dedicated wallet, the core action sized to the protocol's
scale on its main chain, a weekly qualifying rhythm, a hold window from
its age, an anti-phishing check before any claim, and a farm log.

## The dashboard

A static page, no network: the funnel with its counts, the methodology
panel with the per-category multiple table, a sortable and filterable
board of all 198 candidates, a per-protocol detail view that recomputes
its implied value from the row's own factors and checks it against the
board, and the 24 largest trading protocols set aside as the peer
evidence. Screenshots: the board, a detail view, a filtered view, and
the method view, in `screenshots/`.

## Run it

Node 22, standard library only:

```
node main.ts --input <snapshot.json|directory>
```

Reads the snapshot, writes `board.json` (the ranked board) and `data.js`,
copies `dashboard/` and `screenshots/`, and finishes with `dossier.json`
built by the vendored make.fun board library — byte for byte the dossier
the scorer rebuilds from the same files. The build is deterministic:
two runs produce identical bytes.
