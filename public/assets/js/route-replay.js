/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - today's route replay on the field map
 *
 * Plays each sales person's day, visit by visit in the order they were logged:
 *  - the road between two visits (OSRM, free, no key; a straight line x1.3 if the
 *    service cannot be reached) draws itself with a glowing line, light flowing in
 *    the direction of travel and arrows, while the person's photo drives along it;
 *  - each visit pops in as a numbered pin with "ARRIVED 09:35", customer and purpose;
 *  - a panel docked beside the map (below it on a narrow screen; it never covers the
 *    map, the map is made narrower instead) shows the trip card of the person driving
 *    now (the clock running from one visit's time to the arrival time, time in the
 *    field, km this trip and today, stops) and everyone's distance, time in the field
 *    and customers, with totals. Routes and panel stay afterwards until closed (x).
 * One file for the website and the smartboard app (assets/field_map.html), with
 * route-replay.css.
 *
 *   const rr = RouteReplay.create(map, containerEl, { mapEl, onState, onFocus, alive, esc });
 *   rr.play(routes)   routes = [{ name, ini, c1, c2, avatar, stops: [{ id, lat, lng, time, customer, purpose }] }]
 *   rr.stop()         clears everything;  rr.playing  true while it runs
 *   rr.trip(route)    one person without clock times (field service engineers): jobs at one
 *                     place become one stop, the places are joined in the shortest order, and a
 *                     small card on the map adds up the estimated distance.
 */
const RouteReplay = (() => {
  const CANCEL = { cancelled: true };
  const legCache = {};       // road routes, shared by every map on the page
  const FLAG = '<svg viewBox="0 0 24 24"><path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24"><path d="M12 3l7 10h-4.5v8h-5v-8H5z"/></svg>';

  // ------------------------------------------------------------------ helpers
  function hav(a, b) {
    const R = 6371000, r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bearing(a, b) {
    const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r);
    const x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
    return Math.atan2(y, x) / r;
  }
  const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const tmin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const hhmm = m => { m = Math.round(m); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const dur = m => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60); return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`; };
  const km = v => v < 10 ? v.toFixed(1) : String(Math.round(v));

  // Jobs at the same place become one stop; the places come back in the shortest order.
  function places(stops) {
    const by = new Map();
    stops.forEach(s => { const k = s.lat + ',' + s.lng; if (by.has(k)) by.get(k).push(s); else by.set(k, [s]); });
    const list = [...by.values()].map(g => g.length === 1 ? g[0] : { id: g[0].id, lat: g[0].lat, lng: g[0].lng,
      customer: g.length + ' jobs at this place', purpose: [...new Set(g.map(s => s.customer))].slice(0, 2).join(', ') });
    return shortest(list);
  }
  // Shortest way through all places, from any end: nearest next place from every start, then crossings undone.
  function shortest(list) {
    const n = list.length;
    if (n < 3) return list;
    const D = list.map(a => list.map(b => hav([a.lat, a.lng], [b.lat, b.lng])));
    const len = o => o.reduce((t, x, i) => i ? t + D[o[i - 1]][x] : 0, 0);
    let best = null, bestLen = Infinity;
    for (let s = 0; s < n; s++) {
      const o = [s], left = new Set(list.map((_x, i) => i).filter(i => i !== s));
      while (left.size) { const c = o[o.length - 1]; let m = -1; left.forEach(i => { if (m < 0 || D[c][i] < D[c][m]) m = i; }); o.push(m); left.delete(m); }
      for (let again = true; again;) {
        again = false;
        for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
          const was = (i ? D[o[i - 1]][o[i]] : 0) + (j < n - 1 ? D[o[j]][o[j + 1]] : 0);
          const now = (i ? D[o[i - 1]][o[j]] : 0) + (j < n - 1 ? D[o[i]][o[j + 1]] : 0);
          if (now < was - 1) { o.splice(i, j - i + 1, ...o.slice(i, j + 1).reverse()); again = true; }
        }
      }
      const l = len(o);
      if (l < bestLen - 1) { best = o; bestLen = l; }
    }
    return best.map(i => list[i]);
  }

  const straight = (a, b) => ({ coords: [a, b], km: hav(a, b) * 1.3 / 1000, road: false });
  function fetchLeg(a, b) {
    const key = a.join(',') + ';' + b.join(',');
    if (legCache[key]) return legCache[key];
    const direct = hav(a, b);
    if (direct < 40) return (legCache[key] = Promise.resolve({ coords: [a, b], km: direct / 1000, road: true, same: true }));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 9000);
    const url = `https://router.project-osrm.org/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`;
    const p = fetch(url, { signal: ctl.signal })
      .then(r => { if (!r.ok) throw new Error('route ' + r.status); return r.json(); })
      .then(j => {
        clearTimeout(timer);
        const r = j && j.routes && j.routes[0];
        if (!r || !r.geometry) throw new Error('no route');
        const c = r.geometry.coordinates.map(x => [x[1], x[0]]);
        c.unshift(a); c.push(b);   // join the road to the pins themselves
        return { coords: c, km: r.distance / 1000, mins: r.duration / 60, road: true };
      })
      .catch(e => {
        clearTimeout(timer);
        console.info('Route replay: no road route (' + (e && e.message) + '), using a straight line');
        delete legCache[key];      // try the road again next time
        return straight(a, b);
      });
    return (legCache[key] = p);
  }

  // ------------------------------------------------------------------ one replay per map
  function create(map, container, opts = {}) {
    const esc = opts.esc || (s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    const alive = opts.alive || (() => container.isConnected);
    const onState = opts.onState || (() => {});
    const onFocus = opts.onFocus || (() => {});
    const mapEl = opts.mapEl || map.getContainer();

    map.createPane('rtRoute').style.zIndex = 430;    // above the dimmed dots, below everything else
    map.createPane('rtArrows').style.zIndex = 440;   // direction arrows, on the line
    map.createPane('rtStops').style.zIndex = 630;
    map.createPane('rtMover').style.zIndex = 660;
    ['rtRoute', 'rtArrows', 'rtStops', 'rtMover'].forEach(p => { map.getPane(p).style.pointerEvents = 'none'; });
    const svg = L.svg({ pane: 'rtRoute', padding: 0.6 });
    const group = L.layerGroup().addTo(map);
    const RT = { run: 0, skip: false, g: null, playing: false };
    let attributed = false, current = null;

    const side = document.createElement('div');
    side.className = 'rt-side';
    container.appendChild(side);
    const hud = document.createElement('div');   // trip card, lives inside the panel
    hud.className = 'rt-hud';
    const chip = document.createElement('div');  // trip(): the small card on the map
    chip.className = 'rt-chip';
    container.appendChild(chip);
    L.DomEvent.disableClickPropagation(side);
    L.DomEvent.disableScrollPropagation(side);

    // Dock the panel beside the map: the map gets narrower (or shorter on a narrow
    // screen), so the panel never hides any of it.
    let split = false;
    function dock(on) {
      if (on === split) return;
      split = on;
      if (on) {
        const cw = container.clientWidth || window.innerWidth, ch = container.clientHeight || window.innerHeight;
        const stack = cw < 520 || cw < ch * 0.9;   // narrow or upright: panel below the map
        side.classList.toggle('stack', stack);
        if (stack) {
          side.style.width = ''; side.style.height = '48%';
          mapEl.style.right = ''; mapEl.style.bottom = '48%';
        } else {
          const w = Math.round(Math.min(300, Math.max(240, cw * 0.28)));
          side.style.height = ''; side.style.width = w + 'px';
          mapEl.style.bottom = ''; mapEl.style.right = w + 'px';
        }
      } else {
        mapEl.style.right = ''; mapEl.style.bottom = '';
      }
      map.invalidateSize({ pan: false });
    }

    const check = tok => { if (tok !== RT.run || !alive()) throw CANCEL; };
    const wait = (ms, tok, skippable) => new Promise(res => {
      const t0 = Date.now();
      (function tick() {
        if (tok !== RT.run || (skippable && RT.skip) || Date.now() - t0 >= ms) return res();
        setTimeout(tick, 60);
      })();
    }).then(() => check(tok));
    // Glide the camera to [bounds]. Never closer than street level (zoom 15).
    const frame = (bounds, tok, maxZoom) => new Promise(res => {
      let done = false;
      const fin = () => { if (done) return; done = true; map.off('moveend', fin); res(); };
      map.on('moveend', fin);
      setTimeout(fin, 1600);
      map.flyToBounds(bounds, { paddingTopLeft: [50, 60], paddingBottomRight: [40, 40], maxZoom: Math.min(maxZoom || 15, 15),
                                duration: RT.skip ? 0.3 : 0.8, easeLinearity: 0.2 });
    }).then(() => check(tok));
    const avatar = (r, cls) => `<div class="rt-av ${cls || ''}" style="--c1:${r.c1};--c2:${r.c2}"><span>${esc(r.ini)}</span>` +
      (r.avatar ? `<img referrerpolicy="no-referrer" src="${esc(r.avatar)}" alt="" onload="this.classList.add('ok')" onerror="this.remove()">` : '') + '</div>';

    // -------------------------------------------------------------- map pieces
    function mover(r, at) {
      const html = `<div class="mv" style="--c1:${r.c1};--c2:${r.c2}"><span class="mv-halo"></span><span class="mv-dir"><i></i></span>` +
        `<span class="mv-face">${esc(r.ini)}${r.avatar ? `<img referrerpolicy="no-referrer" src="${esc(r.avatar)}" alt="" onload="this.classList.add('ok')" onerror="this.remove()">` : ''}</span></div>`;
      const m = L.marker(at, { pane: 'rtMover', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'mv-wrap', iconSize: [46, 46], iconAnchor: [23, 23], html }) }).addTo(RT.g);
      m._deg = 0;
      m.heading = deg => {
        const d = ((deg - m._deg) % 360 + 540) % 360 - 180;   // turn the short way round
        m._deg += d;
        const e = m.getElement(), dir = e && e.querySelector('.mv-dir');
        if (dir) dir.style.transform = `rotate(${m._deg}deg)`;
      };
      return m;
    }
    function addStop(r, s, i, n, plain) {
      if (current) current.classList.remove('cur');
      const start = i === 0 && !plain;
      const html = `<div class="st${start ? ' start' : ''} cur" style="--c1:${r.c1}">` +
        `<span class="st-ring"></span><span class="st-dot">${start ? FLAG : i + 1}</span>` +
        (plain ? '' : `<span class="st-t">${start ? 'START ' : ''}${esc(s.time || '')}</span>`) +
        `<div class="st-call"><em>${plain ? `PLACE ${i + 1} OF ${n}` : `${start ? 'DAY STARTED' : 'ARRIVED'}${s.time ? ' ' + esc(s.time) : ''}${start ? '' : ` · STOP ${i + 1} OF ${n}`}`}</em>` +
        `<b>${esc(s.customer)}</b>${s.purpose ? `<span>${esc(s.purpose)}</span>` : ''}</div></div>`;
      const m = L.marker([s.lat, s.lng], { pane: 'rtStops', interactive: false, keyboard: false, zIndexOffset: 100 + i,
        icon: L.divIcon({ className: 'st-wrap', iconSize: [30, 30], iconAnchor: [15, 15], html }) }).addTo(RT.g);
      current = m.getElement() && m.getElement().querySelector('.st');
      onFocus(s.id);
    }

    // -------------------------------------------------------------- trip card
    let H = {};
    function buildHud(r, ri, rn, legs) {
      hud.style.setProperty('--c1', r.c1); hud.style.setProperty('--c2', r.c2);
      hud.innerHTML =
        `<div class="rt-top">${avatar(r)}<div style="min-width:0"><div class="rt-k">ROUTE REPLAY · TODAY${rn > 1 ? ` · ${ri + 1}/${rn}` : ''}</div>` +
        `<div class="rt-name">${esc(r.name)}</div></div><button class="rt-skip" type="button">Skip ›</button></div>` +
        '<div class="rt-clock"><div><b class="clk">--:--</b><small class="clk-l">DAY STARTED</small></div>' +
        '<div class="rt-fld"><b class="fld">0m</b><small>IN THE FIELD</small></div></div>' +
        '<div class="rt-leg"><div class="from"></div><div class="to"></div></div>' +
        '<div class="rt-nums"><div class="rt-num"><b class="leg">0.0<small>km</small></b><small>this trip</small></div>' +
        '<div class="rt-num"><b class="tot">0.0<small>km</small></b><small>today so far</small></div>' +
        `<div class="rt-num"><b class="stop">1<small>/${r.stops.length}</small></b><small>visits</small></div></div>` +
        `<div class="rt-bar">${'<i><span></span></i>'.repeat(Math.max(1, legs))}</div><div class="rt-note"></div>`;
      const q = s => hud.querySelector(s);
      H = { from: q('.from'), to: q('.to'), leg: q('.leg'), tot: q('.tot'), stop: q('.stop'), bars: hud.querySelectorAll('.rt-bar span'),
            note: q('.rt-note'), n: r.stops.length, clk: q('.clk'), clkL: q('.clk-l'), fld: q('.fld'), t0: tmin(r.stops[0].time) };
      q('.rt-skip').onclick = () => { RT.skip = true; };
      hud.classList.add('on');
    }
    function hudLeg(a, b, note) {
      H.from.innerHTML = `<b>${esc(a.time || '--:--')}</b>${esc(a.customer)}`;
      H.to.innerHTML = a === b ? '' : `<b>${esc(b.time || '--:--')}</b>${esc(b.customer)}`;
      H.to.style.display = a === b ? 'none' : '';
      H.note.textContent = note || '';
    }
    function hudKm(legKm, totKm) {
      H.leg.innerHTML = km(legKm) + '<small>km</small>';
      H.tot.innerHTML = km(totKm) + '<small>km</small>';
    }
    // the clock: the time of day, and how long they have been in the field since the first visit
    function hudClock(m, label) {
      H.clkL.textContent = label;
      if (m == null) { H.clk.textContent = '--:--'; return; }
      H.clk.textContent = hhmm(m);
      H.fld.textContent = H.t0 == null ? '--' : dur(m - H.t0);
    }
    const hudStop = i => { H.stop.innerHTML = `${i}<small>/${H.n}</small>`; };
    const hudBar = (i, f) => { if (H.bars[i]) H.bars[i].style.width = (f * 100).toFixed(1) + '%'; };

    // -------------------------------------------------------------- people panel (right)
    let S = { rows: [], done: [] };
    function buildSide(routes) {
      const rows = routes.map((r, i) => {
        const n = r.stops.length, first = r.stops[0].time, last = r.stops[n - 1].time;
        return `<div class="sd-row" style="--c1:${r.c1};--c2:${r.c2};--i:${i}">${avatar(r, 'sm')}` +
          `<div class="sd-mid"><b>${esc(r.name)}</b><span class="sd-sub">${n} ${n === 1 ? 'customer' : 'customers'}` +
          `${first ? ' · ' + esc(first) + (n > 1 && last ? '–' + esc(last) : '') : ''}</span><div class="sd-prog"><i></i></div></div>` +
          '<div class="sd-val"><b class="sd-km">–</b><span class="sd-time">waiting</span></div></div>';
      }).join('');
      side.innerHTML = `<div class="sd-head"><span>TODAY'S FIELD ROUTES</span><em>${routes.length} ${routes.length === 1 ? 'person' : 'people'}</em>` +
        '<button class="sd-x" type="button" aria-label="Close the route replay" title="Close">×</button></div>' +
        `<div class="sd-list">${rows}</div>` +
        '<div class="sd-foot"><div><b class="sd-t-km">0</b><small>KM TOTAL</small></div><div><b class="sd-t-cu">0</b><small>CUSTOMERS</small></div>' +
        '<div><b class="sd-t-fd">0m</b><small>FIELD TIME</small></div></div>';
      S = { rows: side.querySelectorAll('.sd-row'), done: routes.map(() => null),
            tkm: side.querySelector('.sd-t-km'), tcu: side.querySelector('.sd-t-cu'), tfd: side.querySelector('.sd-t-fd') };
      side.insertBefore(hud, side.querySelector('.sd-list'));
      side.querySelector('.sd-x').onclick = () => stop();
      side.classList.add('on');
    }
    function sideTotals(live) {
      let k = 0, c = 0, f = 0;
      S.done.forEach(d => { if (d) { k += d.km; c += d.cust; f += d.field; } });
      if (live) { k += live.km; c += live.cust; f += live.field; }
      S.tkm.textContent = km(k); S.tcu.textContent = c; S.tfd.textContent = dur(f);
    }
    function sideLive(i, kmNow, cust, field, prog) {
      const row = S.rows[i]; if (!row) return;
      if (!row.classList.contains('live')) {
        row.classList.add('live');
        // keep the live row in view (inside the list only, never scrolling the page)
        const list = row.parentNode;
        const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
        if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
          list.scrollTo({ top: Math.max(0, top - 6), behavior: 'smooth' });
        }
      }
      row.querySelector('.sd-km').innerHTML = km(kmNow) + '<small>km</small>';
      row.querySelector('.sd-time').textContent = dur(field) + ' in field';
      row.querySelector('.sd-prog i').style.width = (prog * 100).toFixed(1) + '%';
      sideTotals({ km: kmNow, cust, field });
    }
    function sideDone(i, kmAll, cust, field) {
      const row = S.rows[i]; if (!row) return;
      S.done[i] = { km: kmAll, cust, field };
      row.classList.remove('live'); row.classList.add('done');
      row.querySelector('.sd-km').innerHTML = km(kmAll) + '<small>km</small>';
      row.querySelector('.sd-time').textContent = dur(field) + ' in field';
      row.querySelector('.sd-prog i').style.width = '100%';
      sideTotals(null);
    }

    // -------------------------------------------------------------- one leg, drawn and driven
    function drive(leg, r, man, ms, tok, onStep, rg) {
      const c = leg.coords, cum = [0];
      for (let i = 1; i < c.length; i++) cum.push(cum[i - 1] + hav(c[i - 1], c[i]));
      const total = cum[cum.length - 1] || 1;
      // direction arrows along the road, about every 110 px at the zoom on screen
      const every = Math.max(110 * 156543.03 * Math.cos(c[0][0] * Math.PI / 180) / Math.pow(2, map.getZoom()), total / 60);
      const arrows = [];
      for (let at = every * 0.6, ai = 1; at < total - every * 0.4; at += every) {
        while (ai < c.length - 1 && cum[ai] < at) ai++;
        const sa = c[ai - 1], sb = c[ai], sl = cum[ai] - cum[ai - 1];
        if (sl < 1) continue;
        const sf = (at - cum[ai - 1]) / sl;
        arrows.push({ d: at, p: [sa[0] + (sb[0] - sa[0]) * sf, sa[1] + (sb[1] - sa[1]) * sf], deg: bearing(sa, sb) });
      }
      let nextArrow = 0;
      const dropArrow = x => L.marker(x.p, { pane: 'rtArrows', interactive: false, keyboard: false,
        icon: L.divIcon({ className: 'ar-wrap', iconSize: [18, 18], iconAnchor: [9, 9],
          html: `<div class="ar" style="--c1:${r.c1};transform:rotate(${x.deg.toFixed(1)}deg)">${ARROW}</div>` }) }).addTo(rg);
      const opt = o => Object.assign(o, { renderer: svg, lineCap: 'round', lineJoin: 'round', interactive: false });
      // soft glow, white casing, the colour line, and light flowing along it in the direction of travel
      const halo = L.polyline([c[0]], opt({ color: r.c1, weight: 18, opacity: .22, className: 'rt-glow' })).addTo(rg);
      const casing = L.polyline([c[0]], opt({ color: '#ffffff', weight: 9, opacity: .95 })).addTo(rg);
      const line = L.polyline([c[0]], opt({ color: r.c1, weight: 5, opacity: 1 })).addTo(rg);
      const flow = L.polyline([c[0]], opt({ color: '#ffffff', weight: 2.5, opacity: .9, className: 'rt-flow' })).addTo(rg);
      return new Promise(res => {
        let t0 = null, j = 1;
        // next frame, or a timer if frames are paused (tab in the background), so the drive always ends
        const next = () => {
          let done = false;
          const go = () => { if (!done) { done = true; step(performance.now()); } };
          requestAnimationFrame(go);
          setTimeout(go, 120);
        };
        function step(now) {
          if (tok !== RT.run || !alive()) return res();
          if (t0 === null) t0 = now;
          const k = RT.skip ? 1 : Math.min(1, (now - t0) / ms);
          const e = ease(k), d = e * total;
          while (j < c.length - 1 && cum[j] < d) j++;
          const a = c[j - 1], b = c[j], seg = (cum[j] - cum[j - 1]) || 1, f = Math.max(0, Math.min(1, (d - cum[j - 1]) / seg));
          const p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
          const drawn = c.slice(0, j); drawn.push(p);
          line.setLatLngs(drawn); casing.setLatLngs(drawn); halo.setLatLngs(drawn); flow.setLatLngs(drawn);
          man.setLatLng(p);
          if (seg > 1) man.heading(bearing(a, b));
          while (nextArrow < arrows.length && arrows[nextArrow].d <= d) dropArrow(arrows[nextArrow++]);
          onStep(e);
          if (k < 1) next(); else res();
        }
        next();
      }).then(() => { check(tok); halo.setStyle({ opacity: .12 }); });
    }

    // -------------------------------------------------------------- the day of one sales person
    // Kept short: under a second per visit plus 2-4.5 s per drive.
    async function playRep(r, ri, rn, tok) {
      RT.skip = false; current = null;
      RT.g = L.layerGroup().addTo(group);       // this person's lines and pins
      const stops = r.stops, n = stops.length;
      const pts = stops.map(s => [s.lat, s.lng]);
      // ask for every leg now, one after another
      const legs = [];
      let chain = Promise.resolve();
      for (let i = 0; i < n - 1; i++) legs[i] = chain = chain.then(() => fetchLeg(pts[i], pts[i + 1]));
      const t0 = tmin(stops[0].time);
      const fieldAt = m => t0 != null && m != null ? Math.max(0, m - t0) : 0;

      buildHud(r, ri, rn, n - 1);
      hudClock(t0, 'DAY STARTED');
      const first = n > 1 ? await legs[0] : null; check(tok);
      await frame(L.latLngBounds(first ? first.coords : [pts[0]]), tok, 15);
      const man = mover(r, pts[0]);
      addStop(r, stops[0], 0, n);
      hudLeg(stops[0], stops[Math.min(1, n - 1)], n > 1 ? 'Morning start: first visit of the day' : 'Only one visit logged today');
      hudKm(0, 0); hudStop(1); hudClock(t0, 'DAY STARTED');
      sideLive(ri, 0, 1, 0, 0);
      await wait(700, tok, true);

      let tot = 0;
      for (let li = 0; li < n - 1; li++) {
        const leg = await legs[li]; check(tok);
        const a = stops[li], b = stops[li + 1], ta = tmin(a.time), tb = tmin(b.time);
        hudLeg(a, b, leg.same ? 'Next visit at the same place'
          : leg.road ? `Road route · ≈ ${km(leg.km)} km${leg.mins ? ` · about ${Math.max(1, Math.round(leg.mins))} min drive` : ''}`
          : 'No road data: straight-line estimate');
        hudKm(0, tot);
        if (!leg.same) {
          if (li > 0) await frame(L.latLngBounds(leg.coords), tok, 15);
          const ms = Math.max(2000, Math.min(4500, 1800 + leg.km * 200));
          const base = tot, timed = ta != null && tb != null && tb >= ta;
          // the clock runs from the last visit's time to the arrival time during the drive
          await drive(leg, r, man, ms, tok, e => {
            const now = timed ? ta + (tb - ta) * e : ta;
            hudKm(leg.km * e, base + leg.km * e); hudBar(li, e);
            if (timed) hudClock(now, 'ON THE WAY');
            sideLive(ri, base + leg.km * e, li + 1, fieldAt(now), (li + e) / (n - 1));
          }, RT.g);
        }
        tot += leg.km;
        hudKm(leg.km, tot); hudBar(li, 1);
        addStop(r, b, li + 1, n); hudStop(li + 2); hudClock(tb, 'ARRIVED');
        sideLive(ri, tot, li + 2, fieldAt(tb), (li + 1) / (n - 1));
        await wait(leg.same ? 600 : 800, tok, true);
      }

      // done: the whole day in view and the row on the right filled in
      RT.skip = false;
      if (current) current.classList.remove('cur');
      RT.g.removeLayer(man);
      sideDone(ri, tot, n, fieldAt(tmin(stops[n - 1].time)));
      await frame(L.latLngBounds(pts).pad(0.1), tok, 14);
      await wait(900, tok);
      fadeGroup(RT.g);                           // step back so the next person stands out
      return tot;
    }
    function fadeGroup(g, on) {
      g.eachLayer(l => {
        if (l.setStyle) {
          if (l._o == null) l._o = l.options.opacity == null ? 1 : l.options.opacity;
          l.setStyle({ opacity: on === false ? l._o : l._o * 0.5 });
        } else if (l.setOpacity) l.setOpacity(on === false ? 1 : 0.6);
      });
    }

    function credit() {
      if (attributed || !map.attributionControl) return;
      map.attributionControl.addAttribution('Routes &copy; <a href="https://project-osrm.org" target="_blank" rel="noopener">OSRM</a>'); attributed = true;
    }

    // One person's places without clock times. The reports do not say which place came first,
    // so the shortest way through them is drawn and its road distance shown as an estimate.
    async function trip(r) {
      const tok = ++RT.run;
      if (!r || !r.stops || !r.stops.length) return finish(true);
      const stops = places(r.stops), n = stops.length, pts = stops.map(s => [s.lat, s.lng]);
      group.clearLayers(); current = null; RT.skip = false;
      RT.g = L.layerGroup().addTo(group);
      container.classList.remove('rt-routes-shown');
      container.classList.add('rt-replaying');
      RT.playing = true; onState(true);
      chip.style.setProperty('--c1', r.c1); chip.style.setProperty('--c2', r.c2);
      chip.innerHTML = `${avatar(r)}<div class="ch-mid"><div class="rt-k"></div><div class="ch-km"></div><small></small><div class="rt-bar">${'<i><span></span></i>'.repeat(n - 1)}</div></div>`;
      const q = s => chip.querySelector(s), bars = chip.querySelectorAll('.rt-bar span');
      const at = i => { q('.rt-k').textContent = n > 1 ? `PLACE ${i} OF ${n}` : 'LAST WORKING DAY'; };
      const dist = v => { q('.ch-km').innerHTML = `≈ ${km(v)}<small>km</small>`; };
      at(1);
      if (n > 1) { credit(); dist(0); q('.ch-mid > small').textContent = 'estimated distance'; }
      else { q('.ch-km').textContent = '1 place'; q('.ch-mid > small').textContent = 'no distance to show'; }
      chip.classList.add('on');
      try {
        if (n === 1) {
          await frame(L.latLngBounds(pts), tok, 13);
          addStop(r, stops[0], 0, 1, true);
          await wait(3000, tok);
          return;
        }
        // one after another; once the road service fails, the rest of this trip does not wait for it
        const legs = [];
        let chain = Promise.resolve(null);
        for (let i = 0; i < n - 1; i++) legs[i] = chain = chain.then(was => was && !was.road ? straight(pts[i], pts[i + 1]) : fetchLeg(pts[i], pts[i + 1]));
        const first = await legs[0]; check(tok);
        // Many places: one view of them all and shorter drives, so a long day does not keep the others waiting.
        const many = n > 5;
        await frame(many ? L.latLngBounds(pts).pad(0.12) : L.latLngBounds(first.coords), tok, 14);
        const man = mover(r, pts[0]);
        addStop(r, stops[0], 0, n, true);
        await wait(500, tok);
        let tot = 0;
        for (let i = 0; i < n - 1; i++) {
          const leg = await legs[i]; check(tok);
          if (i > 0 && !many) await frame(L.latLngBounds(leg.coords), tok, 14);
          await drive(leg, r, man, many ? Math.max(700, 14000 / (n - 1)) : Math.max(1300, Math.min(2800, 1100 + leg.km * 60)), tok, k => {
            dist(tot + leg.km * k); if (bars[i]) bars[i].style.width = (k * 100).toFixed(1) + '%';
          }, RT.g);
          tot += leg.km; dist(tot);
          addStop(r, stops[i + 1], i + 1, n, true); at(i + 2);
          await wait(many ? 250 : 600, tok);
        }
        if (current) current.classList.remove('cur');
        RT.g.removeLayer(man);
        q('.rt-k').textContent = `${n} PLACES VISITED`;
        await frame(L.latLngBounds(pts).pad(0.15), tok, 14);
        await wait(2500, tok);
      } catch (e) {
        if (e !== CANCEL) console.warn('Trip stopped:', e);
      } finally {
        if (tok === RT.run) finish(false);
      }
    }

    async function play(routes) {
      const tok = ++RT.run;
      routes = (routes || []).filter(r => r && r.stops && r.stops.length);
      if (!routes.length) return;
      credit();
      chip.classList.remove('on');
      group.clearLayers();
      side.classList.remove('final');
      container.classList.remove('rt-routes-shown');
      container.classList.add('rt-replaying');
      RT.playing = true; onState(true);
      buildSide(routes);
      dock(true);
      try {
        for (let i = 0; i < routes.length; i++) await playRep(routes[i], i, routes.length, tok);
        // everyone's day together, totals highlighted
        hud.classList.remove('on');
        side.classList.add('final');
        group.eachLayer(g => fadeGroup(g, false));   // every route back in full colour
        if (routes.length > 1) {
          const all = [];
          routes.forEach(r => r.stops.forEach(s => all.push([s.lat, s.lng])));
          await frame(L.latLngBounds(all).pad(0.1), tok, 13);
        }
        await wait(1200, tok);
      } catch (e) {
        if (e !== CANCEL) console.warn('Route replay stopped:', e);
      } finally {
        if (tok === RT.run) finish(false);
      }
    }

    // The routes and the people panel stay on the map after the replay; stop() clears them.
    function finish(clear) {
      hud.classList.remove('on');
      container.classList.remove('rt-replaying');
      // while the routes stay up, the ordinary visit pins stay soft behind them
      container.classList.toggle('rt-routes-shown', !clear);
      if (clear) { group.clearLayers(); side.classList.remove('on', 'final'); chip.classList.remove('on'); dock(false); }
      if (current) current.classList.remove('cur');
      onFocus('');
      if (RT.playing) { RT.playing = false; onState(false); }
    }
    function stop() { RT.run++; finish(true); }

    return { play, trip, stop, get playing() { return RT.playing; } };
  }

  return { create, places };
})();

if (typeof window !== 'undefined') window.RouteReplay = RouteReplay;
