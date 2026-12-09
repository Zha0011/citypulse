(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const STOP = Object.fromEntries(STOPS.map((s) => [s.id, s]));
  const LINE = Object.fromEntries(LINES.map((l) => [l.id, l]));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const WALK_MPM = 75;     // м/мин пешком
  const WALK_F = 1.25;     // коэффициент «не по прямой» для пешехода
  const ROAD_F = 1.3;      // то же для дороги, пока нет геометрии
  const MAX_WALK = 1800;   // м до остановки

  const state = {
    view: 'home',
    from: null, to: null,
    picking: null,
    cards: [], selected: null, recommended: null,
    prefs: { time: false, transfers: false, walk: false },
    focusStop: null, focusLine: null,
    layers: { lines: true, stops: true, buses: true },
  };

  // ---------- утилиты ----------
  const toRad = (x) => (x * Math.PI) / 180;
  function hav(a, b) {
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  const P = (arr) => ({ lat: arr[0], lng: arr[1] });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function plural(n, forms) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return forms[2];
    if (b > 1 && b < 5) return forms[1];
    if (b === 1) return forms[0];
    return forms[2];
  }
  const fmtM = (m) => (m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' км' : Math.round(m / 10) * 10 + ' м');
  // Время Астаны: UTC+5
  const astanaNow = () => new Date(Date.now() + 5 * 3600e3);
  const nowMinutes = () => { const d = astanaNow(); return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60; };
  const clock = (addMin = 0) => {
    const d = new Date(astanaNow().getTime() + addMin * 60e3);
    return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
  };
  const isPeak = () => { const h = astanaNow().getUTCHours(); return (h >= 7 && h < 10) || (h >= 17 && h < 20); };
  const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const badge = (line, sm) => `<span class="badge${sm ? ' badge-sm' : ''}" style="background:${line.color}">${esc(line.id)}</span>`;
  const lineName = (l) => `${STOP[l.stops[0]].name} — ${STOP[l.stops[l.stops.length - 1]].name}`;
  const linesAt = (id) => LINES.filter((l) => l.stops.includes(id));

  const ICON = {
    walk: '<svg viewBox="0 0 20 20"><circle cx="11" cy="3.5" r="1.8"/><path d="M8 18l2-6 3 3v4M7 10l2-4h3l2 3 2 1M10 12l-1-4"/></svg>',
    bus: '<svg viewBox="0 0 20 20"><rect x="4" y="2.5" width="12" height="13" rx="2.5"/><path d="M4 9h12M7 15.5V18M13 15.5V18"/><circle cx="7" cy="12.3" r=".6"/><circle cx="13" cy="12.3" r=".6"/></svg>',
    wait: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M10 6v4l3 2"/></svg>',
    flag: '<svg viewBox="0 0 20 20"><path d="M5 18V3M5 3h10l-2 4 2 4H5"/></svg>',
    pin: '<svg viewBox="0 0 20 20"><path d="M10 18s-6-5.5-6-10a6 6 0 0112 0c0 4.5-6 10-6 10z"/><circle cx="10" cy="8" r="2"/></svg>',
    swap: '<svg viewBox="0 0 20 20"><path d="M6 3v14M3 6l3-3 3 3M14 17V3M11 14l3 3 3-3"/></svg>',
    spark: '<svg viewBox="0 0 20 20"><path d="M10 2l1.8 5.2L17 9l-5.2 1.8L10 16l-1.8-5.2L3 9l5.2-1.8z"/></svg>',
  };

  // ---------- карта ----------
  const map = L.map('map', {
    zoomControl: false,
    minZoom: 10,
    maxBounds: [[50.8, 71.0], [51.4, 71.9]],
  }).setView([51.128, 71.43], 12);
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // OSM-подложка, перекрашенная CSS-фильтром в Midnight Navy (см. .tiles-base)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, className: 'tiles-base',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  for (const [name, z] of [['linesPane', 410], ['routePane', 430], ['stopsPane', 440], ['busPane', 450], ['pinPane', 620]]) {
    map.createPane(name).style.zIndex = z;
  }

  const linesLayer = L.layerGroup().addTo(map);
  const stopsLayer = L.layerGroup().addTo(map);
  const busLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);

  // ---------- геометрия линий ----------
  function setGeometry(line, pts) {
    line.geom = pts;
    line.cum = [0];
    for (let i = 1; i < pts.length; i++) line.cum.push(line.cum[i - 1] + hav(P(pts[i - 1]), P(pts[i])));
    line.len = line.cum[line.cum.length - 1];
    // индекс точки геометрии, ближайшей к каждой остановке (по порядку)
    line.stopIdx = [];
    let from = 0;
    for (const id of line.stops) {
      let best = from, bd = Infinity;
      for (let i = from; i < pts.length; i++) {
        const d = hav(STOP[id], P(pts[i]));
        if (d < bd) { bd = d; best = i; }
      }
      line.stopIdx.push(best);
      from = best;
    }
  }
  const straight = (line) => line.stops.map((id) => [STOP[id].lat, STOP[id].lng]);
  LINES.forEach((l) => setGeometry(l, straight(l)));

  async function loadRoadGeometry(line) {
    const key = 'cp-geo-v1-' + line.id + '-' + line.stops.join(',');
    try {
      const cached = localStorage.getItem(key);
      if (cached) return JSON.parse(cached);
    } catch (e) { /* нет localStorage */ }
    const coords = line.stops.map((id) => `${STOP[id].lng},${STOP[id].lat}`).join(';');
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`, { signal: ctrl.signal });
      const data = await res.json();
      const pts = data.routes[0].geometry.coordinates.map(([x, y]) => [y, x]);
      try { localStorage.setItem(key, JSON.stringify(pts)); } catch (e) { /* переполнение */ }
      return pts;
    } finally { clearTimeout(t); }
  }

  const lineShapes = {};
  function drawLines(first) {
    for (const l of LINES) {
      if (!lineShapes[l.id]) {
        const glow = L.polyline(l.geom, { pane: 'linesPane', color: l.color, weight: 9, opacity: 0.12, interactive: false });
        const core = L.polyline(l.geom, { pane: 'linesPane', color: l.color, weight: 2.6, opacity: 0.85, className: 'line-core', lineCap: 'round', lineJoin: 'round' });
        core.bindTooltip(`Автобус ${l.id}: ${lineName(l)}`, { className: 'tip', sticky: true });
        core.on('click', () => { state.focusLine = l.id; if (state.view !== 'map') location.hash = '#/map'; else applyFocus(); });
        glow.addTo(linesLayer); core.addTo(linesLayer);
        lineShapes[l.id] = { glow, core };
      } else {
        lineShapes[l.id].glow.setLatLngs(l.geom);
        lineShapes[l.id].core.setLatLngs(l.geom);
      }
    }
    if (first && !reduceMotion) {
      requestAnimationFrame(() => {
        for (const l of LINES) {
          const el = lineShapes[l.id].core.getElement();
          if (!el) continue;
          el.setAttribute('pathLength', '1');
          el.classList.add('draw-in');
          el.addEventListener('animationend', () => { el.classList.remove('draw-in'); el.removeAttribute('pathLength'); }, { once: true });
        }
      });
    }
  }
  drawLines(true);

  Promise.allSettled(LINES.map(async (l) => {
    const pts = await loadRoadGeometry(l);
    if (pts && pts.length > 1) setGeometry(l, pts);
  })).then(() => {
    drawLines(false);
    if (state.view === 'routes' && state.selected) drawOption(state.selected, false);
  });

  // ---------- остановки на карте ----------
  const stopMarkers = {};
  for (const s of STOPS) {
    const m = L.circleMarker([s.lat, s.lng], {
      pane: 'stopsPane', radius: 5, color: '#39D6C0', weight: 2, fillColor: '#101D30', fillOpacity: 1,
    }).bindTooltip(s.name, { className: 'tip', direction: 'top', offset: [0, -6] });
    m.on('click', (e) => {
      if (state.picking) return; // обработает клик по карте
      L.DomEvent.stopPropagation(e);
      openStop(s.id);
    });
    m.addTo(stopsLayer);
    stopMarkers[s.id] = m;
  }

  // ---------- автобусы онлайн ----------
  function pointAt(line, d) {
    const c = line.cum;
    let lo = 0, hi = c.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (c[mid] <= d) lo = mid; else hi = mid; }
    const seg = c[hi] - c[lo] || 1, t = (d - c[lo]) / seg;
    const a = line.geom[lo], b = line.geom[hi];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  const buses = [];
  for (const l of LINES) {
    const oneWay = (l.len / 1000 / l.speed) * 60;
    const n = Math.max(2, Math.round((2 * oneWay) / l.interval));
    for (let k = 0; k < n; k++) {
      const m = L.circleMarker([0, 0], {
        pane: 'busPane', radius: 3.8, color: l.color, weight: 7, opacity: 0.22, fillColor: l.color, fillOpacity: 1, interactive: false,
      });
      buses.push({ line: l, k, n, m });
      m.addTo(busLayer);
    }
  }
  $('#bus-count').textContent = buses.length;
  function tickBuses() {
    const t = nowMinutes();
    for (const b of buses) {
      const l = b.line;
      const oneWay = (l.len / 1000 / (isPeak() && !l.express ? l.speed * 0.8 : l.speed)) * 60;
      const phase = ((t / oneWay) + (2 * b.k) / b.n + (hash(l.id) % 100) / 100) % 2;
      const d = phase < 1 ? phase * l.len : (2 - phase) * l.len;
      b.m.setLatLng(pointAt(l, d));
    }
  }
  tickBuses();
  setInterval(tickBuses, reduceMotion ? 5000 : 250);

  // ---------- подсветка ----------
  function applyFocus() {
    const v = state.view;
    let active = null; // null = все в обычном виде
    if (v === 'routes' && state.selected) active = new Set();
    else if (v === 'stops' && state.focusStop) active = new Set(linesAt(state.focusStop).map((l) => l.id));
    else if (v === 'map' && state.focusLine) active = new Set([state.focusLine]);

    for (const l of LINES) {
      const { glow, core } = lineShapes[l.id];
      const on = !active || active.has(l.id);
      core.setStyle({ opacity: on ? (active ? 1 : 0.85) : 0.1, weight: active && on ? 4 : 2.6 });
      glow.setStyle({ opacity: on ? (active ? 0.25 : 0.12) : 0.03 });
    }
    for (const b of buses) {
      const on = !active || active.has(b.line.id);
      b.m.setStyle({ fillOpacity: on ? 1 : 0.15, opacity: on ? 0.22 : 0.04 });
    }
    for (const s of STOPS) {
      const m = stopMarkers[s.id];
      const sel = v === 'stops' && state.focusStop === s.id;
      m.setStyle({ radius: sel ? 9 : 5, weight: sel ? 3 : 2, fillColor: sel ? '#39D6C0' : '#101D30', opacity: v === 'routes' && state.selected ? 0.35 : 1, fillOpacity: v === 'routes' && state.selected ? 0.35 : 1 });
    }
    $$('.line-item').forEach((el) => el.classList.toggle('on', el.dataset.line === state.focusLine));
  }

  function panelPadding() {
    const mobile = innerWidth <= 900;
    if (mobile) return { paddingTopLeft: [30, 90], paddingBottomRight: [30, innerHeight * 0.58] };
    if (state.view === 'map') return { paddingTopLeft: [40, 100], paddingBottomRight: [360, 40] };
    return { paddingTopLeft: [460, 100], paddingBottomRight: [60, 40] };
  }

  // ---------- планировщик ----------
  function nearStops(p) {
    const all = STOPS.map((s) => ({ s, m: hav(p, s) * WALK_F })).sort((a, b) => a.m - b.m);
    const near = all.filter((x) => x.m <= MAX_WALK).slice(0, 4);
    return near.length ? near : all.slice(0, 1);
  }
  function rideMeters(line, a, b) {
    const ia = line.stops.indexOf(a), ib = line.stops.indexOf(b);
    return Math.abs(line.cum[line.stopIdx[ib]] - line.cum[line.stopIdx[ia]]) || hav(STOP[a], STOP[b]) * ROAD_F;
  }
  function rideSpeed(line) { return isPeak() ? line.speed * (line.express ? 0.9 : 0.8) : line.speed; }

  function buildOption(from, to, startWalk, rides, endWalk) {
    const legs = [];
    if (rides.length === 0) {
      legs.push({ type: 'walk', from, to, m: startWalk, min: startWalk / WALK_MPM });
    } else {
      if (startWalk > 25) legs.push({ type: 'walk', from, to: STOP[rides[0].a], m: startWalk, min: startWalk / WALK_MPM, toStop: rides[0].a });
      rides.forEach((r, i) => {
        const ia = r.line.stops.indexOf(r.a), ib = r.line.stops.indexOf(r.b);
        const ids = ia < ib ? r.line.stops.slice(ia, ib + 1) : r.line.stops.slice(ib, ia + 1).reverse();
        const toward = ia < ib ? r.line.stops[r.line.stops.length - 1] : r.line.stops[0];
        legs.push({ type: 'wait', line: r.line, at: r.a, toward, transfer: i > 0, min: r.line.interval / 2 + (i > 0 ? 1 : 0) });
        const m = rideMeters(r.line, r.a, r.b);
        legs.push({ type: 'ride', line: r.line, a: r.a, b: r.b, ids, m, min: (m / 1000 / rideSpeed(r.line)) * 60 });
      });
      if (endWalk > 25) legs.push({ type: 'walk', from: STOP[rides[rides.length - 1].b], to, m: endWalk, min: endWalk / WALK_MPM, fromStop: rides[rides.length - 1].b });
    }
    const total = legs.reduce((s, l) => s + l.min, 0);
    const walk = legs.filter((l) => l.type === 'walk').reduce((s, l) => s + l.m, 0);
    const walkMin = walk / WALK_MPM;
    return {
      legs, total, walk, walkMin,
      transfers: Math.max(0, rides.length - 1),
      rides: rides.length,
      sig: rides.length ? rides.map((r) => `${r.line.id}:${r.a}>${r.b}`).join('|') : 'walk',
    };
  }

  function planTrips(from, to) {
    const S = nearStops(from), E = nearStops(to);
    const found = new Map();
    const add = (sw, rides, ew) => {
      const o = buildOption(from, to, sw, rides, ew);
      const prev = found.get(o.sig);
      if (!prev || prev.total > o.total) found.set(o.sig, o);
    };
    for (const st of S) for (const en of E) {
      const s = st.s.id, e = en.s.id;
      if (s === e) continue;
      for (const L1 of linesAt(s)) {
        if (L1.stops.includes(e)) add(st.m, [{ line: L1, a: s, b: e }], en.m);
        for (const t1 of L1.stops) {
          if (t1 === s) continue;
          for (const L2 of linesAt(t1)) {
            if (L2 === L1) continue;
            if (L2.stops.includes(e) && e !== t1) add(st.m, [{ line: L1, a: s, b: t1 }, { line: L2, a: t1, b: e }], en.m);
            for (const t2 of L2.stops) {
              if (t2 === t1 || t2 === s) continue;
              for (const L3 of linesAt(t2)) {
                if (L3 === L2 || L3 === L1) continue;
                if (L3.stops.includes(e) && e !== t2) add(st.m, [{ line: L1, a: s, b: t1 }, { line: L2, a: t1, b: t2 }, { line: L3, a: t2, b: e }], en.m);
              }
            }
          }
        }
      }
    }
    let opts = [...found.values()];
    const direct = hav(from, to) * WALK_F;
    if (direct < 1500) opts.push(buildOption(from, to, direct, [], 0));
    opts.sort((a, b) => a.total - b.total);
    if (!opts.length) return [];
    const best = opts[0].total;
    return opts.filter((o) => o.total <= best * 2 + 10);
  }

  function categorize(opts) {
    if (!opts.length) return [];
    const byTotal = (a, b) => a.total - b.total;
    const cards = [];
    // Если лучший по признаку вариант уже показан — не дублируем карточку, а добавляем к ней ярлык
    const take = (kind, ru, cands) => {
      const fresh = cands.find((o) => !cards.some((c) => c.o === o));
      const best = cands[0];
      const existing = cards.find((c) => c.o === best);
      if (existing) { existing.kinds.push(kind); existing.ru.push(ru); return; }
      cards.push({ kinds: [kind], ru: [ru], o: fresh || best });
    };
    take('FASTEST', 'самый быстрый', opts);
    const minTr = Math.min(...opts.map((o) => o.transfers));
    take('EASIEST', 'меньше пересадок', opts.filter((o) => o.transfers === minTr).sort(byTotal));
    const minWalk = Math.min(...opts.map((o) => o.walk));
    take('COMFORT', 'меньше пешком', opts.filter((o) => o.walk <= minWalk + 150).sort((a, b) => a.walk - b.walk || a.total - b.total));
    // Добиваем до трёх карточек запасными вариантами, чтобы был выбор
    for (const o of opts) {
      if (cards.length >= 3) break;
      if (cards.some((c) => c.o === o)) continue;
      cards.push({ kinds: ['ALTERNATIVE'], ru: ['запасной вариант'], o });
    }
    cards.forEach((c) => { c.kind = c.kinds.join(' + '); });
    return cards;
  }

  // ---------- Smart Choice ----------
  function smartChoice(cards) {
    const cold = WEATHER.temp <= -10;
    const peak = isPeak();
    const p = state.prefs;
    const wTime = p.time ? 1.8 : 1;
    const wWalk = (cold ? 1.6 : 1) * (p.walk ? 1.8 : 1);
    const wTr = p.transfers ? 9 : 4;
    const score = (o) => o.total * wTime + o.walkMin * (wWalk - 1) * 1.5 + o.transfers * wTr;
    let best = cards[0];
    for (const c of cards) if (score(c.o) < score(best.o) - 0.01) best = c;

    const f = cards[0].o, r = best.o;
    const parts = [];
    if (best === cards[0] || r === f) {
      parts.push(`Самый быстрый вариант оказался и самым разумным: ${Math.round(r.total)} мин, ${r.transfers ? r.transfers + ' ' + plural(r.transfers, ['пересадка', 'пересадки', 'пересадок']) : 'без пересадок'}, ${fmtM(r.walk)} пешком.`);
      if (cold && r.walk < 400) parts.push('На морозе почти не придётся идти.');
    } else {
      const dt = Math.round(r.total - f.total);
      const gains = [];
      if (f.walk - r.walk > 60) gains.push(`на ${fmtM(f.walk - r.walk)} меньше пешком`);
      if (f.transfers > r.transfers) gains.push(`на ${f.transfers - r.transfers} ${plural(f.transfers - r.transfers, ['пересадку', 'пересадки', 'пересадок'])} меньше`);
      parts.push(`${best.kind}: ${dt > 0 ? `+${dt} мин к FASTEST` : 'по времени почти как FASTEST'}${gains.length ? ', зато ' + gains.join(' и ') : ''}.`);
      if (cold && f.walk - r.walk > 60) parts.push(`На улице ${WEATHER.temp}°, поэтому минута на морозе для системы весит в 1,6 раза больше, чем минута в тёплом автобусе.`);
      else if (f.transfers > r.transfers) parts.push('Каждая пересадка — это ожидание на остановке и риск не успеть на следующий автобус.');
    }
    const factors = [`Мороз ${WEATHER.temp}°, ветер ${WEATHER.wind} м/с`, peak ? 'Час пик: автобусы медленнее' : 'Дороги свободны'];
    if (p.time) factors.push('Вы спешите');
    if (p.transfers) factors.push('Без пересадок');
    if (p.walk) factors.push('Меньше идти');
    return { card: best, text: parts.join(' '), factors };
  }

  // ---------- отрисовка маршрута ----------
  function slice(line, a, b) {
    const ia = line.stops.indexOf(a), ib = line.stops.indexOf(b);
    const ga = line.stopIdx[ia], gb = line.stopIdx[ib];
    return ga <= gb ? line.geom.slice(ga, gb + 1) : line.geom.slice(gb, ga + 1).reverse();
  }
  function pinIcon(letter, cls) {
    return L.divIcon({ className: '', html: `<div class="pin ${cls}"><span>${letter}</span></div>`, iconSize: [30, 30], iconAnchor: [15, 34] });
  }
  function drawOption(o, fit = true) {
    routeLayer.clearLayers();
    const bounds = [];
    for (const leg of o.legs) {
      if (leg.type === 'walk') {
        const pts = [[leg.from.lat, leg.from.lng], [leg.to.lat, leg.to.lng]];
        L.polyline(pts, { pane: 'routePane', color: '#EAF2FB', weight: 3.5, dashArray: '1 9', lineCap: 'round', opacity: 0.95 }).addTo(routeLayer);
        bounds.push(...pts);
      } else if (leg.type === 'ride') {
        const pts = slice(leg.line, leg.a, leg.b);
        L.polyline(pts, { pane: 'routePane', color: leg.line.color, weight: 16, opacity: 0.18, interactive: false }).addTo(routeLayer);
        L.polyline(pts, { pane: 'routePane', color: leg.line.color, weight: 5.5, opacity: 1, lineCap: 'round', lineJoin: 'round' })
          .bindTooltip(`Автобус ${leg.line.id}`, { className: 'tip', sticky: true }).addTo(routeLayer);
        leg.ids.forEach((id, i) => {
          const s = STOP[id];
          const end = i === 0 || i === leg.ids.length - 1;
          L.circleMarker([s.lat, s.lng], { pane: 'routePane', radius: end ? 6 : 4, color: leg.line.color, weight: 2.5, fillColor: end ? '#EAF2FB' : '#101D30', fillOpacity: 1 })
            .bindTooltip(s.name, { className: 'tip', direction: 'top', offset: [0, -6] }).addTo(routeLayer);
        });
        bounds.push(...pts);
      } else if (leg.type === 'wait' && leg.transfer) {
        const s = STOP[leg.at];
        L.marker([s.lat, s.lng], { pane: 'pinPane', icon: L.divIcon({ className: '', html: '<div class="transfer-ring"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) })
          .bindTooltip(`Пересадка: ${s.name}`, { className: 'tip', direction: 'top', offset: [0, -8] }).addTo(routeLayer);
      }
    }
    L.marker([state.from.lat, state.from.lng], { pane: 'pinPane', icon: pinIcon('A', 'pin-a'), keyboard: false }).addTo(routeLayer);
    L.marker([state.to.lat, state.to.lng], { pane: 'pinPane', icon: pinIcon('B', 'pin-b'), keyboard: false }).addTo(routeLayer);
    bounds.push([state.from.lat, state.from.lng], [state.to.lat, state.to.lng]);
    if (fit) map.flyToBounds(bounds, { ...panelPadding(), duration: reduceMotion ? 0 : 0.8, maxZoom: 15 });
    applyFocus();
  }

  // ---------- результаты ----------
  function stripHTML(o) {
    const segs = o.legs.map((l) => {
      const flex = Math.max(l.min, 0.6).toFixed(2);
      if (l.type === 'walk') return `<span class="seg seg-walk" style="flex:${flex}" title="Пешком ${Math.round(l.min)} мин"></span>`;
      if (l.type === 'wait') return `<span class="seg seg-wait" style="flex:${flex}" title="Ожидание ~${Math.round(l.min)} мин"></span>`;
      return `<span class="seg seg-ride" style="flex:${flex};background:${l.line.color}" title="Автобус ${esc(l.line.id)}, ${Math.round(l.min)} мин">${esc(l.line.id)}</span>`;
    });
    return `<div class="strip" aria-hidden="true">${segs.join('')}</div>`;
  }

  function stepsHTML(o) {
    const items = [];
    const startLabel = state.from.label;
    for (const l of o.legs) {
      if (l.type === 'walk') {
        const target = l.toStop ? `до остановки «${STOP[l.toStop].name}»` : `до точки «${state.to.label}»`;
        const sub = fmtM(l.m) + (l.fromStop ? '' : ` от «${startLabel}»`);
        items.push({ ico: ICON.walk, color: 'var(--text)', rail: 'rgba(234,242,251,.25)', title: esc(`Пешком ${target}`), sub: esc(sub), time: `${Math.max(1, Math.round(l.min))} мин` });
      } else if (l.type === 'wait') {
        items.push({ ico: ICON.wait, color: l.line.color, rail: 'var(--hair)', title: `${l.transfer ? 'Пересадка на автобус' : 'Сядьте на автобус'} ${badge(l.line, true)}`, sub: `Остановка «${STOP[l.at].name}», в сторону «${STOP[l.toward].name}». Интервал ${l.line.interval} мин`, time: `~${Math.round(l.min)} мин` });
      } else {
        const n = l.ids.length - 1;
        const via = l.ids.slice(1, -1).map((id) => `<li>${esc(STOP[id].name)}</li>`).join('');
        items.push({ ico: ICON.bus, color: l.line.color, rail: l.line.color, title: `Проедьте ${n} ${plural(n, ['остановку', 'остановки', 'остановок'])} до «${STOP[l.b].name}»`, sub: `${fmtM(l.m)}${via ? `<details class="via"><summary>Промежуточные остановки</summary><ul class="via">${via}</ul></details>` : ''}`, time: `${Math.max(1, Math.round(l.min))} мин`, raw: true });
      }
    }
    items.push({ ico: ICON.flag, color: 'var(--blue)', title: `Вы на месте: «${esc(state.to.label)}»`, sub: `Прибытие около ${clock(o.total)}`, time: '' });
    return items.map((s) => `
      <li class="step" style="--rail:${s.rail || 'var(--hair)'}">
        <span class="step-ico" style="color:${s.color}">${s.ico}</span>
        <div class="step-body"><div class="step-title">${s.title}</div><div class="step-sub">${s.raw ? s.sub : s.sub}</div></div>
        <span class="step-time">${s.time}</span>
      </li>`).join('');
  }

  function renderResults() {
    const box = $('#results');
    if (!state.from || !state.to) {
      box.innerHTML = `<div class="empty"><p>Выберите, откуда и куда едете — из списка остановок или точкой на карте. Мы покажем три варианта и подскажем лучший для вас.</p>
        <div class="examples">
          <button type="button" class="example" data-ex="khanshatyr>nurlyzhol">Хан Шатыр — Нурлы Жол</button>
          <button type="button" class="example" data-ex="airport>enu">Аэропорт — ЕНУ</button>
          <button type="button" class="example" data-ex="nu>saryarka">НУ — Сарыарка</button>
        </div></div>`;
      return;
    }
    if (!state.cards.length) {
      box.innerHTML = '<div class="empty"><p>Между этими точками нет автобусного маршрута в демо-сети. Выберите точку ближе к одной из остановок — они отмечены на карте мятными кружками.</p></div>';
      return;
    }
    const sc = smartChoice(state.cards);
    state.recommended = sc.card;
    const sel = state.selected;
    const cardsHTML = state.cards.map((c, i) => {
      const o = c.o;
      const isSel = sel === o && (state.selCard ?? state.cards.indexOf(sc.card)) === i;
      return `
      <button type="button" class="card${isSel ? ' sel' : ''}" data-card="${i}" aria-pressed="${isSel}">
        ${c === sc.card ? '<span class="card-rec">Smart Choice</span>' : ''}
        <div class="card-top">
          <span class="card-name"><span class="card-kind">${c.kind}</span><span class="card-kind-ru">${c.ru.join(', ')}</span></span>
          <span class="card-time">${Math.round(o.total)}<small>мин</small></span>
        </div>
        ${stripHTML(o)}
        <div class="card-stats">
          <span>${o.rides === 0 ? '<b>Пешком</b>' : o.transfers ? `<b>${o.transfers}</b> ${plural(o.transfers, ['пересадка', 'пересадки', 'пересадок'])}` : '<b>Без пересадок</b>'}</span>
          <span><b>${fmtM(o.walk)}</b> пешком</span>
          <span>до <b>${clock(o.total)}</b></span>
        </div>
        ${c.kinds.length > 1 ? '<div class="card-same">Один маршрут выигрывает сразу по нескольким признакам.</div>' : ''}
      </button>`;
    }).join('');

    box.innerHTML = `
      <section class="smart" aria-label="Smart Choice">
        <div class="smart-head">${ICON.spark}<h3>Smart Choice</h3><span class="pick-name">${sc.card.kinds[0]}</span></div>
        <p>${esc(sc.text)}</p>
        <ul class="factors">${sc.factors.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      </section>
      <div class="cards">${cardsHTML}</div>
      ${sel ? `<div class="steps-head"><h3>Как доехать</h3><span>${Math.round(sel.total)} мин, прибытие ${clock(sel.total)}</span></div><ol class="steps">${stepsHTML(sel)}</ol>` : ''}
    `;
  }

  function runSearch() {
    const opts = planTrips(state.from, state.to);
    state.cards = categorize(opts);
    if (state.cards.length) {
      const sc = smartChoice(state.cards);
      state.selCard = state.cards.indexOf(sc.card);
      state.selected = sc.card.o;
    } else {
      state.selected = null;
      state.selCard = null;
      routeLayer.clearLayers();
    }
    renderResults();
    if (state.selected) drawOption(state.selected);
    else applyFocus();
  }

  $('#results').addEventListener('click', (e) => {
    const card = e.target.closest('[data-card]');
    if (card) {
      const i = +card.dataset.card;
      state.selCard = i;
      state.selected = state.cards[i].o;
      renderResults();
      drawOption(state.selected);
      return;
    }
  });

  $$('[data-pref]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.pref;
    state.prefs[k] = !state.prefs[k];
    b.setAttribute('aria-pressed', state.prefs[k]);
    if (state.cards.length) {
      const sc = smartChoice(state.cards);
      state.selCard = state.cards.indexOf(sc.card);
      state.selected = sc.card.o;
      renderResults();
      drawOption(state.selected);
    }
  }));

  // ---------- формы поиска ----------
  const placeFromStop = (id) => ({ lat: STOP[id].lat, lng: STOP[id].lng, label: STOP[id].name, stopId: id });

  function formHTML() {
    const field = (role, letter, ph) => `
      <div class="field">
        <span class="dot dot-${letter.toLowerCase()}" aria-hidden="true">${letter}</span>
        <input data-role="${role}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false">
        <button type="button" class="pick" data-pick="${role}" title="Указать на карте" aria-label="${ph} — указать на карте">${ICON.pin}</button>
        <ul class="suggest" role="listbox" hidden></ul>
      </div>`;
    return `${field('from', 'A', 'Откуда?')}
      <button type="button" class="swap" aria-label="Поменять местами">${ICON.swap}</button>
      ${field('to', 'B', 'Куда?')}
      <button type="submit" class="btn-primary">Найти маршрут</button>
      <p class="form-error" hidden></p>`;
  }

  function syncForms() {
    $$('input[data-role]').forEach((inp) => {
      const p = state[inp.dataset.role];
      if (document.activeElement !== inp) inp.value = p ? p.label : '';
    });
    $$('.pick').forEach((b) => b.classList.toggle('on', state.picking === b.dataset.pick));
  }

  function setupForm(form) {
    form.innerHTML = formHTML();
    const err = $('.form-error', form);
    for (const inp of $$('input[data-role]', form)) {
      const list = inp.parentElement.querySelector('.suggest');
      let hl = 0, items = [];
      const render = () => {
        const q = inp.value.trim().toLowerCase();
        items = STOPS.filter((s) => !q || s.name.toLowerCase().includes(q)).slice(0, 8);
        if (!items.length) { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); return; }
        hl = Math.min(hl, items.length - 1);
        list.innerHTML = items.map((s, i) => `<li role="option" data-id="${s.id}" class="${i === hl ? 'hl' : ''}" aria-selected="${i === hl}"><span>${esc(s.name)}</span><span class="s-lines">${linesAt(s.id).map((l) => badge(l, true)).join('')}</span></li>`).join('');
        list.hidden = false;
        inp.setAttribute('aria-expanded', 'true');
      };
      const choose = (id) => {
        state[inp.dataset.role] = placeFromStop(id);
        list.hidden = true;
        inp.setAttribute('aria-expanded', 'false');
        err.hidden = true;
        inp.blur();
        syncForms();
      };
      inp.addEventListener('focus', () => { hl = 0; render(); });
      inp.addEventListener('input', () => { hl = 0; render(); });
      inp.addEventListener('blur', () => setTimeout(() => { list.hidden = true; inp.setAttribute('aria-expanded', 'false'); syncForms(); }, 150));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { hl = Math.min(hl + 1, items.length - 1); render(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { hl = Math.max(hl - 1, 0); render(); e.preventDefault(); }
        else if (e.key === 'Enter' && !list.hidden && items[hl]) { choose(items[hl].id); e.preventDefault(); }
        else if (e.key === 'Escape') { list.hidden = true; }
      });
      list.addEventListener('mousedown', (e) => {
        const li = e.target.closest('li');
        if (li) { e.preventDefault(); choose(li.dataset.id); }
      });
    }
    $$('.pick', form).forEach((b) => b.addEventListener('click', () => startPicking(b.dataset.pick)));
    $('.swap', form).addEventListener('click', () => {
      [state.from, state.to] = [state.to, state.from];
      syncForms();
      if (state.from && state.to && state.view === 'routes') runSearch();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.from || !state.to) {
        err.textContent = !state.from && !state.to
          ? 'Укажите, откуда и куда едете: выберите остановку из списка или точку на карте.'
          : !state.from ? 'Укажите, откуда едете.' : 'Укажите, куда едете.';
        err.hidden = false;
        return;
      }
      err.hidden = true;
      goRoutes();
    });
  }
  $$('form.search').forEach(setupForm);

  function goRoutes() {
    if (location.hash !== '#/routes') { pendingSearch = true; location.hash = '#/routes'; }
    else runSearch();
  }
  let pendingSearch = false;

  document.addEventListener('click', (e) => {
    const ex = e.target.closest('[data-ex]');
    if (!ex) return;
    const [a, b] = ex.dataset.ex.split('>');
    state.from = placeFromStop(a);
    state.to = placeFromStop(b);
    syncForms();
    goRoutes();
  });

  // выбор точки на карте
  const toast = $('#toast');
  let toastTimer;
  function showToast(msg, ms) {
    toast.textContent = msg; toast.hidden = false;
    clearTimeout(toastTimer);
    if (ms) toastTimer = setTimeout(() => { toast.hidden = true; }, ms);
  }
  function startPicking(role) {
    state.picking = state.picking === role ? null : role;
    document.body.classList.toggle('picking', !!state.picking);
    syncForms();
    if (state.picking) showToast(role === 'from' ? 'Нажмите на карту — это будет точка отправления' : 'Нажмите на карту — это будет точка назначения');
    else toast.hidden = true;
  }
  map.on('click', (e) => {
    if (!state.picking) return;
    const p = { lat: e.latlng.lat, lng: e.latlng.lng };
    const near = STOPS.map((s) => ({ s, d: hav(p, s) })).sort((a, b) => a.d - b.d)[0];
    p.label = near.d < 120 ? near.s.name : `Точка у «${near.s.name}»`;
    if (near.d < 120) p.stopId = near.s.id;
    const role = state.picking;
    state[role] = p;
    state.picking = null;
    document.body.classList.remove('picking');
    syncForms();
    showToast(role === 'from' ? 'Точка отправления выбрана' : 'Точка назначения выбрана', 1800);
    if (state.from && state.to && state.view === 'routes') runSearch();
    else if (!state.from || !state.to) {
      L.marker([p.lat, p.lng], { pane: 'pinPane', icon: pinIcon(role === 'from' ? 'A' : 'B', role === 'from' ? 'pin-a' : 'pin-b') }).addTo(routeLayer);
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.picking) startPicking(state.picking); });

  // ---------- карта: слои и линии ----------
  $('#line-list').innerHTML = LINES.map((l) => `
    <li><button type="button" class="line-item" data-line="${esc(l.id)}">
      ${badge(l)}<span class="l-name">${esc(lineName(l))}</span><span class="l-meta">каждые ${l.interval} мин</span>
    </button></li>`).join('');
  $('#line-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-line]');
    if (!b) return;
    const id = b.dataset.line;
    state.focusLine = state.focusLine === id ? null : id;
    applyFocus();
    if (state.focusLine) map.flyToBounds(LINE[id].geom, { ...panelPadding(), duration: reduceMotion ? 0 : 0.8 });
  });
  $$('[data-layer]').forEach((cb) => cb.addEventListener('change', () => {
    const layer = { lines: linesLayer, stops: stopsLayer, buses: busLayer }[cb.dataset.layer];
    if (cb.checked) layer.addTo(map); else map.removeLayer(layer);
  }));

  // ---------- остановки ----------
  function renderStopList() {
    const q = $('#stop-query').value.trim().toLowerCase();
    const list = STOPS.filter((s) => !q || s.name.toLowerCase().includes(q));
    $('#stop-list').innerHTML = list.length ? list.map((s) => `
      <li><button type="button" class="stop-item${state.focusStop === s.id ? ' on' : ''}" data-stop="${s.id}">
        <span>${esc(s.name)}</span><span class="s-lines">${linesAt(s.id).map((l) => badge(l, true)).join('')}</span>
      </button></li>`).join('')
      : '<li class="empty">Такой остановки нет в демо-сети. Попробуйте «Байтерек» или «ЕНУ».</li>';
  }
  function renderStopDetail() {
    const box = $('#stop-detail');
    const id = state.focusStop;
    if (!id) { box.innerHTML = ''; return; }
    const s = STOP[id];
    const now = nowMinutes();
    const rows = [];
    for (const l of linesAt(id)) {
      const i = l.stops.indexOf(id);
      for (const dir of [1, -1]) {
        if ((dir === 1 && i === l.stops.length - 1) || (dir === -1 && i === 0)) continue;
        const toward = dir === 1 ? l.stops[l.stops.length - 1] : l.stops[0];
        const next = dir === 1 ? l.stops[i + 1] : l.stops[i - 1];
        const seed = hash(l.id + id + dir) % l.interval;
        const eta = Math.ceil(l.interval - ((now + seed) % l.interval));
        rows.push({ l, toward, next, eta });
      }
    }
    rows.sort((a, b) => a.eta - b.eta);
    box.innerHTML = `
      <div class="stop-card">
        <h3>${esc(s.name)}</h3>
        <div class="coords">${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}</div>
        <ul class="arrivals">${rows.map((r) => `
          <li class="arrival">${badge(r.l)}
            <span class="dir">в сторону «${esc(STOP[r.toward].name)}»<small>следующая: ${esc(STOP[r.next].name)}</small></span>
            <span class="eta"><b>${r.eta}</b> мин<small>затем через ${r.eta + r.l.interval}</small></span>
          </li>`).join('')}</ul>
        <div class="stop-actions">
          <button type="button" class="btn-ghost" data-stop-as="from">Поехать отсюда</button>
          <button type="button" class="btn-ghost" data-stop-as="to">Поехать сюда</button>
        </div>
      </div>`;
  }
  function openStop(id) {
    state.focusStop = id;
    $('.view-stops').scrollTop = 0;
    if (state.view !== 'stops') location.hash = '#/stops';
    else { renderStopList(); renderStopDetail(); applyFocus(); }
    const s = STOP[id];
    map.flyTo(offsetForPanel([s.lat, s.lng], 15), 15, { duration: reduceMotion ? 0 : 0.8 });
  }
  function offsetForPanel(ll, zoom) {
    if (innerWidth <= 900) {
      const pt = map.project(ll, zoom).add([0, innerHeight * 0.25]);
      return map.unproject(pt, zoom);
    }
    const pt = map.project(ll, zoom).subtract([220, 0]);
    return map.unproject(pt, zoom);
  }

  $('#stop-query').addEventListener('input', renderStopList);
  $('#stop-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-stop]');
    if (b) openStop(b.dataset.stop);
  });
  $('#stop-detail').addEventListener('click', (e) => {
    const b = e.target.closest('[data-stop-as]');
    if (!b) return;
    state[b.dataset.stopAs] = placeFromStop(state.focusStop);
    syncForms();
    if (state.from && state.to) goRoutes();
    else {
      location.hash = '#/routes';
      showToast(b.dataset.stopAs === 'from' ? 'Теперь выберите, куда едете' : 'Теперь выберите, откуда едете', 2200);
    }
  });
  setInterval(() => { if (state.view === 'stops' && state.focusStop) renderStopDetail(); }, 30000);

  // ---------- роутинг ----------
  function route() {
    const v = location.hash.replace(/^#\/?/, '') || 'home';
    state.view = ['home', 'map', 'routes', 'stops'].includes(v) ? v : 'home';
    document.body.dataset.view = state.view;
    $$('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === state.view;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    if (state.view !== 'routes') routeLayer.clearLayers();
    syncForms();
    if (state.view === 'routes') {
      if (pendingSearch || (state.from && state.to && !state.cards.length)) { pendingSearch = false; runSearch(); }
      else { renderResults(); if (state.selected) drawOption(state.selected); }
    }
    if (state.view === 'stops') { renderStopList(); renderStopDetail(); }
    if (state.view === 'home') map.flyTo([51.128, innerWidth > 900 ? 71.35 : 71.43], 12, { duration: reduceMotion ? 0 : 0.8 });
    applyFocus();
    setTimeout(() => map.invalidateSize(), 50);
  }
  addEventListener('hashchange', route);
  route();
  if (state.view === 'home') map.setView([51.128, innerWidth > 900 ? 71.35 : 71.43], 12);

  // ---------- часы и погода ----------
  const tickClock = () => { $('#clock').textContent = clock(); };
  tickClock();
  setInterval(tickClock, 10000);
  $('#temp').textContent = `${WEATHER.temp}°`;
})();
