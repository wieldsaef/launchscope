// LaunchScope's dashboard. It reads window.SCOPE (written beside dashboard/ by main.ts) and renders
// the funnel, the method, the ranked board, the set-aside trading table and a per-protocol detail
// dialog with the scoring trail and the farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.SCOPE;
  if (!DATA) return;
  var app = document.getElementById('app');
  var C = DATA.constants;

  var state = { q: '', category: 'all', tier: 'all', sort: 'rank', dir: 1, selected: null };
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

  // The page recomputes a row's implied value from the row's own published factors, so a reader can
  // check the board's arithmetic against the page's: the two agree to within the factors' rounding.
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

  function header() {
    var f = DATA.funnel;
    return el('header', { class: 'top' },
      el('div', null,
        el('div', { class: 'brand' },
          el('div', { class: 'mark' }),
          el('div', null,
            el('div', { class: 'kicker', text: 'Token Launch Radar' }),
            el('h1', { text: 'LaunchScope' }))),
        el('p', { class: 'lede' },
          'Every protocol in the snapshot that records no token, ranked by what its token could be worth on launch day. ' +
          'The value is anchored in the snapshot itself: the market caps trading protocols already carry per dollar of TVL, ' +
          'read category by category. Snapshot of ' + DATA.as_of + ', ' + DATA.source + '.')),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: String(f.candidates) }), el('div', { class: 'k', text: 'candidates ranked' })),
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: f.watchlist_covered + '/' + DATA.watchlist_size }), el('div', { class: 'k', text: 'watchlist covered' })),
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: String(DATA.peers.peer_count) }), el('div', { class: 'k', text: 'trading peers' })),
        el('div', { class: 'stat' }, el('div', { class: 'v num', text: fmtMult(DATA.peers.global_median) }), el('div', { class: 'k', text: 'median peer value' }))));
  }

  function stage(v, k, final) {
    return el('div', { class: 'stage' + (final ? ' final' : '') },
      el('div', { class: 'v num', text: String(v) }),
      el('div', { class: 'k', text: k }));
  }
  function funnelPanel() {
    var f = DATA.funnel;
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
        stage(f.candidates, 'launch candidates ranked (' + f.derivative_name + ' derivative names out)', true)));
  }

  function methodPanel() {
    var cats = DATA.peers.categories.slice(0, 10);
    var rows = cats.map(function (s) {
      return el('tr', null,
        el('td', { text: s.category }),
        el('td', { text: String(s.peers) }),
        el('td', { text: fmtMult(s.median) }),
        el('td', { text: fmtMult(s.multiple) }));
    });
    return el('section', { class: 'panel' },
      el('h2', { text: 'The value model, ' + DATA.model_version }),
      el('div', { class: 'formula', text: 'implied value  =  TVL  x  peer multiple (category)  x  growth  x  track record  x  chain breadth  x  0.80 launch discount' }),
      el('div', { class: 'method-grid' },
        el('p', null, el('b', { text: 'Peer multiple. ' }), 'Trading protocols are the peers: the market pays a median of ' + fmtMult(DATA.peers.global_median) + ' of market cap per $1 of TVL across all ' + DATA.peers.peer_count + ' of them. Each category\u2019s own median is shrunk toward that global line by its peer count (weight ' + C.shrink_k + '), so a category with three peers is not trusted like one with thirty.'),
        el('p', null, el('b', { text: 'Growth. ' }), 'Seven-day TVL change, clamped to ' + C.growth_clamp_low + '% to +' + C.growth_clamp_high + '%, moves a value by at most half: the snapshot\u2019s noisiest figure is never allowed to dominate.'),
        el('p', null, el('b', { text: 'Track record. ' }), 'Years run with no token and TVL still held count for the value: the factor runs ' + C.age_base.toFixed(2) + ' to ' + (C.age_base + C.age_span).toFixed(2) + ' over ' + (C.age_full_days / 365) + ' years. An unreported listing date scores as one year and is flagged.'),
        el('p', null, el('b', { text: 'Breadth and discount. ' }), 'Each chain past the first adds ' + (C.breadth_per_chain * 100).toFixed(0) + '% (to +' + (C.breadth_per_chain * C.breadth_max_extra * 100).toFixed(0) + '%): the same TVL spread over more chains is a wider user surface. A flat 0.80 launch discount is then stated openly: a day-one token carries no liquidity premium and an unlock overhang.')),
      el('table', { class: 'peers' },
        el('thead', null, el('tr', null,
          el('th', { text: 'Category' }), el('th', { text: 'Peers' }), el('th', { text: 'Raw median' }), el('th', { text: 'Multiple used' }))),
        el('tbody', null, rows)),
      el('p', { class: 'sub', text: 'The ten categories with the most trading peers. Every other category uses its own shrunk multiple, or the global median when it has no measured peer. No protocol name is special-cased anywhere in the model.' }));
  }

  function visibleRows() {
    return DATA.rows.filter(function (r) {
      if (state.tier === 'watchlist' && r.tier !== 'watchlist') return false;
      if (state.tier === 'early' && r.tier !== 'early') return false;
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
      else if (key === 'age') { va = a.age_days === null ? -1 : a.age_days; vb = b.age_days === null ? -1 : b.age_days; }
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
        render();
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
    function segBtn(tier, label) {
      return el('button', {
        type: 'button', 'aria-pressed': state.tier === tier ? 'true' : 'false', text: label,
        onclick: function () { state.tier = tier; writeHash(); render(); }
      });
    }
    var panel = el('section', { class: 'panel', id: 'board' },
      el('h2', { text: 'The board: launch candidates by implied value' }),
      el('div', { class: 'controls' },
        search, select,
        el('span', { class: 'seg' }, segBtn('all', 'All'), segBtn('watchlist', 'Watchlist'), segBtn('early', 'Early')),
        el('span', { class: 'count-note', id: 'count-note' })),
      el('div', { id: 'board-slot' }));
    return panel;
  }

  function renderTable() {
    var slot = document.getElementById('board-slot');
    if (!slot) return;
    var list = sorted(visibleRows());
    var note = document.getElementById('count-note');
    if (note) note.textContent = 'Showing ' + list.length + ' of ' + DATA.rows.length + ' ranked protocols. Click a row for its scoring trail and farm plan.';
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
          el('div', { class: 'pcat', text: (r.category || 'Uncategorised') + ' \u00B7 ' + r.slug })),
        el('td', { text: r.chains.length === 0 ? 'n/a' : r.chains[0] + (r.chains.length > 1 ? ' +' + (r.chains.length - 1) : '') }),
        el('td', { text: fmtUsd(r.tvl_usd) }),
        chg,
        el('td', { text: fmtAge(r.age_days) }),
        el('td', { text: fmtMult(r.model.multiple) }),
        el('td', null,
          el('span', { class: 'value', text: fmtUsd(r.implied_value_usd) }),
          el('div', { class: 'range', text: fmtUsd(r.implied_low_usd) + ' \u2013 ' + fmtUsd(r.implied_high_usd) })));
    });
    var table = el('table', { class: 'board' },
      el('thead', null, el('tr', null,
        sortHeader('rank', '#'),
        el('th', { text: 'Protocol' }),
        el('th', { text: 'Chains' }),
        sortHeader('tvl', 'TVL'),
        sortHeader('change', '7d'),
        sortHeader('age', 'Age'),
        el('th', { text: 'Multiple' }),
        sortHeader('implied', 'Implied value'))),
      el('tbody', null, body));
    slot.replaceChildren(table);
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
      el('p', { class: 'sub', text: 'These protocols\u2019 tokens exist, so no model scores them: the board shows the market\u2019s own figures. Their market cap per TVL dollar, category by category, is exactly the peer evidence the candidates above are scored with. The ' + DATA.peers.peer_count + ' peers with a positive measured market cap set the multiples; protocols recording a market cap of zero are not peers.' }),
      el('table', { class: 'board' },
        el('thead', null, el('tr', null,
          el('th', { text: 'Protocol' }), el('th', { text: 'TVL' }), el('th', { text: 'Market cap' }), el('th', { text: 'Cap / TVL' }))),
        el('tbody', null, body)));
  }

  var dialog = el('dialog', null);
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var m = row.model;
    var check = impliedOf(row);
    var agree = Math.abs(check - row.implied_value_usd) <= Math.max(2, row.implied_value_usd * 0.001);
    function frow(label, value) { return el('tr', null, el('td', { text: label }), el('td', { text: value })); }
    dialog.replaceChildren(el('div', { class: 'dlg' },
      el('div', { class: 'head' },
        el('div', null,
          el('h2', { text: '#' + row.rank + ' ' + row.name }),
          el('p', { class: 'muted', text: (row.category || 'Uncategorised') + ' \u00B7 ' + row.slug + ' \u00B7 ' + (row.tier === 'watchlist' ? 'on the snapshot watchlist' : 'early candidate below the $50M floor') })),
        el('button', { class: 'close', type: 'button', text: 'Close', onclick: function () { dialog.close(); } })),
      el('table', { class: 'factors' },
        frow('TVL (snapshot)', fmtUsd(row.tvl_usd)),
        frow('Peer multiple, ' + (row.category || 'uncategorised') + ' (' + m.category_peers + (m.category_peers === 1 ? ' peer' : ' peers') + ')', fmtMult(m.multiple)),
        frow('Growth factor (7d ' + fmtPct(row.change_7d) + ')', m.growth_factor.toFixed(3) + 'x'),
        frow('Track-record factor (' + fmtAge(row.age_days) + (row.age_days === null ? ', listing date unreported' : '') + ')', m.age_factor.toFixed(3) + 'x'),
        frow('Chain breadth factor (' + row.chains.length + ' chains)', m.breadth_factor.toFixed(3) + 'x'),
        frow('Launch discount', m.launch_discount.toFixed(2) + 'x'),
        el('tr', { class: 'total' }, el('td', { text: 'Implied launch value' }), el('td', { text: fmtUsd(row.implied_value_usd) }))),
      el('p', { class: 'muted', text: 'Peer range for this category: ' + fmtUsd(row.implied_low_usd) + ' to ' + fmtUsd(row.implied_high_usd) + ' (the category\u2019s 25th to 75th percentile multiple, same adjustments). The page recomputes this row as ' + fmtUsd(check) + (agree ? ', which agrees with board.json to within the published factors\u2019 rounding.' : '.') + ' An estimate from the snapshot\u2019s figures, not a price and not a promise of a launch.' }),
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
        methodPanel(),
        boardPanel(),
        livePanel(),
        el('footer', { text: 'LaunchScope ' + DATA.model_version + '. Implied values are this model\u2019s claim from the sealed snapshot\u2019s figures alone (source: ' + DATA.source + '); they are not make.fun\u2019s figures, not a prediction that any protocol issues a token, and not financial advice. Protocols are described as recording no token, because a data record is not proof that none exists.' })));
    app.setAttribute('aria-busy', 'false');
    renderTable();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  document.body.appendChild(dialog);
  render();
})();
