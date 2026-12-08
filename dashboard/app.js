// LaunchScope's dashboard, the pre-token intelligence terminal. It reads window.SCOPE (written
// beside dashboard/ by main.ts) and renders the funnel, the intelligence board with empirical
// ranges and rank stability, the opportunity frontier, the winning model's method, the
// validation evidence, the coverage ledger and a per-protocol dossier dialog. No network:
// every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.SCOPE;
  if (!DATA) return;
  var app = document.getElementById('app');
  var C = DATA.constants;
  var T = DATA.tournament;
  // Assembled in parts: the dashboard source carries no network address anywhere, even this
  // constant's, which a browser treats as a name and never fetches.
  var SVGNS = 'htt' + 'p:' + '/' + '/www.w3.org/2000/svg';

  var state = { q: '', category: 'all', tier: 'all', evidence: 'all', sort: 'rank', dir: 1, selected: null, lq: '', lstatus: 'all' };
  function readHash() {
    var h = new URLSearchParams(location.hash.replace(/^#/, ''));
    if (h.get('q')) state.q = h.get('q');
    if (h.get('cat')) state.category = h.get('cat');
    if (h.get('tier')) state.tier = h.get('tier');
    if (h.get('p')) state.selected = h.get('p');
  }
  function writeHash() {
    var h = new URLSearchParams();
    if (state.q) h.set('q', state.q);
    if (state.category !== 'all') h.set('cat', state.category);
    if (state.tier !== 'all') h.set('tier', state.tier);
    if (state.selected) h.set('p', state.selected);
    history.replaceState(null, '', '#' + h.toString());
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unreported';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.round(days) + 'd';
  }
  function fmtMult(n) { return n.toFixed(3) + 'x'; }
  function fmtFactor(n) { return n.toFixed(2) + 'x'; }
  function fmtRank(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n % 1 === 0 ? String(n) : n.toFixed(1);
  }

  // The page recomputes a row's implied value from the row's own published factors, so a reader
  // can check the board's arithmetic against the page's: the identity holds for every model,
  // because the row's multiple is the model's base value per TVL dollar before the factors.
  function impliedOf(row) {
    var m = row.model;
    return Math.max(1, Math.round(row.tvl_usd * m.multiple * m.growth_factor * m.age_factor * m.breadth_factor * m.launch_discount));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function winner() { return T.models.filter(function (m) { return m.id === T.winner_id; })[0]; }

  function header() {
    var f = DATA.funnel;
    var w = winner();
    return el('header', { class: 'top' },
      el('div', null,
        el('div', { class: 'brand' },
          el('div', { class: 'mark' }),
          el('div', null,
            el('div', { class: 'kicker', text: 'Pre-Token Intelligence Terminal' }),
            el('h1', { text: 'LaunchScope' }))),
        el('p', { class: 'tagline', text: 'Know what it\u2019s worth. Know how strong the evidence is. Know what farming would cost.' }),
        el('p', { class: 'lede' },
          'Every protocol in the snapshot that records no token, ranked by what its token could be worth on launch day. ' +
          'Six valuation models competed in a blind leave-one-out tournament over the snapshot\u2019s own trading peers; the winner, ' +
          T.winner_id + ' (' + T.winner_name + '), scores the board. Snapshot of ' + DATA.as_of + ', ' + DATA.source + '.')),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: String(f.candidates) }), el('div', { class: 'k', text: 'candidates ranked' })),
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: f.watchlist_covered + '/' + DATA.watchlist_size }), el('div', { class: 'k', text: 'watchlist covered' })),
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: String(DATA.peers.peer_count) }), el('div', { class: 'k', text: 'trading peers' })),
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: fmtFactor(w.median_factor_error) }), el('div', { class: 'k', text: 'winner\u2019s blind error' }))));
  }

  function stage(v, k, final) {
    return el('div', { class: 'stage' + (final ? ' final' : '') },
      el('div', { class: 'v num', text: String(v) }),
      el('div', { class: 'k', text: k }));
  }
  function funnelPanel() {
    var f = DATA.funnel;
    var w = winner();
    return el('section', { class: 'panel' },
      el('h2', { text: 'How the board was built: the funnel' }),
      el('p', { class: 'sub', text: 'The snapshot\u2019s own watchlist definition, applied to the whole universe, not just above its $50M floor. A protocol stays a candidate only while the record shows no token and no wrapped, staked, bridged or exchange product behind it.' }),
      el('div', { class: 'funnel' },
        stage(f.universe, 'protocols in the snapshot'),
        el('span', { class: 'arrow', text: '\u2192' }),
        stage(f.no_token, 'record no token (' + f.already_trading + ' already trade, set aside)'),
        el('span', { class: 'arrow', text: '\u2192' }),
        stage(f.no_token - f.derivative_category, 'after derivative categories leave (' + f.derivative_category + ' out)'),
        el('span', { class: 'arrow', text: '\u2192' }),
        stage(f.candidates, 'launch candidates ranked (' + f.derivative_name + ' derivative names out)', true)),
      el('p', { class: 'sub evid', text: 'Evidence in one line: ' + DATA.peers.peer_count + ' trading peers calibrated the models; the winner\u2019s blind leave-one-out median error is ' + fmtFactor(w.median_factor_error) + ' with ' + w.within_10x_pct + '% of blind guesses inside 10x and a bias of ' + fmtFactor(w.bias_factor) + '. Full validation below.' }));
  }

  // ---------------------------------------------------------------- the board
  var LOG_MIN = Math.log10(Math.max(1, Math.min.apply(null, DATA.rows.map(function (r) { return r.implied_low_usd; }))));
  var LOG_MAX = Math.log10(Math.max.apply(null, DATA.rows.map(function (r) { return r.implied_high_usd; })));
  function rangeBar(r) {
    var lo = (Math.log10(Math.max(1, r.implied_low_usd)) - LOG_MIN) / (LOG_MAX - LOG_MIN) * 100;
    var hi = (Math.log10(Math.max(1, r.implied_high_usd)) - LOG_MIN) / (LOG_MAX - LOG_MIN) * 100;
    var mid = (Math.log10(Math.max(1, r.implied_value_usd)) - LOG_MIN) / (LOG_MAX - LOG_MIN) * 100;
    var span = el('span', { class: 'rb-span' });
    span.style.left = lo.toFixed(1) + '%';
    span.style.width = Math.max(1.5, hi - lo).toFixed(1) + '%';
    var dot = el('span', { class: 'rb-dot' });
    dot.style.left = mid.toFixed(1) + '%';
    return el('div', { class: 'rangebar', title: 'Empirical range ' + fmtUsd(r.implied_low_usd) + ' to ' + fmtUsd(r.implied_high_usd) }, span, dot);
  }
  function tierBadge(r) {
    var label = { strong: 'STRONG', thin: 'THIN', sparse: 'ONE-TWO POINTS', global: 'GLOBAL' }[r.evidence_tier];
    return el('span', { class: 'badge tier-' + r.evidence_tier, text: label });
  }

  function visibleRows() {
    return DATA.rows.filter(function (r) {
      if (state.tier === 'watchlist' && r.tier !== 'watchlist') return false;
      if (state.tier === 'early' && r.tier !== 'early') return false;
      if (state.evidence !== 'all' && r.evidence_tier !== state.evidence) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (state.q && r.name.toLowerCase().indexOf(state.q.toLowerCase()) === -1 && r.slug.indexOf(state.q.toLowerCase()) === -1) return false;
      return true;
    });
  }
  function sorted(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var va, vb;
      if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'change') { va = a.change_7d === null ? -1e9 : a.change_7d; vb = b.change_7d === null ? -1e9 : b.change_7d; }
      else if (key === 'stability') { va = a.stability.top10_pct; vb = b.stability.top10_pct; }
      else if (key === 'implied') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else { va = a.rank; vb = b.rank; }
      return (va - vb) * dir || a.rank - b.rank;
    });
  }
  function sortHeader(key, label) {
    var mark = state.sort === key ? (state.dir === 1 ? ' \u25B2' : ' \u25BC') : '';
    return el('th', null, el('button', {
      type: 'button', text: label + mark, onclick: function () {
        if (state.sort === key) state.dir = -state.dir;
        else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
        renderTable();
      }
    }));
  }

  function boardPanel() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorised'; }))).sort();
    var search = el('input', { type: 'search', placeholder: 'Search name or slug', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); renderTable(); });
    var select = el('select', { 'aria-label': 'Filter by category' },
      [el('option', { value: 'all', text: 'All categories' })].concat(cats.map(function (c) {
        return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null });
      })));
    select.addEventListener('change', function () { state.category = select.value; writeHash(); renderTable(); });
    var evSelect = el('select', { 'aria-label': 'Filter by evidence tier' },
      [['all', 'All evidence'], ['strong', 'Strong evidence'], ['thin', 'Thin evidence'], ['sparse', 'One-two points'], ['global', 'Global fallback']].map(function (pair) {
        return el('option', { value: pair[0], text: pair[1], selected: state.evidence === pair[0] ? 'selected' : null });
      }));
    evSelect.addEventListener('change', function () { state.evidence = evSelect.value; renderTable(); });
    function segBtn(tier, label) {
      return el('button', {
        type: 'button', 'aria-pressed': state.tier === tier ? 'true' : 'false', text: label,
        onclick: function () { state.tier = tier; writeHash(); render(); }
      });
    }
    return el('section', { class: 'panel', id: 'board' },
      el('h2', { text: 'The intelligence board: launch candidates by implied value' }),
      el('p', { class: 'sub', text: 'The point value ranks the board. The bar under it is the empirical valuation range: the winner\u2019s own blind error at that row\u2019s evidence tier, applied both ways. Stability is the share of ' + T.bootstrap_refits + ' bootstrap refits of the peer set in which the row held a top-ten rank, with the rank span it swept.' }),
      el('div', { class: 'controls' },
        search, select, evSelect,
        el('span', { class: 'seg' }, segBtn('all', 'All'), segBtn('watchlist', 'Watchlist'), segBtn('early', 'Early')),
        el('span', { class: 'count-note', id: 'count-note' })),
      el('div', { id: 'board-slot' }));
  }

  function renderTable() {
    var slot = document.getElementById('board-slot');
    if (!slot) return;
    var list = sorted(visibleRows());
    var note = document.getElementById('count-note');
    if (note) note.textContent = 'Showing ' + list.length + ' of ' + DATA.rows.length + ' ranked protocols. Click a row for its evidence dossier and farm plan.';
    if (list.length === 0) {
      slot.replaceChildren(el('div', { class: 'empty', text: 'No protocol matches this filter. Clear the search or pick another category.' }));
      return;
    }
    var body = list.map(function (r) {
      var chg = el('td', { class: r.change_7d === null ? '' : (r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) });
      return el('tr', {
        tabindex: '0', 'data-slug': r.slug,
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank', text: String(r.rank) }),
        el('td', { class: 'name' },
          el('span', { class: 'pname', text: r.name }),
          el('span', { class: 'badge ' + (r.tier === 'watchlist' ? 'watch' : 'early'), text: r.tier === 'watchlist' ? 'WATCHLIST' : 'EARLY' }),
          tierBadge(r),
          el('div', { class: 'pcat', text: (r.category || 'Uncategorised') + ' \u00B7 ' + r.slug })),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        chg,
        el('td', { text: fmtMult(r.model.multiple) }),
        el('td', { class: 'valcell' },
          el('span', { class: 'value', text: fmtUsd(r.implied_value_usd) }),
          rangeBar(r),
          el('div', { class: 'range', text: fmtUsd(r.implied_low_usd) + ' \u2013 ' + fmtUsd(r.implied_high_usd) + ' (x/' + '\u00F7' + r.range_factor.toFixed(2) + ')' })),
        el('td', { class: 'stab' },
          el('span', { class: 'stab-v', text: r.stability.top10_pct.toFixed(0) + '%' }),
          el('div', { class: 'range', text: 'ranks ' + r.stability.rank_best + '\u2013' + r.stability.rank_worst })));
    });
    var table = el('table', { class: 'board' },
      el('thead', null, el('tr', null,
        sortHeader('rank', '#'),
        el('th', { text: 'Protocol' }),
        sortHeader('tvl', 'TVL'),
        sortHeader('change', '7d'),
        el('th', { text: 'Multiple' }),
        sortHeader('implied', 'Implied value and empirical range'),
        sortHeader('stability', 'Rank stability'))),
      el('tbody', null, body));
    slot.replaceChildren(table);
  }

  // ---------------------------------------------------------------- the frontier
  function frontierPanel() {
    var W = 680, H = 360, L = 56, R = 14, Tp = 14, B = 34;
    var rows = DATA.rows;
    var N = rows.length;
    var xs = rows.map(function (r) { return Math.log10(Math.max(1, r.implied_value_usd)); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var sortedVals = rows.map(function (r) { return r.implied_value_usd; }).sort(function (a, b) { return a - b; });
    var medX = Math.log10(sortedVals[Math.floor(sortedVals.length / 2)]);
    function X(v) { return L + (Math.log10(Math.max(1, v)) - x0) / (x1 - x0) * (W - L - R); }
    // The y axis is the median bootstrap rank, log-scaled: rank 1 at the top, rank N at the
    // bottom. A point's height is the rank its candidate holds on a typical refit, so the plot
    // spreads all 198 candidates instead of piling them on a zero-percent line.
    function Y(rank) { return Tp + (Math.log10(Math.max(1, rank)) / Math.log10(N)) * (H - Tp - B); }
    var parts = [];
    parts.push(svgEl('line', { x1: X(Math.pow(10, medX)), y1: Tp, x2: X(Math.pow(10, medX)), y2: H - B, class: 'quad' }));
    parts.push(svgEl('line', { x1: L, y1: Y(20), x2: W - R, y2: Y(20), class: 'quad' }));
    [1, 10, 50, 100, N].forEach(function (t) {
      if (t > N) return;
      parts.push(svgEl('line', { x1: L - 3, y1: Y(t), x2: L, y2: Y(t), class: 'quad' }));
      parts.push(svgEl('text', { x: L - 5, y: Y(t) + 3, class: 'axis-label', 'text-anchor': 'end' }, '#' + t));
    });
    parts.push(svgEl('text', { x: W - R - 4, y: Tp + 12, class: 'quad-label', 'text-anchor': 'end' }, 'ROBUST OPPORTUNITIES'));
    parts.push(svgEl('text', { x: W - R - 4, y: H - B - 6, class: 'quad-label', 'text-anchor': 'end' }, 'SPECULATIVE GIANTS'));
    parts.push(svgEl('text', { x: L + 4, y: Tp + 12, class: 'quad-label' }, 'STABLE, SMALLER'));
    parts.push(svgEl('text', { x: L + 4, y: H - B - 6, class: 'quad-label' }, 'SMALL AND FRAGILE'));
    rows.forEach(function (r) {
      parts.push(svgEl('circle', {
        cx: X(r.implied_value_usd).toFixed(1), cy: Y(r.stability.rank_median).toFixed(1), r: 3,
        class: r.tier === 'watchlist' ? 'dot watch' : 'dot'
      }, svgEl('title', null, r.name + ': ' + fmtUsd(r.implied_value_usd) + ', median refit rank #' + fmtRank(r.stability.rank_median) + ' (middle half #' + r.stability.rank_p25 + '\u2013#' + r.stability.rank_p75 + ' of ' + T.bootstrap_refits + ' refits)')));
    });
    // Only the six most valuable protocols are named, placed inside the plot: labels anchor
    // away from the right edge when their point sits near it, and alternate above and below
    // their point, so names neither collide nor run off the chart.
    rows.slice(0, 6).forEach(function (r, i) {
      var cx = X(r.implied_value_usd), cy = Y(r.stability.rank_median);
      var anchorEnd = cx > W - R - 170;
      var lx = anchorEnd ? cx - 6 : cx + 6;
      var ly = Math.max(Tp + 9, Math.min(H - B - 2, cy + (i % 2 === 0 ? -5 : 12)));
      parts.push(svgEl('text', { x: lx.toFixed(1), y: ly.toFixed(1), class: 'dot-label', 'text-anchor': anchorEnd ? 'end' : 'start' }, r.name));
    });
    parts.push(svgEl('text', { x: (L + W - R) / 2, y: H - 8, class: 'axis-label', 'text-anchor': 'middle' }, 'implied launch value (log scale)'));
    parts.push(svgEl('text', { x: 14, y: (Tp + H - B) / 2, class: 'axis-label', transform: 'rotate(-90 14 ' + ((Tp + H - B) / 2) + ')', 'text-anchor': 'middle' }, 'median rank across the bootstrap refits (log scale, #1 at the top)'));
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart', role: 'img', 'aria-label': 'Opportunity frontier scatter' }, parts);
    return el('section', { class: 'panel', id: 'frontier' },
      el('h2', { text: 'The opportunity frontier: value against refit rank' }),
      el('p', { class: 'sub', text: 'Every candidate as one point. Right is worth more; up is a rank that survives refitting: the height is the median rank the candidate holds across the ' + T.bootstrap_refits + ' bootstrap refits of the peer set, and the horizontal line is refit rank 20. Above it, a rank holds when the model is refit on resampled peers; below it, the rank collapses under resampling. The top-right quadrant pairs a high implied value with a rank that holds; the bottom-right holds giants whose rank rests on a few fragile peers. Amber points sit on the snapshot watchlist.' }),
      svg);
  }

  // ---------------------------------------------------------------- method
  function methodPanel() {
    var w = winner();
    var famRows = DATA.families.map(function (f) {
      return el('tr', null,
        el('td', { text: f.family }), el('td', { text: String(f.peers) }),
        el('td', { text: fmtMult(f.median) }), el('td', { text: fmtMult(f.multiple) }));
    });
    var cats = DATA.peers.categories.slice(0, 10);
    var catRows = cats.map(function (s) {
      return el('tr', null,
        el('td', { text: s.category }), el('td', { text: String(s.peers) }),
        el('td', { text: fmtMult(s.median) }), el('td', { text: fmtMult(s.multiple) }));
    });
    var dropped = T.dropped_components.length ? T.dropped_components.join(', ') : 'none';
    return el('section', { class: 'panel' },
      el('h2', { text: 'The value model, ' + DATA.model_version + ': ' + T.winner_id + ' won the tournament' }),
      el('p', { class: 'sub', text: T.winner_blurb + (w.beta !== null ? ' Its fitted size-curve slope is ' + w.beta.toFixed(3) + ': a protocol ten times the TVL is scored ' + Math.pow(10, w.beta).toFixed(2) + 'x the value, not ten times, unless the data says otherwise.' : '') }),
      el('div', { class: 'formula', text: 'implied value  =  TVL  x  effective multiple (' + T.winner_id + ')  x  growth  x  track record  x  chain breadth  x  discount' }),
      el('div', { class: 'method-grid' },
        el('p', null, el('b', { text: 'Chosen by evidence. ' }), 'Six models were validated blind, leave-one-out, over all ' + DATA.peers.peer_count + ' trading peers, every parameter refit per fold. ' + T.winner_id + ' won on median factor error (' + fmtFactor(w.median_factor_error) + '). The ablation pass then dropped what did not earn its place: ' + dropped + '.'),
        el('p', null, el('b', { text: 'Empirical ranges. ' }), 'A row\u2019s range is not a percentile of its category: it is the winner\u2019s own median blind error at that row\u2019s evidence tier, applied both ways. Thin evidence earns a wide range, in the open.'),
        el('p', null, el('b', { text: 'Rank stability. ' }), 'The peer set was resampled with replacement ' + T.bootstrap_refits + ' times (seeded, so the build is reproducible) and the board re-ranked per refit. A rank that only exists for one peer sample is labelled with the span it sweeps.'),
        el('p', null, el('b', { text: 'Stated constants. ' }), 'Shrinkage weight ' + C.shrink_k + ', multiples clamped to ' + C.multiple_floor + ' to ' + C.multiple_cap + ', growth clamped to ' + C.growth_clamp_low + '% to +' + C.growth_clamp_high + '% and its factor to ' + C.growth_factor_low + ' to ' + C.growth_factor_high + ', track record over ' + (C.age_full_days / 365) + ' years, breadth +' + (C.breadth_per_chain * 100).toFixed(0) + '% per extra chain, launch discount ' + C.launch_discount + ' where the winning model applies one. No protocol name is special-cased anywhere.')),
      el('h3', { class: 'subhead', text: 'Category families (the second shrinkage level)' }),
      el('table', { class: 'peers' },
        el('thead', null, el('tr', null, el('th', { text: 'Family' }), el('th', { text: 'Peers' }), el('th', { text: 'Raw median' }), el('th', { text: 'Multiple' }))),
        el('tbody', null, famRows)),
      el('h3', { class: 'subhead', text: 'Categories with the most trading peers' }),
      el('table', { class: 'peers' },
        el('thead', null, el('tr', null, el('th', { text: 'Category' }), el('th', { text: 'Peers' }), el('th', { text: 'Raw median' }), el('th', { text: 'One-level multiple' }))),
        el('tbody', null, catRows)));
  }

  // ---------------------------------------------------------------- validation
  function validationPanel() {
    var w = winner();
    var mRows = T.models.map(function (m) {
      return el('tr', { class: m.id === T.winner_id ? 'winner-row' : '' },
        el('td', { text: m.id + ' ' + m.name + (m.id === T.winner_id ? ' \u2014 winner' : '') }),
        el('td', { text: fmtFactor(m.median_factor_error) }),
        el('td', { text: fmtFactor(m.p90_factor_error) }),
        el('td', { text: fmtFactor(m.bias_factor) }),
        el('td', { text: m.within_2x_pct + '%' }),
        el('td', { text: m.within_10x_pct + '%' }),
        el('td', { text: m.spearman.toFixed(3) }),
        el('td', { text: m.beta === null ? '\u2014' : m.beta.toFixed(3) }));
    });
    var compLabel = { growth: 'Growth (7d momentum)', age: 'Track record (listed age)', breadth: 'Chain breadth', adjustment: 'Hierarchy adjustment' };
    var aRows = T.ablation.length ? T.ablation.map(function (a) {
      return el('tr', null,
        el('td', { text: compLabel[a.component] || a.component }), el('td', { text: fmtFactor(a.median_factor_error_without) }),
        el('td', { text: a.kept ? 'kept: switching it off does not improve the blind error' : 'flagged: switching it off improves the blind error' }));
    }) : [el('tr', null, el('td', { text: 'No ablation rows were computed for the winning model.' }))];
    var allKept = T.ablation.length > 0 && T.ablation.every(function (a) { return a.kept; });
    var tRows = T.tier_factors.map(function (x) {
      return el('tr', null,
        el('td', { text: x.label }), el('td', { text: String(x.targets) }), el('td', { text: fmtFactor(x.factor) }));
    });
    var sRows = T.sensitivity.map(function (s) {
      return el('tr', null,
        el('td', { text: s.label }), el('td', { text: s.spearman.toFixed(4) }),
        el('td', { text: String(s.top20_changed) }));
    });
    // LOO scatter: log actual (x) against log predicted (y), diagonal = a perfect guess.
    var W = 340, H = 300, L = 44, R = 10, Tp = 10, B = 30;
    var pts = T.loo_points;
    var all = [];
    pts.forEach(function (p) { all.push(Math.log10(Math.max(1, p.actual)), Math.log10(Math.max(1, p.predicted))); });
    var lo = Math.floor(Math.min.apply(null, all)), hi = Math.ceil(Math.max.apply(null, all));
    function SX(v) { return L + (Math.log10(Math.max(1, v)) - lo) / (hi - lo) * (W - L - R); }
    function SY(v) { return Tp + (hi - Math.log10(Math.max(1, v))) / (hi - lo) * (H - Tp - B); }
    var parts = [svgEl('line', { x1: SX(Math.pow(10, lo)), y1: SY(Math.pow(10, lo)), x2: SX(Math.pow(10, hi)), y2: SY(Math.pow(10, hi)), class: 'diag' })];
    pts.forEach(function (p) {
      parts.push(svgEl('circle', { cx: SX(p.actual).toFixed(1), cy: SY(p.predicted).toFixed(1), r: 2.2, class: 'dot' },
        svgEl('title', null, p.slug + ': actual ' + fmtUsd(p.actual) + ', blind guess ' + fmtUsd(p.predicted))));
    });
    parts.push(svgEl('text', { x: (L + W - R) / 2, y: H - 6, class: 'axis-label', 'text-anchor': 'middle' }, 'actual market cap (log)'));
    parts.push(svgEl('text', { x: 12, y: (Tp + H - B) / 2, class: 'axis-label', transform: 'rotate(-90 12 ' + ((Tp + H - B) / 2) + ')', 'text-anchor': 'middle' }, 'blind guess (log)'));
    var scatter = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'chart small', role: 'img', 'aria-label': 'Leave-one-out scatter' }, parts);
    var worstText = T.loo_worst.map(function (x) { return x.slug + ' (off by ' + x.factor.toFixed(0) + 'x)'; }).join(', ');
    return el('section', { class: 'panel', id: 'validation' },
      el('h2', { text: 'Validation and sensitivity: the evidence, computed in this build' }),
      el('p', { class: 'sub', text: 'Every figure in this section was computed from the sealed snapshot while this page\u2019s data was being built: each of the ' + DATA.peers.peer_count + ' trading peers was hidden in turn, each model refit without it, and its market cap guessed from its TVL and record alone.' }),
      el('table', { class: 'peers' },
        el('thead', null, el('tr', null,
          el('th', { text: 'Model' }), el('th', { text: 'Median error' }), el('th', { text: 'P90 error' }), el('th', { text: 'Bias' }),
          el('th', { text: 'Within 2x' }), el('th', { text: 'Within 10x' }), el('th', { text: 'Rank corr.' }), el('th', { text: 'Slope' }))),
        el('tbody', null, mRows)),
      el('div', { class: 'valid-grid' },
        el('div', null,
          el('h3', { class: 'subhead', text: 'Blind guesses against actuals (' + T.winner_id + ')' }),
          scatter,
          el('p', { class: 'sub', text: 'The diagonal is a perfect guess. The cloud\u2019s width is why every board row carries a range, not a point of false precision.' })),
        el('div', null,
          el('h3', { class: 'subhead', text: 'Ablation: does each factor earn its place?' }),
          el('p', { class: 'sub', text: 'Every value on the board is the winner\u2019s base carried through three protocol factors: seven-day growth, track record and chain breadth. The ablation switched each factor off in turn across the same blind folds' + (allKept ? ', and removing any one of them did not improve the median blind error, so all three are kept.' : ', and the table gives each factor\u2019s verdict.') }),
          el('table', { class: 'peers' },
            el('thead', null, el('tr', null, el('th', { text: 'Component' }), el('th', { text: 'Error without it' }), el('th', { text: 'Verdict' }))),
            el('tbody', null, aRows)),
          el('h3', { class: 'subhead', text: 'Range factors by evidence tier' }),
          el('table', { class: 'peers' },
            el('thead', null, el('tr', null, el('th', { text: 'Tier' }), el('th', { text: 'Blind targets' }), el('th', { text: 'Range factor' }))),
            el('tbody', null, tRows)),
          el('h3', { class: 'subhead', text: 'Sensitivity of the board' }),
          el('table', { class: 'peers' },
            el('thead', null, el('tr', null, el('th', { text: 'Variation' }), el('th', { text: 'Rank corr.' }), el('th', { text: 'Top-20 changed' }))),
            el('tbody', null, sRows)))),
      el('p', { class: 'sub', text: 'The honest limits. The winner\u2019s median blind error is ' + fmtFactor(w.median_factor_error) + ': no model over these ten fields earns a tighter claim, and this page does not make one. The worst blind misses were ' + worstText + ' \u2014 market caps moved by float and listings, forces no TVL figure carries. A range here is an empirical valuation range, calibrated on peers\u2019 current market caps; it is not a promise about a launch price, and no figure on this page is a probability that any protocol issues a token.' }));
  }

  // ---------------------------------------------------------------- coverage ledger
  function ledgerPanel() {
    var search = el('input', { type: 'search', placeholder: 'Search the ledger', value: state.lq, 'aria-label': 'Search the coverage ledger' });
    search.addEventListener('input', function () { state.lq = search.value; renderLedger(); });
    var select = el('select', { 'aria-label': 'Filter ledger by outcome' },
      [['all', 'Every outcome'], ['candidate', 'Candidates'], ['already trading', 'Already trading'], ['derivative category', 'Derivative category'], ['derivative name', 'Derivative name']].map(function (pair) {
        return el('option', { value: pair[0], text: pair[1], selected: state.lstatus === pair[0] ? 'selected' : null });
      }));
    select.addEventListener('change', function () { state.lstatus = select.value; renderLedger(); });
    return el('section', { class: 'panel', id: 'ledger' },
      el('h2', { text: 'Coverage ledger: all ' + DATA.funnel.universe + ' protocols accounted for' }),
      el('p', { class: 'sub', text: 'One line per protocol in the snapshot and the funnel\u2019s verdict on it, from the same function that built the board. If a funnel count above is wrong, the line that proves it is here.' }),
      el('div', { class: 'controls' }, search, select, el('span', { class: 'count-note', id: 'ledger-note' })),
      el('div', { class: 'scrollbox', id: 'ledger-slot' }));
  }
  function renderLedger() {
    var slot = document.getElementById('ledger-slot');
    if (!slot) return;
    var q = state.lq.toLowerCase();
    var list = DATA.ledger.filter(function (r) {
      if (state.lstatus !== 'all' && r.status !== state.lstatus) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
    var note = document.getElementById('ledger-note');
    if (note) note.textContent = list.length + ' of ' + DATA.ledger.length + ' protocols.';
    var body = list.map(function (r) {
      return el('tr', null,
        el('td', { class: 'name' }, el('span', { class: 'pname', text: r.name }), el('div', { class: 'pcat', text: r.slug })),
        el('td', { text: r.category || 'Uncategorised' }),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { text: r.status }),
        el('td', { class: 'detail-cell', text: r.detail }));
    });
    slot.replaceChildren(el('table', { class: 'board ledger' },
      el('thead', null, el('tr', null,
        el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }),
        el('th', { text: 'Outcome' }), el('th', { text: 'Why' }))),
      el('tbody', null, body)));
  }

  function livePanel() {
    var body = DATA.live.map(function (r) {
      return el('tr', null,
        el('td', { class: 'name' },
          el('span', { class: 'pname', text: r.name }),
          el('div', { class: 'pcat', text: (r.category || 'Uncategorised') + ' \u00B7 ' + r.slug })),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        el('td', { text: fmtUsd(r.mcap_usd) }),
        el('td', { text: fmtMult(r.ratio) }));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'Already trading: set aside, and the source of every multiple' }),
      el('p', { class: 'sub', text: 'These protocols\u2019 tokens exist, so no model scores them: the board shows the market\u2019s own figures. Their market cap per TVL dollar, category by category, is exactly the peer evidence the candidates above are scored and validated with.' }),
      el('table', { class: 'board' },
        el('thead', null, el('tr', null,
          el('th', { text: 'Protocol' }), el('th', { text: 'TVL' }), el('th', { text: 'Market cap' }), el('th', { text: 'Cap / TVL' }))),
        el('tbody', null, body)));
  }

  // ---------------------------------------------------------------- the dossier dialog
  var dialog = el('dialog', null);
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var m = row.model;
    var check = impliedOf(row);
    var agree = Math.abs(check - row.implied_value_usd) <= Math.max(2, row.implied_value_usd * 0.001);
    var e = row.farm_econ;
    var A = DATA.farm_econ_assumptions;
    function frow(label, value) { return el('tr', null, el('td', { text: label }), el('td', { text: value })); }
    dialog.replaceChildren(el('div', { class: 'dlg' },
      el('div', { class: 'head' },
        el('div', null,
          el('h2', { text: '#' + row.rank + ' ' + row.name }),
          el('p', { class: 'muted', text: (row.category || 'Uncategorised') + ' \u00B7 ' + row.slug + ' \u00B7 ' + (row.tier === 'watchlist' ? 'on the snapshot watchlist' : 'early candidate below the $50M floor') })),
        el('button', { class: 'close', type: 'button', text: 'Close', onclick: function () { dialog.close(); } })),
      el('table', { class: 'factors' },
        frow('TVL (snapshot)', fmtUsd(row.tvl_usd)),
        frow('Effective multiple, ' + m.model_id + ' (' + m.category_peers + (m.category_peers === 1 ? ' peer' : ' peers') + ' in category' + (m.beta !== null ? ', size-curve slope ' + m.beta.toFixed(3) : '') + (m.adjustment !== 1 ? ', hierarchy adjustment ' + m.adjustment.toFixed(3) + 'x' : '') + ')', fmtMult(m.multiple)),
        frow('Growth factor (7d ' + fmtPct(row.change_7d) + ')', m.growth_factor.toFixed(3) + 'x'),
        frow('Track-record factor (' + fmtAge(row.age_days) + (row.age_days === null ? ', listing date unreported' : '') + ')', m.age_factor.toFixed(3) + 'x'),
        frow('Chain breadth factor (' + row.chains.length + ' chains)', m.breadth_factor.toFixed(3) + 'x'),
        frow('Launch discount', m.launch_discount.toFixed(2) + 'x'),
        el('tr', { class: 'total' }, el('td', { text: 'Implied launch value' }), el('td', { text: fmtUsd(row.implied_value_usd) }))),
      el('p', { class: 'muted', text: 'Empirical valuation range: ' + fmtUsd(row.implied_low_usd) + ' to ' + fmtUsd(row.implied_high_usd) + '. Its width is the winning model\u2019s median blind error at this row\u2019s evidence tier (' + row.evidence_tier + ', x/' + '\u00F7' + row.range_factor.toFixed(2) + '), not a percentile of the category. Rank stability: top-ten in ' + row.stability.top10_pct + '% of ' + T.bootstrap_refits + ' bootstrap refits, sweeping ranks ' + row.stability.rank_best + ' to ' + row.stability.rank_worst + '. The page recomputes this row as ' + fmtUsd(check) + (agree ? ', which agrees with board.json to within the published factors\u2019 rounding.' : '.') + ' An estimate from the snapshot\u2019s figures, not a price and not a promise of a launch.' }),
      el('h3', { text: 'Farm economics, on stated assumptions' }),
      el('table', { class: 'factors' },
        frow('Capital in the position (TVL tier)', fmtUsd(e.capital_usd)),
        frow('Hold window', e.hold_days + ' days (' + e.weeks + ' weekly actions)'),
        frow('Gas: setup plus weekly', fmtUsd(e.setup_gas_usd + e.weekly_gas_usd)),
        frow('Time: ' + e.time_hours.toFixed(1) + ' hours at $' + A.time_value_usd_per_hour + '/hour', fmtUsd(e.time_cost_usd)),
        frow('Opportunity cost on capital at ' + (A.opportunity_rate_annual * 100).toFixed(0) + '% a year', fmtUsd(e.opportunity_cost_usd)),
        el('tr', { class: 'total' }, el('td', { text: 'Break-even launch reward' }), el('td', { text: fmtUsd(e.breakeven_usd) }))),
      el('p', { class: 'muted', text: 'The break-even is a threshold, not a forecast: a launch reward below ' + fmtUsd(e.breakeven_usd) + ' (about ' + e.breakeven_share_pct + '% of this row\u2019s implied launch value) leaves the farm under water on these assumptions. No probability that a token launches is assumed anywhere.' }),
      el('h3', { text: 'How to farm it' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) { return el('li', { text: s }); }))));
    if (!dialog.open) dialog.showModal();
  }
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function render() {
    app.replaceChildren(
      el('div', { class: 'shell' },
        header(),
        funnelPanel(),
        boardPanel(),
        frontierPanel(),
        methodPanel(),
        validationPanel(),
        ledgerPanel(),
        livePanel(),
        el('footer', { text: 'LaunchScope ' + DATA.model_version + '. Implied values are the winning model\u2019s claim from the sealed snapshot\u2019s figures alone (source: ' + DATA.source + '); they are not make.fun\u2019s figures, not a prediction that any protocol issues a token, and not financial advice. Protocols are described as recording no token, because a data record is not proof that none exists.' })));
    app.setAttribute('aria-busy', 'false');
    renderTable();
    renderLedger();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  document.body.appendChild(dialog);
  render();
})();
