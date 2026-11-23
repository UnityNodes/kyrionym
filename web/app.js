(function () {
  'use strict';

  var API = '/api/';
  var DEFAULT_Q = '0x9642b23Ed1E01Df1092B92641051881a322F5D4E';
  var FIRST_ROWS = 12;
  var WALLET = /^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/;
  var SYMBOL = /^[A-Za-z0-9][A-Za-z0-9.\-]{0,19}$/;
  var RANK = { UNRELIABLE_PRICE: 0, DIFFERENT_UNIT: 1, STALE: 2, DIVERGENT: 3, THIN: 4, NO_PEERS: 5, SAME_UNIT: 6, NO_CONSENSUS: 7, NO_PRICE: 8 };
  var WORD = {
    UNRELIABLE_PRICE: 'Unreliable', DIFFERENT_UNIT: 'Other unit', STALE: 'Stale', DIVERGENT: 'Divergent', THIN: 'Thin',
    NO_PEERS: 'No peers', SAME_UNIT: 'Same unit', NO_CONSENSUS: 'No consensus', NO_PRICE: 'No price'
  };
  var LONG = {
    UNRELIABLE_PRICE: 'unreliable price', DIFFERENT_UNIT: 'other unit', STALE: 'stale', DIVERGENT: 'divergent', THIN: 'thin',
    NO_PEERS: 'no peers', SAME_UNIT: 'same unit', NO_CONSENSUS: 'no consensus', NO_PRICE: 'no price'
  };
  var SHAPE = {
    UNRELIABLE_PRICE: '<path d="M8 2 14.5 13.5h-13Z"/><path d="M8 6.5v3.2"/><path d="M8 11.8v.1"/>',
    DIFFERENT_UNIT: '<path d="M8 1.8 14.2 8 8 14.2 1.8 8Z"/>',
    STALE: '<circle cx="8" cy="8" r="6"/><path d="M8 4.6V8l2.4 1.6"/>',
    DIVERGENT: '<path d="M2 8h5l6-4.5"/><path d="M7 8l6 4.5"/>',
    THIN: '<path d="M2.5 8h11"/>',
    NO_PEERS: '<circle cx="8" cy="8" r="5.5" stroke-dasharray="2 2.2"/>',
    SAME_UNIT: '<rect x="2.5" y="2.5" width="11" height="11" rx="1"/><path d="M5.5 8.2 7.3 10 10.6 6.2"/>',
    NO_CONSENSUS: '<circle cx="8" cy="8" r="5.5"/><path d="M4.2 11.8 11.8 4.2"/>',
    NO_PRICE: '<circle cx="8" cy="8" r="5.5"/><path d="M4.2 11.8 11.8 4.2"/>'
  };
  var CHAIN = {
    ethereum: 'Ethereum', bnb: 'BNB Chain', arbitrum: 'Arbitrum', base: 'Base', optimism: 'Optimism', xlayer: 'X Layer', ink: 'Ink',
    robinhood: 'Robinhood Chain', hyperevm: 'HyperEVM', mantle: 'Mantle', monad: 'Monad', polygon: 'Polygon', avalanche: 'Avalanche', solana: 'Solana'
  };
  var ISS_ORDER = ['DIFFERENT_UNIT', 'UNRELIABLE_PRICE', 'STALE', 'THIN', 'NO_PEERS', 'SAME_UNIT'];
  var state = null;

  var money2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var int0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function q(sel, root) { return root.querySelector(sel); }
  function qa(sel, root) { return Array.prototype.slice.call(root.querySelectorAll(sel)); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text != null) { n.textContent = text; }
    return n;
  }
  function svgEl(tag, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  function on(s, target, type, fn, opts) { target.addEventListener(type, fn, opts); s.listeners.push([target, type, fn, opts]); }
  function money(v) { return v == null || !isFinite(v) ? 'n/a' : money2.format(v); }
  function amountFmt(v) {
    if (v == null) { return 'n/a'; }
    var d = v >= 1000 ? 2 : (v >= 1 ? 4 : 6);
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: d }).format(v);
  }
  function ratioFmt(r) {
    if (r == null || !isFinite(r)) { return 'n/a'; }
    if (r < 0.5) { return '×1/' + (1 / r).toFixed(2); }
    return '×' + r.toFixed(2);
  }
  function shortAddr(a) { return a && a.length > 14 ? a.slice(0, 6) + '…' + a.slice(-4) : a; }
  function tag(verdict) {
    var t = el('span', 'lg-tag t-' + verdict);
    t.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (SHAPE[verdict] || SHAPE.NO_PRICE) + '</svg>';
    t.appendChild(document.createTextNode(WORD[verdict] || verdict));
    return t;
  }

  function countUp(s, node, to, opts) {
    opts = opts || {};
    var fmt = opts.fmt || function (v) { return int0.format(Math.round(v)); };
    if (s.reduced) { node.textContent = fmt(to); return; }
    var dur = opts.dur || 900;
    var t0 = performance.now();
    var id = 0;
    function step(now) {
      if (!state || state !== s) { return; }
      var k = clamp((now - t0) / dur, 0, 1);
      node.textContent = fmt(to * easeOut(k));
      if (k < 1) { id = requestAnimationFrame(step); s.rafs[node.dataset.rafKey] = id; } else { delete s.rafs[node.dataset.rafKey]; }
    }
    node.dataset.rafKey = node.dataset.rafKey || String(++s.rafSeq);
    if (s.rafs[node.dataset.rafKey]) { cancelAnimationFrame(s.rafs[node.dataset.rafKey]); }
    node.textContent = fmt(0);
    id = requestAnimationFrame(step);
    s.rafs[node.dataset.rafKey] = id;
  }

  function api(path) {
    return fetch(API + path, { headers: { Accept: 'application/json' } }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (j) {
        if (!j || j.ok !== true) { throw new Error((j && j.error) || ('The server answered ' + r.status + '.')); }
        return j;
      });
    });
  }

  function soft(p) { return p.then(function (j) { return j; }, function (err) { console.error(err); return null; }); }

  function pairFrom(series, wId, pId, wSym, pSym) {
    var a = series[String(wId)], b = series[String(pId)];
    if (!a || !b) { return null; }
    var byDay = {};
    b.forEach(function (d) { byDay[d.day] = d.close; });
    var days = a.filter(function (d) { return byDay[d.day] > 0 && d.close > 0; }).map(function (d) { return { day: d.day, wrapper: d.close, peer: byDay[d.day] }; });
    return days.length >= 2 ? { wrapper: wSym, peer: pSym, days: days } : null;
  }

  function findWrapper(res, sym) {
    if (!res || !res.data.assets || !res.data.assets[0]) { return null; }
    var hit = null;
    res.data.assets[0].wrappers.forEach(function (w) { if (w.symbol === sym) { hit = w; } });
    return hit && hit.history ? hit : null;
  }

  function proofPairs(nflxRes, klacRes) {
    var nf = findWrapper(nflxRes, 'NFLXon'), kl = findWrapper(klacRes, 'KLACon');
    if (!nf || !kl) { return Promise.resolve(null); }
    var ids = [nf.cryptoId, nf.history.peerCryptoId, kl.cryptoId, kl.history.peerCryptoId].join(',');
    return api('series?ids=' + ids).then(function (j) {
      var a = pairFrom(j.data.series, nf.cryptoId, nf.history.peerCryptoId, nf.symbol, nf.history.peerSymbol);
      var b = pairFrom(j.data.series, kl.cryptoId, kl.history.peerCryptoId, kl.symbol, kl.history.peerSymbol);
      if (!a || !b) { return null; }
      var common = {};
      b.days.forEach(function (d) { common[d.day] = true; });
      a.days = a.days.filter(function (d) { return common[d.day]; });
      var keep = {};
      a.days.forEach(function (d) { keep[d.day] = true; });
      b.days = b.days.filter(function (d) { return keep[d.day]; });
      return a.days.length >= 10 ? { nf: a, kl: b } : null;
    });
  }

  function pathGet(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, obj);
  }

  function applySummary(s, res) {
    if (!res) { return; }
    var sum = res.data;
    qa('[data-live]', s.root).forEach(function (n) {
      var v = pathGet(sum, n.dataset.live);
      if (typeof v === 'number') { n.textContent = int0.format(v); }
    });
    qa('[data-live-count]', s.root).forEach(function (n) {
      var v = pathGet(sum, n.dataset.liveCount);
      var num = typeof v === 'number' ? v : 0;
      n.dataset.count = String(num);
      n.textContent = int0.format(num);
    });
    var asof = q('[data-asof]', s.root);
    if (asof) { asof.textContent = 'Live CoinMarketCap data, ' + sum.asOf.slice(0, 16).replace('T', ' ') + ' UTC'; }
  }

  function rowsFromWallet(w) {
    return w.positions.map(function (p) {
      return {
        cryptoId: p.cryptoId, balanceScale: p.balanceScale, verdict: p.verdict, sym: p.wrapperSymbol || 'unnamed', sub: p.assetName + (p.issuer ? ' · ' + p.issuer : ''),
        col3: CHAIN[p.chainKey] || p.chainKey, col4: amountFmt(p.amount), value: p.valueUsd, valueText: money(p.valueUsd),
        evidence: p.evidence, history: p.history, ratio: p.ratio, unit: p.unit, inUnits: p.inConsensusUnits, asset: p.assetSymbol
      };
    }).sort(function (a, b) {
      var r = (RANK[a.verdict] == null ? 9 : RANK[a.verdict]) - (RANK[b.verdict] == null ? 9 : RANK[b.verdict]);
      return r !== 0 ? r : (b.value || 0) - (a.value || 0);
    });
  }

  function rowsFromAsset(a) {
    return a.wrappers.map(function (w) {
      return {
        cryptoId: w.cryptoId, verdict: w.verdict, sym: w.symbol || 'unnamed', sub: w.name || '', col3: w.issuer || '', col4: ratioFmt(w.ratio),
        value: w.price, valueText: money(w.price), evidence: w.evidence, history: w.history, ratio: w.ratio, unit: w.unit, asset: a.symbol
      };
    }).sort(function (x, y) {
      var r = (RANK[x.verdict] == null ? 9 : RANK[x.verdict]) - (RANK[y.verdict] == null ? 9 : RANK[y.verdict]);
      return r !== 0 ? r : (y.value || 0) - (x.value || 0);
    });
  }

  function setStats(s, items) {
    var dl = s.ui.stats;
    dl.replaceChildren();
    items.forEach(function (it) {
      var d = el('div', it.warn ? 'is-warn' : '');
      var dt = el('dt', '', it.label);
      var dd = el('dd', '', int0.format(it.value));
      d.appendChild(dt); d.appendChild(dd);
      dl.appendChild(d);
      countUp(s, dd, it.value, { dur: 700 });
    });
  }

  function ago(iso) {
    var mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (!isFinite(mins)) { return 'recently'; }
    if (mins < 1) { return 'just now'; }
    if (mins < 60) { return mins + ' min ago'; }
    return Math.round(mins / 60) + ' h ago';
  }

  function setProofline(s, data) {
    var pl = q('[data-proofline]', s.root);
    if (!pl || !data.asOf || !data.query) { return; }
    pl.replaceChildren();
    pl.appendChild(document.createTextNode('CoinMarketCap data, updated ' + ago(data.asOf) + (data.historyDays ? ', with ' + data.historyDays + ' days of daily closes' : ', without price history right now') + '. '));
    var a = el('a', '', 'Raw answer as JSON');
    a.href = '/api/check?q=' + encodeURIComponent(data.query);
    a.target = '_blank';
    a.rel = 'noopener';
    pl.appendChild(a);
    pl.hidden = false;
  }

  function liveItem(s, value, cls, text, go, action) {
    var li = el('li');
    var b = el('button', 'lg-live-b');
    b.type = 'button';
    b.appendChild(el('span', 'lg-live-v' + (cls ? ' ' + cls : ''), value));
    b.appendChild(el('span', 'lg-live-t', text));
    b.appendChild(el('span', 'lg-live-go', go));
    on(s, b, 'click', action);
    li.appendChild(b);
    return li;
  }

  function goTo(s, id) {
    var target = q('#' + id, s.root);
    if (target) { window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - s.stick, behavior: s.reduced ? 'auto' : 'smooth' }); }
  }

  function checkFor(s, query) {
    goTo(s, 'check');
    typeInto(s, query, function () { run(s, query); });
  }

  function buildLiveStrip(s, nflxRes, klacRes, summaryRes) {
    var strip = q('[data-live-strip]', s.root), list = q('[data-live-list]', s.root);
    if (!strip || !list) { return; }
    var items = [];
    var nf = findWrapper(nflxRes, 'NFLXon');
    if (nf && nf.verdict === 'UNRELIABLE_PRICE' && nf.history && nf.history.weekend) {
      items.push(liveItem(s, ratioFmt(nf.history.weekend.weekend) + ' / ' + ratioFmt(nf.history.weekend.weekday), 'is-bad',
        'NFLXon (Ondo) against the other Netflix tokens, on weekends and on weekdays. One price, two units.', 'Check NFLXon', function () { checkFor(s, 'NFLXon'); }));
    }
    var ka = klacRes && klacRes.data.assets && klacRes.data.assets[0];
    if (ka && ka.cmcAverage && ka.cmcAverage.misleading && ka.cmcAverage.value != null) {
      items.push(liveItem(s, money(ka.cmcAverage.value), 'is-warn',
        'CoinMarketCap\'s average price for KLA tokens. No KLA token trades anywhere near it.', 'Check KLAC', function () { checkFor(s, 'KLAC'); }));
    }
    var sv = summaryRes && summaryRes.data;
    if (sv) {
      var bad = sv.verdicts.UNRELIABLE_PRICE || 0, unit = sv.verdicts.DIFFERENT_UNIT || 0;
      items.push(liveItem(s, int0.format(bad) + ' + ' + int0.format(unit), '',
        'Wrappers with an unreliable price, plus wrappers in another unit, across ' + int0.format(sv.assets) + ' tokenized assets.', 'See the verdicts', function () { goTo(s, 'verdicts'); }));
    }
    list.replaceChildren();
    items.forEach(function (li) { list.appendChild(li); });
    strip.hidden = items.length === 0;
    if (items.length && !s.reduced && window.gsap) {
      gsap.fromTo(qa('.lg-live-b', list), { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.5, ease: 'power3.out', stagger: 0.08, clearProps: 'transform' });
    }
  }

  function initialQuery() {
    var q0 = null;
    try { q0 = new URLSearchParams(location.search).get('q'); } catch (err) { console.error(err); }
    return q0 && q0.trim().length > 0 && q0.length <= 64 ? q0.trim() : DEFAULT_Q;
  }

  function plural(n, word) { return int0.format(n) + ' ' + word + (n === 1 ? '' : 's'); }

  function countKinds(items) {
    var t = { attention: 0, unit: 0, nothing: 0 };
    items.forEach(function (x) {
      if (x.verdict === 'UNRELIABLE_PRICE' || x.verdict === 'STALE' || x.verdict === 'DIVERGENT' || x.verdict === 'NO_CONSENSUS') { t.attention++; }
      else if (x.verdict === 'DIFFERENT_UNIT') { t.unit++; }
      else if (x.verdict === 'NO_PEERS' || x.verdict === 'NO_PRICE') { t.nothing++; }
    });
    return t;
  }

  function tallyText(t) {
    return t.attention + ' ' + (t.attention === 1 ? 'needs' : 'need') + ' attention, ' + t.unit + ' in another unit, ' + t.nothing + ' with nothing to compare.';
  }

  function render(s, d) {
    var ui = s.ui;
    s.openRows = {};
    ui.rows.replaceChildren();
    ui.note.hidden = true;
    ui.avg.hidden = true;
    ui.more.hidden = true;
    ui.wrap.hidden = false;
    if (!d) {
      ui.sum.textContent = 'No answer from the server.';
      ui.wrap.hidden = true;
      return;
    }
    var data = d.data;
    var rows;
    var hitSym = null;
    if (data.kind === 'wallet') {
      var w = data.wallet;
      rows = rowsFromWallet(w);
      var total = w.positionsTotal || w.positions.length;
      var tally = countKinds(w.positions);
      var where = w.kind === 'solana' ? 'Solana' : w.chainsRead.length + ' EVM chains';
      var shown = w.complete ? '' : 'Not read: ' + w.unread.map(function (u) { return CHAIN[u.chainKey] || u.chainKey; }).join(', ') + '. Holdings there are unknown.';
      if (!w.positions.length) {
        showNote(s, w.complete ? 'No tokenized stock, ETF or metal token found on ' + where + ' for this wallet.' : 'No tokenized asset tokens found on the chains read. ' + shown);
        return;
      }
      ui.sum.innerHTML = '';
      ui.sum.appendChild(document.createTextNode('Wallet '));
      ui.sum.appendChild(el('b', '', shortAddr(w.owner)));
      ui.sum.appendChild(document.createTextNode(', ' + plural(total, 'position') + ' read on ' + where + ': ' + tallyText(tally) + ' '));
      if (shown) { ui.sum.appendChild(el('span', 'lg-sum-x', shown)); }
      ui.caption.textContent = 'Positions of wallet ' + shortAddr(w.owner) + ', sorted most serious first';
      ui.colC.textContent = 'Chain'; ui.colA.textContent = 'Amount'; ui.colX.textContent = 'Value';
      setStats(s, [
        { value: total, label: total === 1 ? 'position read' : 'positions read' },
        { value: tally.attention, label: tally.attention === 1 ? 'needs attention' : 'need attention', warn: tally.attention > 0 },
        { value: tally.unit, label: 'in another unit' }
      ]);
    } else {
      var a = data.assets[0];
      if (!a) { showNote(s, 'No tokenized asset or wrapper token named ' + data.query + ' on CoinMarketCap.'); return; }
      if (!a.consensus) { a = Object.assign({}, a, { consensus: { price: null, agreeing: 0, priced: a.wrappers.filter(function (x) { return x.price != null; }).length } }); }
      rows = rowsFromAsset(a);
      if (data.query && data.query !== a.symbol.toUpperCase()) { hitSym = data.query; }
      var tallyA = countKinds(a.wrappers);
      ui.sum.innerHTML = '';
      ui.sum.appendChild(el('b', '', a.symbol));
      ui.sum.appendChild(document.createTextNode(' (' + a.name + '), ' + plural(a.wrappers.length, 'wrapper') + '. ' + (a.consensus.price == null ? 'No consensus price' : 'Consensus ' + money(a.consensus.price) + ', where ' + a.consensus.agreeing + ' of ' + a.consensus.priced + ' priced wrappers agree') + ': ' + tallyText(tallyA)));
      ui.caption.textContent = 'Wrappers of ' + a.symbol + ', sorted most serious first';
      ui.colC.textContent = 'Issuer'; ui.colA.textContent = 'Ratio'; ui.colX.textContent = 'Price';
      setStats(s, [
        { value: a.wrappers.length, label: (a.wrappers.length === 1 ? 'wrapper of ' : 'wrappers of ') + a.symbol },
        { value: tallyA.attention, label: tallyA.attention === 1 ? 'needs attention' : 'need attention', warn: tallyA.attention > 0 },
        { value: tallyA.unit, label: 'in another unit' }
      ]);
      renderAvg(s, a);
    }
    setProofline(s, data);
    s.rowsData = rows;
    rows.forEach(function (r, i) { ui.rows.appendChild(buildRow(s, r, i, i >= FIRST_ROWS)); });
    if (hitSym) {
      var hitAt = -1;
      rows.forEach(function (r, i) { if (hitAt < 0 && r.sym.toUpperCase() === hitSym) { hitAt = i; } });
      var hitTr = hitAt >= 0 ? qa('.lg-row', ui.rows)[hitAt] : null;
      if (hitTr) { hitTr.hidden = false; hitTr.classList.add('is-hit'); toggleRow(s, hitTr, true); }
    }
    if (rows.length > FIRST_ROWS) {
      ui.more.hidden = false;
      ui.more.textContent = 'Show all ' + rows.length + ' rows';
      ui.more.setAttribute('aria-expanded', 'false');
    }
    if (!s.reduced && window.gsap) {
      var vis = qa('.lg-row:not([hidden])', ui.rows);
      gsap.fromTo(vis, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.34, ease: 'power3.out', stagger: 0.03, overwrite: true, clearProps: 'transform' });
    }
  }

  function buildRow(s, r, i, hide) {
    var frag = document.createDocumentFragment();
    var tr = el('tr', 'lg-row v-' + r.verdict);
    var id = 'lg-det-' + i;
    tr.tabIndex = 0;
    tr.setAttribute('aria-expanded', 'false');
    tr.setAttribute('aria-controls', id);
    tr.dataset.i = String(i);
    if (hide) { tr.hidden = true; }
    var tdN = el('td', 'c-n', String(i + 1).padStart(2, '0'));
    var chev = el('span', 'lg-chev', '›');
    chev.setAttribute('aria-hidden', 'true');
    tdN.appendChild(chev);
    var tdV = el('td', 'c-v'); tdV.appendChild(tag(r.verdict));
    var tdT = el('td', 'c-t');
    tdT.appendChild(el('span', 'lg-tok', r.sym));
    tdT.appendChild(el('span', 'lg-tok-sub', r.sub));
    var tdC = el('td', 'c-c', r.col3);
    var tdA = el('td', 'c-a', r.col4);
    tdA.setAttribute('data-k', s.ui.colA.textContent);
    var tdX = el('td', 'c-x');
    if (r.verdict === 'UNRELIABLE_PRICE') {
      var sx = el('s', 'lg-cell-x', r.valueText);
      tdX.appendChild(sx);
      tdX.appendChild(el('small', '', 'cannot be trusted'));
    } else {
      tdX.appendChild(el('span', 'lg-cell-x', r.valueText));
    }
    tr.appendChild(tdN); tr.appendChild(tdV); tr.appendChild(tdT); tr.appendChild(tdC); tr.appendChild(tdA); tr.appendChild(tdX);
    var det = el('tr', 'lg-det');
    det.id = id;
    det.hidden = true;
    var td = el('td');
    td.colSpan = 6;
    det.appendChild(td);
    frag.appendChild(tr);
    frag.appendChild(det);
    return frag;
  }

  function buildDetail(s, r) {
    var box = el('div', 'lg-det-in');
    var left = el('div');
    var ev = el('p', 'lg-ev');
    ev.appendChild(el('span', 'lg-ev-k', 'Evidence'));
    ev.appendChild(document.createTextNode(r.evidence || 'No evidence line for this token.'));
    left.appendChild(ev);
    var facts = el('div', 'lg-facts');
    if (r.verdict === 'UNRELIABLE_PRICE') { facts.appendChild(el('p', 'is-bad', 'Value ' + r.valueText + ' cannot be trusted: the CoinMarketCap price for this token does not hold a level.')); }
    if (r.unit) { facts.appendChild(el('p', 'is-unit', 'Unit: ' + r.unit.label + (r.history ? '. CoinMarketCap prices it per token, so the value of a holding stands.' : '.'))); }
    if (r.balanceScale) { facts.appendChild(el('p', '', 'This token scales the balance a wallet shows by ' + ratioFmt(r.balanceScale) + '; the value here uses the raw balance where CoinMarketCap prices the raw token.')); }
    if (r.inUnits != null) { facts.appendChild(el('p', '', 'In the unit the other wrappers use: ' + amountFmt(r.inUnits) + ' ' + r.asset + '.')); }
    if (r.ratio != null) { facts.appendChild(el('p', '', 'Today against consensus: ' + ratioFmt(r.ratio) + '.')); }
    if (facts.childNodes.length) { left.appendChild(facts); }
    box.appendChild(left);
    var right = el('div', 'lg-spark');
    var h = r.history;
    if (h) {
      var label = el('p', 'lg-spark-k', '30 day ratio against ' + h.peerSymbol + ': off its usual level on ' + h.offDays + ' of ' + h.days + ' days');
      var holder = el('div');
      holder.appendChild(rangeBar(h, r.verdict));
      right.appendChild(label);
      right.appendChild(holder);
      if (r.cryptoId != null && h.peerCryptoId != null) {
        api('series?ids=' + r.cryptoId + ',' + h.peerCryptoId).then(function (j) {
          var pair = pairFrom(j.data.series, r.cryptoId, h.peerCryptoId, r.sym, h.peerSymbol || ('#' + h.peerCryptoId));
          if (!pair || state !== s) { return; }
          label.textContent = '30 day ratio, ' + pair.wrapper + ' ÷ ' + pair.peer + ', daily closes; off its usual level on ' + h.offDays + ' of ' + h.days + ' days';
          holder.replaceChildren(sparkline(pair, r.verdict));
        }, function (err) { console.error(err); });
      }
    } else {
      right.appendChild(el('p', 'lg-spark-k', 'No 30 day history: no other priced wrapper to compare with.'));
    }
    box.appendChild(right);
    return box;
  }

  function sparkline(pair, verdict) {
    var W = 600, H = 150, P = 8, LB = 46;
    var r = pair.days.map(function (d) { return d.wrapper / d.peer; });
    var sorted = r.slice().sort(function (a, b) { return a - b; });
    var med = sorted[Math.floor(sorted.length / 2)];
    var lo = Math.min(sorted[0], med * 0.75), hi = Math.max(sorted[sorted.length - 1], med * 1.25);
    function X(i) { return LB + (i / (r.length - 1)) * (W - LB - P); }
    function Y(v) { return P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P - 14); }
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    svg.appendChild(svgEl('rect', { x: LB, y: Y(med * 1.25), width: W - LB - P, height: Y(med * 0.75) - Y(med * 1.25), fill: 'rgba(201,209,217,0.06)' }));
    svg.appendChild(svgEl('line', { x1: LB, x2: W - P, y1: Y(med), y2: Y(med), stroke: '#2b343d', 'stroke-dasharray': '4 4', 'vector-effect': 'non-scaling-stroke' }));
    var lab = [[hi, 'start'], [med, 'start'], [lo, 'start']];
    lab.forEach(function (l) {
      var t = svgEl('text', { x: 0, y: Y(l[0]) + 4, fill: '#8d97a1', 'font-size': '11', 'font-family': 'VL Mono, monospace' });
      t.textContent = ratioFmt(l[0]);
      svg.appendChild(t);
    });
    var col = verdict === 'UNRELIABLE_PRICE' ? '#ff6b5b' : (verdict === 'SAME_UNIT' ? '#7cf29a' : (verdict === 'DIFFERENT_UNIT' ? '#8ab4f8' : '#f2c14e'));
    var dStr = r.map(function (v, i) { return (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }).join(' ');
    svg.appendChild(svgEl('path', { d: dStr, fill: 'none', stroke: col, 'stroke-width': '2', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' }));
    r.forEach(function (v, i) {
      if (Math.abs(v / med - 1) > 0.25) { svg.appendChild(svgEl('rect', { x: X(i) - 3, y: Y(v) - 3, width: 6, height: 6, fill: col })); }
    });
    var t1 = svgEl('text', { x: LB, y: H - 2, fill: '#8d97a1', 'font-size': '11', 'font-family': 'VL Mono, monospace' });
    t1.textContent = pair.days[0].day;
    var t2 = svgEl('text', { x: W - P, y: H - 2, fill: '#8d97a1', 'font-size': '11', 'text-anchor': 'end', 'font-family': 'VL Mono, monospace' });
    t2.textContent = pair.days[pair.days.length - 1].day;
    svg.appendChild(t1); svg.appendChild(t2);
    return svg;
  }

  function rangeBar(h, verdict) {
    var med = h.median;
    var lo = Math.min(h.min, med * 0.75), hi = Math.max(h.max, med * 1.25);
    function pct(v) { return ((v - lo) / (hi - lo) * 100).toFixed(2) + '%'; }
    var box = el('div', 'lg-rbar');
    box.setAttribute('aria-hidden', 'true');
    var track = el('span', 'lg-rbar-track');
    var band = el('span', 'lg-rbar-band'); band.style.left = pct(med * 0.75); band.style.width = 'calc(' + pct(med * 1.25) + ' - ' + pct(med * 0.75) + ')';
    var span = el('span', 'lg-rbar-span'); span.style.left = pct(h.min); span.style.width = 'max(3px, calc(' + pct(h.max) + ' - ' + pct(h.min) + '))';
    if (verdict === 'UNRELIABLE_PRICE') { span.style.background = '#ff6b5b'; } else if (verdict === 'DIFFERENT_UNIT') { span.style.background = '#8ab4f8'; } else if (verdict === 'STALE') { span.style.background = '#f2c14e'; }
    var m = el('span', 'lg-rbar-med'); m.style.left = pct(med);
    box.appendChild(track); box.appendChild(band); box.appendChild(span); box.appendChild(m);
    var l1 = el('span', 'lg-rbar-lab is-l', 'min ' + ratioFmt(h.min)); l1.style.left = '0';
    var l2 = el('span', 'lg-rbar-lab', 'usual ' + ratioFmt(med)); l2.style.left = pct(med);
    var l3 = el('span', 'lg-rbar-lab is-r', 'max ' + ratioFmt(h.max)); l3.style.left = '100%';
    box.appendChild(l1); box.appendChild(l2); box.appendChild(l3);
    var wrap = el('div');
    wrap.appendChild(box);
    return wrap;
  }

  function renderAvg(s, a) {
    var box = s.ui.avg;
    box.replaceChildren();
    var c = a.cmcAverage;
    if (!c || c.value == null || c.ratio == null || a.consensus.price == null) { return; }
    var k1 = el('div');
    k1.appendChild(el('p', 'lg-avg-k', 'CMC average_tokenized_price'));
    k1.appendChild(el('p', 'lg-avg-v' + (c.misleading ? ' is-warn' : ''), money(c.value)));
    var k2 = el('div');
    k2.appendChild(el('p', 'lg-avg-k', 'Kyrionym consensus'));
    k2.appendChild(el('p', 'lg-avg-v', money(a.consensus.price)));
    var t = el('p', 'lg-avg-t');
    if (c.misleading) {
      t.appendChild(el('b', '', 'Average check: misleading. '));
      t.appendChild(document.createTextNode('It reads ' + ratioFmt(c.ratio) + ' the consensus and describes no token anyone holds.'));
    } else {
      t.appendChild(el('b', 'is-ok', 'Average check: holds. '));
      t.appendChild(document.createTextNode('It sits at ' + ratioFmt(c.ratio) + ' the consensus, close to the tokens people hold.'));
    }
    box.appendChild(k1); box.appendChild(k2); box.appendChild(t);
    box.hidden = false;
  }

  function toggleRow(s, tr, force) {
    var det = tr.nextElementSibling;
    var open = force != null ? force : tr.getAttribute('aria-expanded') !== 'true';
    if (open && !det.firstChild.firstChild) {
      det.firstChild.appendChild(buildDetail(s, s.rowsData[Number(tr.dataset.i)]));
    }
    tr.setAttribute('aria-expanded', open ? 'true' : 'false');
    det.hidden = !open;
  }

  function showNote(s, text) {
    var ui = s.ui;
    ui.rows.replaceChildren();
    ui.wrap.hidden = true;
    ui.more.hidden = true;
    ui.avg.hidden = true;
    ui.sum.textContent = 'No result.';
    ui.stats.replaceChildren();
    var pl = q('[data-proofline]', s.root);
    if (pl) { pl.hidden = true; }
    ui.note.textContent = text;
    ui.note.hidden = false;
  }

  function markChips(s, text) {
    var t = text.toLowerCase();
    qa('.lg-chip', s.root).forEach(function (c) {
      var hit = c.dataset.q.toLowerCase() === t;
      c.classList.toggle('is-on', hit);
      c.setAttribute('aria-pressed', hit ? 'true' : 'false');
    });
  }

  function run(s, raw) {
    var t = (raw || '').trim();
    markChips(s, t);
    if (!t) { showNote(s, 'Paste a wallet address or a symbol, or pick one of the demo inputs.'); return Promise.resolve(); }
    if (!WALLET.test(t) && (/^0x/i.test(t) || !SYMBOL.test(t))) { showNote(s, 'Enter a wallet address (0x… or a Solana address) or a symbol such as GOLD or NFLXon.'); return Promise.resolve(); }
    var seq = ++s.seq;
    var result = q('.lg-result', s.root);
    s.ui.sum.textContent = WALLET.test(t) ? 'Reading the wallet on 13 EVM chains and Solana.' : 'Reading ' + t.toUpperCase() + '.';
    s.ui.note.hidden = true;
    if (result) { result.setAttribute('aria-busy', 'true'); }
    return api('check?q=' + encodeURIComponent(t)).then(function (j) {
      if (state === s && seq === s.seq) {
        render(s, j);
        try { history.replaceState(null, '', location.pathname + '?q=' + encodeURIComponent(t)); } catch (err) { console.error(err); }
      }
    }, function (err) {
      if (state === s && seq === s.seq) { showNote(s, err.message); }
    }).then(function () {
      if (result && state === s && seq === s.seq) { result.removeAttribute('aria-busy'); }
      if (window.ScrollTrigger && state === s) { ScrollTrigger.refresh(); }
    });
  }

  function typeInto(s, text, done) {
    var input = s.ui.input;
    if (s.typeRaf) { cancelAnimationFrame(s.typeRaf); s.typeRaf = 0; }
    if (s.reduced) { input.value = text; updateCaret(s); done(); return; }
    var dur = clamp(text.length * 9, 120, 360);
    var t0 = performance.now();
    function step(now) {
      if (state !== s) { return; }
      var k = clamp((now - t0) / dur, 0, 1);
      input.value = text.slice(0, Math.round(text.length * k));
      updateCaret(s);
      if (k < 1) { s.typeRaf = requestAnimationFrame(step); } else { s.typeRaf = 0; done(); }
    }
    s.typeRaf = requestAnimationFrame(step);
  }

  function updateCaret(s) {
    var input = s.ui.input, field = s.ui.field;
    var n = input.value.length;
    if (!s.chPx) { s.chPx = s.ui.caret.getBoundingClientRect().width || 9.6; }
    var atEnd = document.activeElement !== input || (input.selectionStart === n && input.selectionEnd === n);
    var fits = (n + 1) * s.chPx < input.clientWidth - 8;
    field.style.setProperty('--n', String(n));
    field.classList.toggle('is-block', atEnd && fits);
  }

  function measureStick(s) {
    var head = q('.lg-head', s.root), cmd = q('.lg-cmd', s.root);
    var headSticky = getComputedStyle(head).position === 'sticky';
    s.stick = cmd.offsetHeight + (headSticky ? head.offsetHeight : 0);
    s.root.style.setProperty('--stick', s.stick + 'px');
    s.root.style.setProperty('--cmdtop', headSticky ? head.offsetHeight + 'px' : '0px');
  }

  function wireCheck(s) {
    var ui = s.ui;
    on(s, ui.form, 'submit', function (e) {
      e.preventDefault();
      run(s, ui.input.value);
    });
    qa('.lg-chip', s.root).forEach(function (c) {
      on(s, c, 'click', function () { typeInto(s, c.dataset.q, function () { run(s, c.dataset.q); }); });
    });
    ['input', 'keyup', 'click', 'focus', 'blur', 'select'].forEach(function (t) { on(s, ui.input, t, function () { updateCaret(s); }); });
    on(s, ui.rows, 'click', function (e) {
      var tr = e.target.closest('.lg-row');
      if (tr) { toggleRow(s, tr); }
    });
    on(s, ui.rows, 'keydown', function (e) {
      var tr = e.target.closest('.lg-row');
      if (!tr || e.target !== tr) { return; }
      var rows = qa('.lg-row:not([hidden])', ui.rows);
      var i = rows.indexOf(tr);
      var next = null;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleRow(s, tr); return; }
      if (e.key === 'ArrowDown') { next = rows[i + 1]; } else if (e.key === 'ArrowUp') { next = rows[i - 1]; } else if (e.key === 'Home') { next = rows[0]; } else if (e.key === 'End') { next = rows[rows.length - 1]; } else if (e.key === 'ArrowRight') { e.preventDefault(); toggleRow(s, tr, true); return; } else if (e.key === 'ArrowLeft') { e.preventDefault(); toggleRow(s, tr, false); return; }
      if (next) { e.preventDefault(); next.focus(); }
    });
    on(s, ui.more, 'click', function () {
      var all = ui.more.getAttribute('aria-expanded') !== 'true';
      qa('.lg-row', ui.rows).forEach(function (tr, i) {
        if (i < FIRST_ROWS) { return; }
        tr.hidden = !all;
        if (!all) { toggleRow(s, tr, false); }
      });
      ui.more.setAttribute('aria-expanded', all ? 'true' : 'false');
      ui.more.textContent = all ? 'Show the first ' + FIRST_ROWS + ' rows' : 'Show all ' + s.rowsData.length + ' rows';
      if (all && !s.reduced) {
        gsap.fromTo(qa('.lg-row', ui.rows).slice(FIRST_ROWS), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, ease: 'power2.out', stagger: 0.012, clearProps: 'opacity,visibility' });
      }
      if (window.ScrollTrigger) { ScrollTrigger.refresh(); }
    });
    on(s, document, 'keydown', function (e) {
      if (e.metaKey || e.ctrlKey || e.altKey) { return; }
      var a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) { return; }
      var n = Number(e.key);
      if (n >= 1 && n <= 6) {
        var chip = qa('.lg-chip', s.root)[n - 1];
        if (chip) { chip.click(); }
      }
    });
    on(s, s.root, 'click', function (e) {
      var g = e.target.closest('[data-goto="check"]');
      if (g) { s.timers.push(setTimeout(function () { ui.input.focus({ preventScroll: true }); }, s.reduced ? 0 : 500)); }
    });
  }

  function medianOf(sorted) {
    var m = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
  }

  function buildProof(s, nf, kl) {
    var svg = q('[data-chart]', s.root);
    if (!svg || !nf || !kl) { return null; }
    var N = Math.min(nf.days.length, kl.days.length), LAST = N - 1;
    nf = { wrapper: nf.wrapper, peer: nf.peer, days: nf.days.slice(-N) };
    kl = { wrapper: kl.wrapper, peer: kl.peer, days: kl.days.slice(-N) };
    var allR = nf.days.concat(kl.days).map(function (x) { return x.wrapper / x.peer; });
    var W = 1000, H = 460, L = 60, R = 16, T = 16, B = 36, YMAX = Math.max(12, Math.ceil(Math.max.apply(null, allR) / 2) * 2);
    function X(i) { return L + (i / LAST) * (W - L - R); }
    function Y(v) { return T + (1 - v / YMAX) * (H - T - B); }
    var ticks = [];
    for (var tv = 0; tv <= YMAX; tv += 2) { ticks.push(tv); }
    ticks.forEach(function (v) {
      svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: v === 10 ? '#3a444e' : '#1b2228', 'stroke-width': '1', 'vector-effect': 'non-scaling-stroke' }));
      var t = svgEl('text', { x: 6, y: Y(v) + 5, fill: '#8d97a1', 'font-size': '15', 'font-family': 'VL Mono, monospace' });
      t.textContent = '×' + v;
      svg.appendChild(t);
    });
    function series(p) {
      var r = p.days.map(function (x) { return x.wrapper / x.peer; });
      var srt = r.slice().sort(function (a, b) { return a - b; });
      var med = medianOf(srt);
      var off = [], jumps = [], co = 0, cj = 0;
      r.forEach(function (v, i) {
        if (Math.abs(v / med - 1) > 0.25) { co++; }
        if (i > 0 && Math.abs(p.days[i].wrapper / p.days[i - 1].wrapper - 1) > 0.25) { cj++; }
        off.push(co); jumps.push(cj);
      });
      var prefix = [];
      var acc = '';
      r.forEach(function (v, i) { acc += (i ? ' L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); prefix.push(acc); });
      return { r: r, med: med, off: off, jumps: jumps, prefix: prefix, min: srt[0], max: srt[srt.length - 1], days: p.days };
    }
    var A = series(nf), K = series(kl);
    svg.appendChild(svgEl('rect', { x: L, y: Y(K.med * 1.25), width: W - L - R, height: Y(K.med * 0.75) - Y(K.med * 1.25), fill: 'rgba(242,193,78,0.06)' }));
    var pk = svgEl('path', { fill: 'none', stroke: '#8ab4f8', 'stroke-width': '3', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' });
    var pa = svgEl('path', { fill: 'none', stroke: '#ff6b5b', 'stroke-width': '3', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke' });
    var hk = svgEl('rect', { width: 12, height: 12, fill: '#8ab4f8' });
    var ha = svgEl('rect', { width: 12, height: 12, fill: '#ff6b5b' });
    var cursor = svgEl('line', { y1: T, y2: H - B, stroke: '#c9d1d9', 'stroke-width': '1', 'stroke-dasharray': '3 5', 'vector-effect': 'non-scaling-stroke' });
    svg.appendChild(cursor); svg.appendChild(pk); svg.appendChild(pa); svg.appendChild(hk); svg.appendChild(ha);
    var d0 = svgEl('text', { x: L, y: H - 10, fill: '#8d97a1', 'font-size': '15', 'font-family': 'VL Mono, monospace' }); d0.textContent = A.days[0].day;
    var d1 = svgEl('text', { x: W - R, y: H - 10, fill: '#8d97a1', 'font-size': '15', 'text-anchor': 'end', 'font-family': 'VL Mono, monospace' }); d1.textContent = A.days[LAST].day;
    svg.appendChild(d0); svg.appendChild(d1);
    var ui = {
      day: q('[data-day]', s.root), date: q('[data-date]', s.root), rn: q('[data-r-nflx]', s.root), rk: q('[data-r-klac]', s.root),
      sn: q('[data-s-nflx]', s.root), sk: q('[data-s-klac]', s.root)
    };
    q('[data-proof-cap]', s.root).textContent = kl.wrapper + ' held between ' + ratioFmt(K.min) + ' and ' + ratioFmt(K.max) + ' against ' + kl.peer + ' over ' + N + ' days: that is a unit. ' + nf.wrapper + ' ran from ' + ratioFmt(A.min) + ' to ' + ratioFmt(A.max) + ' against ' + nf.peer + ': no unit can be read from it.';
    [['[data-pair-nflx]', nf.wrapper + ' ÷ ' + nf.peer], ['[data-pair-klac]', kl.wrapper + ' ÷ ' + kl.peer], ['[data-key-nflx]', nf.wrapper + ' ÷ ' + nf.peer + ', unreliable price'], ['[data-key-klac]', kl.wrapper + ' ÷ ' + kl.peer + ', different unit']].forEach(function (p) {
      var n = q(p[0], s.root);
      if (n) { n.textContent = p[1]; }
    });
    var last = -1;
    function draw(t) {
      t = clamp(t, 0, LAST);
      var i = Math.floor(t), f = t - i, j = Math.min(LAST, i + 1);
      var ax = X(i) + (X(j) - X(i)) * f, ay = Y(A.r[i] + (A.r[j] - A.r[i]) * f);
      var kx = ax, ky = Y(K.r[i] + (K.r[j] - K.r[i]) * f);
      pa.setAttribute('d', A.prefix[i] + (f > 0 ? ' L' + ax.toFixed(1) + ' ' + ay.toFixed(1) : ''));
      pk.setAttribute('d', K.prefix[i] + (f > 0 ? ' L' + kx.toFixed(1) + ' ' + ky.toFixed(1) : ''));
      ha.setAttribute('x', (ax - 6).toFixed(1)); ha.setAttribute('y', (ay - 6).toFixed(1));
      hk.setAttribute('x', (kx - 6).toFixed(1)); hk.setAttribute('y', (ky - 6).toFixed(1));
      cursor.setAttribute('x1', ax.toFixed(1)); cursor.setAttribute('x2', ax.toFixed(1));
      var n = Math.round(t);
      if (n !== last) {
        last = n;
        ui.day.textContent = String(n + 1).padStart(2, '0');
        ui.date.textContent = A.days[n].day;
        ui.rn.textContent = ratioFmt(A.r[n]);
        ui.rk.textContent = ratioFmt(K.r[n]);
        ui.sn.textContent = A.off[n] + ' days off usual, ' + A.jumps[n] + ' jumps over 25%';
        ui.sn.classList.toggle('is-hot', A.off[n] >= 3 && A.jumps[n] >= 2);
        ui.sk.textContent = K.off[n] + ' days off usual, ' + K.jumps[n] + ' jumps over 25%';
      }
    }
    return { draw: draw, last: LAST };
  }

  function buildAverage(s) {
    var d = s.data['symbol-klac'];
    var list = q('[data-klac-list]', s.root), svg = q('[data-axis]', s.root);
    if (!d) { return; }
    var a = d.data.assets[0];
    if (!a || !a.cmcAverage || a.cmcAverage.value == null) { return; }
    var priced = a.wrappers.filter(function (w) { return w.price != null; }).sort(function (x, y) { return x.price - y.price; });
    priced.forEach(function (w) {
      var li = el('li');
      var n = el('span', 'n', w.symbol);
      n.appendChild(el('small', '', w.issuer + ', ' + LONG[w.verdict]));
      li.appendChild(n);
      li.appendChild(el('span', 'p', money(w.price)));
      list.appendChild(li);
    });
    q('[data-avg-klac]', s.root).textContent = money(a.cmcAverage.value);
    var W = 1000, L = 10, R = 10, lo = Math.log(80), hi = Math.log(2400);
    function X(v) { return L + (Math.log(v) - lo) / (hi - lo) * (W - L - R); }
    svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: 60, y2: 60, stroke: '#2b343d', 'stroke-width': '1', 'vector-effect': 'non-scaling-stroke' }));
    [100, 200, 500, 1000, 2000].forEach(function (v) {
      svg.appendChild(svgEl('line', { x1: X(v), x2: X(v), y1: 56, y2: 64, stroke: '#2b343d', 'vector-effect': 'non-scaling-stroke' }));
      var t = svgEl('text', { x: X(v), y: 92, fill: '#8d97a1', 'font-size': '14', 'text-anchor': 'middle', 'font-family': 'VL Mono, monospace' });
      t.textContent = '$' + int0.format(v);
      svg.appendChild(t);
    });
    priced.forEach(function (w) {
      svg.appendChild(svgEl('rect', { x: X(w.price) - 4, y: 40, width: 8, height: 40, fill: '#c9d1d9', class: 'lg-axis-w' }));
    });
    svg.appendChild(svgEl('path', { d: 'M' + X(a.cmcAverage.value) + ' 60 l14 -18 h-28 Z', fill: '#f2c14e', transform: 'translate(0 -6)' }));
    svg.appendChild(svgEl('line', { x1: X(a.cmcAverage.value), x2: X(a.cmcAverage.value), y1: 30, y2: 80, stroke: '#f2c14e', 'stroke-width': '2', 'vector-effect': 'non-scaling-stroke' }));
    var lab = svgEl('text', { x: X(a.cmcAverage.value), y: 20, fill: '#f2c14e', 'font-size': '14', 'text-anchor': 'middle', 'font-family': 'VL Mono, monospace' });
    lab.textContent = 'average ' + money(a.cmcAverage.value);
    svg.appendChild(lab);
  }

  function buildIssuers(s) {
    var d = s.data.issuers, list = q('[data-issuers]', s.root);
    if (!d || !list) { return; }
    d.data.issuers.filter(function (x) { return x.wrappersPriced > 0; }).sort(function (a, b) { return b.flagged - a.flagged || b.wrappersPriced - a.wrappersPriced; }).forEach(function (iss) {
      var li = el('li', iss.flagged ? '' : 'is-clean');
      li.setAttribute('data-rv', '');
      li.appendChild(el('span', 'nm', iss.name));
      var fl = el('span', 'fl' + (iss.flagged ? '' : ' is-zero'), String(iss.flagged));
      fl.appendChild(el('small', '', 'flagged'));
      li.appendChild(fl);
      var barBox = el('div', 'bar');
      var bar = el('div', 'lg-bar');
      bar.setAttribute('aria-hidden', 'true');
      var words = [];
      ISS_ORDER.forEach(function (k) {
        var n = iss.verdicts[k] || 0;
        if (!n) { return; }
        var seg = el('span', 'lg-seg s-' + k);
        seg.style.flex = n + ' 0 0';
        bar.appendChild(seg);
        words.push([k, n]);
      });
      barBox.appendChild(bar);
      var t = el('p', 'lg-bar-t');
      words.forEach(function (w, i) {
        if (i) { t.appendChild(document.createTextNode(' · ')); }
        var txt = w[1] + ' ' + LONG[w[0]];
        if (w[0] === 'DIFFERENT_UNIT') { t.appendChild(el('b', 'is-unit', txt)); } else if (w[0] === 'STALE') { t.appendChild(el('b', '', txt)); } else if (w[0] === 'UNRELIABLE_PRICE') { t.appendChild(el('b', 'is-bad', txt)); } else { t.appendChild(document.createTextNode(txt)); }
      });
      barBox.appendChild(t);
      li.appendChild(barBox);
      li.appendChild(el('span', 'pr', iss.wrappersPriced + ' priced'));
      list.appendChild(li);
    });
  }

  function motion(s, proof) {
    var root = s.root;
    if (!window.gsap || !window.ScrollTrigger) {
      if (proof) { proof.draw(proof.last); }
      qa('[data-count]', root).forEach(function (n) { n.textContent = int0.format(Number(n.dataset.count)); });
      return;
    }
    s.gctx = gsap.context(function () {
      if (s.reduced) {
        if (proof) { proof.draw(proof.last); }
        qa('[data-count]', root).forEach(function (n) { n.textContent = int0.format(Number(n.dataset.count)); });
        return;
      }
      var tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
      if (window.innerWidth > 760) {
        tl.from(qa('.lg-line > span', root), { yPercent: 105, duration: 0.8, stagger: 0.08 }, 0);
      } else {
        tl.from(q('.lg-h1', root), { autoAlpha: 0, y: 16, duration: 0.6 }, 0);
      }
      tl.from(q('.lg-cmd', root), { autoAlpha: 0, y: -8, duration: 0.5 }, 0.05)
        .from([q('.lg-lede', root)].concat(qa('.lg-chip', root)), { autoAlpha: 0, x: -10, duration: 0.5, stagger: 0.04, clearProps: 'transform' }, 0.18)
        .from(q('.lg-sum', root), { autoAlpha: 0, duration: 0.4 }, 0.25);

      qa('[data-rv]', root).forEach(function (n) {
        gsap.from(n, { autoAlpha: 0, y: 22, duration: 0.7, ease: 'expo.out', scrollTrigger: { trigger: n, start: 'top 92%', once: true } });
      });
      qa('.lg-bar', root).forEach(function (b) {
        gsap.from(b, { scaleX: 0, duration: 0.9, ease: 'expo.out', scrollTrigger: { trigger: b, start: 'top 92%', once: true } });
      });
      qa('[data-count]', root).forEach(function (n) {
        var to = Number(n.dataset.count);
        n.textContent = '0';
        ScrollTrigger.create({ trigger: n, start: 'top 92%', once: true, onEnter: function () { countUp(s, n, to, { dur: 1000 }); } });
      });
      var avgEl = q('[data-avg-klac]', root);
      var klacAsset = s.data['symbol-klac'] && s.data['symbol-klac'].data.assets[0];
      var avgTo = klacAsset && klacAsset.cmcAverage ? klacAsset.cmcAverage.value : null;
      if (avgEl && avgTo) {
        avgEl.textContent = money(0);
        ScrollTrigger.create({ trigger: avgEl, start: 'top 92%', once: true, onEnter: function () { countUp(s, avgEl, avgTo, { dur: 1200, fmt: money }); } });
      }
      if (proof) {
        proof.draw(0);
        var pinEl = q('[data-pin]', root);
        var o = { t: 0 };
        gsap.to(o, {
          t: proof.last, ease: 'none',
          onUpdate: function () { proof.draw(o.t); },
          scrollTrigger: {
            trigger: pinEl,
            start: function () { return 'top ' + s.stick + 'px'; },
            end: function () { return '+=' + Math.round(window.innerHeight * (window.innerWidth > 760 ? 1.8 : 1.4)); },
            pin: true, scrub: 0.5, anticipatePin: 1, invalidateOnRefresh: true
          }
        });
      }
    }, root);
  }

  function mount(root, ctx) {
    if (state) { unmount(); }
    var s = {
      root: root, reduced: !!(ctx && ctx.reducedMotion) || !window.gsap, listeners: [], timers: [], rafs: {}, rafSeq: 0, typeRaf: 0,
      data: {}, rowsData: [], gctx: null, ro: null, stick: 120, chPx: 0, seq: 0
    };
    state = s;
    s.ui = {
      form: q('.lg-form', root), input: q('.lg-input', root), field: q('.lg-field', root), caret: q('.lg-caret', root),
      rows: q('[data-rows]', root), sum: q('[data-sum]', root), note: q('[data-note]', root), more: q('[data-more]', root),
      avg: q('[data-avg]', root), stats: q('[data-stats]', root), wrap: q('.lg-table-wrap', root), caption: q('[data-caption]', root),
      colC: q('[data-col-c]', root), colA: q('[data-col-a]', root), colX: q('[data-col-x]', root)
    };
    measureStick(s);
    wireCheck(s);
    if (window.ResizeObserver) {
      s.ro = new ResizeObserver(function () { if (state === s) { measureStick(s); updateCaret(s); } });
      s.ro.observe(q('.lg-cmd', root));
      s.ro.observe(q('.lg-head', root));
    }
    var first = initialQuery();
    s.ui.input.value = first;
    run(s, first);
    updateCaret(s);
    return Promise.all([soft(api('check?q=KLAC')), soft(api('check?q=NFLX')), soft(api('issuers')), soft(api('summary'))]).then(function (res) {
      if (state !== s) { return null; }
      s.data['symbol-klac'] = res[0];
      s.data.issuers = res[2];
      applySummary(s, res[3]);
      buildLiveStrip(s, res[1], res[0], res[3]);
      buildAverage(s);
      buildIssuers(s);
      return soft(proofPairs(res[1], res[0])).then(function (pairs) {
        if (state !== s) { return; }
        var proof = pairs ? buildProof(s, pairs.nf, pairs.kl) : null;
        if (!proof) {
          var pin = q('[data-pin]', root);
          if (pin) { pin.appendChild(el('p', 'lg-sub', 'The 30 day series could not be read right now.')); }
        }
        motion(s, proof);
      });
    }).catch(function (err) {
      console.error(err);
    });
  }

  function unmount() {
    var s = state;
    if (!s) { return; }
    state = null;
    if (s.gctx) { s.gctx.revert(); }
    if (s.typeRaf) { cancelAnimationFrame(s.typeRaf); }
    Object.keys(s.rafs).forEach(function (k) { cancelAnimationFrame(s.rafs[k]); });
    s.timers.forEach(function (t) { clearTimeout(t); });
    s.listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    if (s.ro) { s.ro.disconnect(); }
    if (s.ui && s.ui.rows && window.gsap) { gsap.killTweensOf(qa('.lg-row', s.ui.rows)); }
  }

  function boot() {
    var root = document.querySelector('.v-ledger');
    if (!root) { return; }
    if (window.gsap && window.ScrollTrigger) { gsap.registerPlugin(ScrollTrigger); }
    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.addEventListener('click', function (e) {
      var trigger = e.target.closest('[data-goto]');
      if (!trigger) { return; }
      var target = root.querySelector('#' + CSS.escape(trigger.getAttribute('data-goto')));
      if (!target) { return; }
      var offset = state ? state.stick : 0;
      window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - offset, behavior: reduced ? 'auto' : 'smooth' });
    });
    mount(root, { reducedMotion: reduced });
  }

  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();
