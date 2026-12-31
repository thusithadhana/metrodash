/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - field sales visit map
 *
 * Pins every visit from the visit logs (VisitStore, sales-feed.js) that has a
 * GPS position on a Leaflet map of Sri Lanka (OpenStreetMap tiles).
 *  - Pins drop in one after another; a visit that arrives while the screen is
 *    open lands with a bigger bounce and a ripple. Today's pins pulse.
 *  - Pointing at a pin (or tapping it) opens a card with the customer, who
 *    went, the purpose, product, notes, place, time, review status and the
 *    visit photo. Clicking the photo opens it full size.
 * The map lives inside the .lk-card that App keeps across data refreshes, so
 * updates only add/remove pins and never reset the user's zoom.
 */

const FieldMap = (() => {
  const { esc, icon, initials, colomboTime } = UI;
  const SL_CENTER = [7.85, 80.7];
  const SL_BOUNDS = [[5.6, 79.2], [10.1, 82.2]];

  let map = null, hostEl = null, layer = null, dotRenderer = null;
  const markers = new Map(); // visitId -> { marker, sig }
  let filter = null;          // 'today' | 'month'; null until the first data decides
  let userPicked = false;
  let fitted = false;
  let firstDrawDone = false;
  let pinned = null;          // marker opened by a click/tap stays open
  let closeT = null;
  // Today's route replay (route-replay.js): plays once each time the map is shown on "Today".
  let replay = null, replayed = false, replayT = null;

  const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const hasGps = v => Number.isFinite(v.latitude) && Number.isFinite(v.longitude) && Math.abs(v.latitude) > 0.01;
  const GRADS = [['#338ced', '#22c3e6'], ['#9887ef', '#338ced'], ['#00a888', '#22c3e6'], ['#e24d8b', '#9887ef'], ['#e76624', '#d28e05'], ['#0aac23', '#00a888'], ['#eb6263', '#e24d8b'], ['#d28e05', '#e76624']];
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

  // ------------------------------------------------------------ mount
  function mount(root) {
    const el = root.querySelector('.lk-map-el:not(.em-map-el)');
    if (!el) return;
    if (el === hostEl && map) { update(); return; }   // card kept by App: just refresh
    // Stop any zoom/fly animation first, or Leaflet errors when it ends on a removed map.
    clearTimeout(replayT);
    if (replay) { replay.stop(); replay = null; }
    replayed = false;
    if (map) {
      try {
        map.stop();
        if (map._animatingZoom) map._onZoomTransitionEnd(); // finish now; Leaflet's late timer then does nothing
        map.off(); map.remove();
      } catch (_e) { }
    }
    map = null; markers.clear(); fitted = false; firstDrawDone = false; pinned = null; shownId = null; overId = null; overDock = false;
    hostEl = el;
    const card = el.closest('.lk-card');
    card.querySelectorAll('[data-lk-filter]').forEach(b => b.addEventListener('click', () => {
      filter = b.dataset.lkFilter; userPicked = true; fitted = false; update();
    }));

    if (!window.L) {
      el.innerHTML = `<div class="lk-nomap">${icon('alert')}<span>The map could not load (no internet access to the map service). Visit details are still listed in Live activity.</span></div>`;
      update();
      return;
    }
    map = base(el);
    layer = L.layerGroup().addTo(map);
    dotRenderer = L.canvas({ padding: 0.3, tolerance: 6 });
    map.on('click', () => hideCard(true));   // tap on empty map closes the details
    if (window.RouteReplay) replay = RouteReplay.create(map, el.closest('.lk-map'), { mapEl: el, esc, alive: () => !!hostEl && hostEl.isConnected });
    // The card animates open; let Leaflet measure once it has its size.
    setTimeout(() => map && map.invalidateSize(), 400);
    setTimeout(() => map && map.invalidateSize(), 1300);
    update();
  }

  // An empty map of Sri Lanka; the field service engineers' map (engineer-map.js) uses it too.
  function base(el) {
    const map = L.map(el, { center: SL_CENTER, zoom: 7, minZoom: 7, maxZoom: 18, maxBounds: [[4.6, 78.4], [11.0, 83.0]], maxBoundsViscosity: 1, zoomControl: true, scrollWheelZoom: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(map);
    // Sri Lanka only: everything outside a line drawn in the sea around the island
    // (Delft and Mannar included, clear of India across the Palk Strait) is painted
    // in the map's own sea colour, so India never shows.
    map.createPane('mask');
    map.getPane('mask').style.zIndex = 250;            // above tiles, below pins
    map.getPane('mask').style.pointerEvents = 'none';
    const SL_SEA_LINE = [
      [9.95, 79.95], [9.98, 80.35], [9.95, 80.6], [9.2, 81.15], [8.5, 81.55], [7.7, 82.0],
      [6.9, 82.15], [6.1, 81.85], [5.7, 81.0], [5.7, 80.2], [6.1, 79.75], [7.0, 79.6],
      [8.0, 79.5], [8.8, 79.5], [9.0, 79.6], [9.3, 79.75], [9.45, 79.55], [9.7, 79.6]
    ];
    L.polygon([[[-40, 30], [45, 30], [45, 140], [-40, 140]], SL_SEA_LINE], {
      pane: 'mask', stroke: false, fillColor: '#aad3df', fillOpacity: 1, interactive: false
    }).addTo(map);
    map.fitBounds(SL_BOUNDS);
    return map;
  }

  // ------------------------------------------------------------ data -> pins
  function update() {
    if (!hostEl) return;
    const card = hostEl.closest('.lk-card');
    const store = DashboardData.salesVisits;
    const all = (store && store.visits) || [];
    const loaded = !!store;
    const today = todayStr();
    const month = today.slice(0, 7);
    const monthVisits = all.filter(v => String(v.date || '').startsWith(month));
    const todays = monthVisits.filter(v => v.date === today);
    if (!filter && loaded) filter = todays.some(hasGps) ? 'today' : 'month';
    const shown = (filter === 'today' ? todays : monthVisits).filter(hasGps);

    // numbers and controls in the left panel
    const set = (k, v) => { const n = card.querySelector(`[data-lk-stat="${k}"]`); if (n) n.textContent = loaded ? v : '–'; };
    set('today', todays.filter(hasGps).length);
    set('month', monthVisits.filter(hasGps).length);
    set('reps', new Set(shown.map(v => v.repId)).size);
    set('nogps', (filter === 'today' ? todays : monthVisits).filter(v => !hasGps(v)).length);
    card.querySelectorAll('[data-lk-filter]').forEach(b => b.classList.toggle('on', b.dataset.lkFilter === (filter || 'today')));
    const status = card.querySelector('[data-lk-status]');
    if (status) {
      status.classList.toggle('done', loaded);
      const t = status.querySelector('[data-lk-status-text]');
      if (t) t.textContent = !loaded ? 'Loading visit locations from the sales app…'
        : shown.length ? `${shown.length} visit${shown.length > 1 ? 's' : ''} on the map · point at a pin for details`
          : filter === 'today' ? 'No visits with a GPS position yet today' : 'No visits with a GPS position this month';
    }
    const badge = card.querySelector('[data-lk-badge]');
    if (badge) badge.textContent = loaded ? `${shown.length} ${filter === 'today' ? 'today' : 'this month'}` : 'Live visits';

    if (!map || !layer) return;

    // remove pins that no longer apply
    const keep = new Set(shown.map(v => v.id));
    if (shownId && !keep.has(shownId)) hideCard(true);
    markers.forEach((m, id) => { if (!keep.has(id)) { layer.removeLayer(m.marker); markers.delete(id); } });

    // spread pins that share a spot so each can be pointed at
    const spots = new Map();
    const pos = v => {
      const k = `${v.latitude.toFixed(4)},${v.longitude.toFixed(4)}`;
      const n = spots.get(k) || 0; spots.set(k, n + 1);
      if (!n) return [v.latitude, v.longitude];
      const a = n * 2.4, r = 0.00018 * Math.sqrt(n);
      return [v.latitude + r * Math.cos(a), v.longitude + r * Math.sin(a)];
    };

    // oldest first, so the newest pin lands last and sits on top
    const ordered = [...shown].sort((a, b) => String(a.loggedAt).localeCompare(String(b.loggedAt)));
    let added = 0;
    ordered.forEach((v, i) => {
      const p = pos(v);
      const sig = `${v.status}|${v.thumbnailUrl}|${v.notes}|${v.customer}|${v.date === today}`;
      const have = markers.get(v.id);
      if (have && have.sig === sig) { have.marker.setLatLng(p); return; }
      if (have) { layer.removeLayer(have.marker); markers.delete(v.id); }
      const isToday = v.date === today;
      let marker;
      if (isToday) {
        // Today's visits: full photo pins that drop in one after another.
        const fresh = firstDrawDone && !have;
        const delay = fresh ? 0 : Math.min(added, 40) * 70;
        added++;
        marker = L.marker(p, { icon: pinIcon(v, true, fresh, delay), keyboard: true, title: v.customer || 'Visit', zIndexOffset: 1000 + i });
      } else {
        // Earlier visits this month (hundreds): light dots drawn on one canvas,
        // so "This month" stays smooth. Same hover/tap details as the pins.
        const fill = v.status === 'approved' ? '#0aac23' : '#fbb315';
        marker = L.circleMarker(p, { renderer: dotRenderer, radius: 6, weight: 2, color: '#ffffff', fillColor: fill, fillOpacity: 0.92, bubblingMouseEvents: false });
      }
      wire(marker, v.id);
      marker.addTo(layer);
      markers.set(v.id, { marker, sig, visit: v, z: 1000 + i });
      if (v.id === shownId) setSel(v.id, true);
    });

    if (!fitted && shown.length) {
      const b = L.latLngBounds(shown.map(v => [v.latitude, v.longitude]));
      map.flyToBounds(b.pad(0.25), { maxZoom: 13, duration: 1.2 });
      fitted = true;
    } else if (!fitted && loaded) {
      map.flyToBounds(SL_BOUNDS, { duration: 0.8 });
      fitted = true;
    }
    if (loaded) firstDrawDone = true;

    // Today's routes, person by person, after the pins have landed. A data refresh does
    // not restart it; switching to "This month" stops it.
    if (replay && loaded) {
      if (filter === 'today' && !replayed && replayOn()) {
        const routes = buildRoutes(shown);
        if (routes.length) {
          replayed = true;
          replayT = setTimeout(() => { if (replay && filter === 'today' && replayOn() && hostEl && hostEl.isConnected) replay.play(routes); }, 2600);
        }
      } else if (filter !== 'today' && replayed) {
        clearTimeout(replayT); replay.stop(); replayed = false;
      }
    }
  }

  // Each sales person's visits today with a GPS position, in the order they were logged;
  // the person who started first plays first.
  function buildRoutes(visits) {
    const byRep = new Map();
    visits.forEach(v => {
      const k = v.repId || v.repName || '?';
      if (!byRep.has(k)) byRep.set(k, []);
      byRep.get(k).push(v);
    });
    const at = v => { const t = Date.parse(v.loggedAt); return Number.isFinite(t) ? t : Infinity; };
    return [...byRep.values()]
      .map(vs => vs.sort((a, b) => at(a) - at(b)))
      .sort((a, b) => at(a[0]) - at(b[0]))
      .map(vs => {
        const v0 = vs[0];
        const [c1, c2] = GRADS[hash(v0.repId || v0.repName) % GRADS.length];
        return {
          name: v0.repName || 'Sales person', ini: initials(v0.repName || '?'), c1, c2,
          avatar: UI.repFace(v0.repName || '', v0.repAvatarUrl),
          stops: vs.map(v => ({
            id: v.id, lat: v.latitude, lng: v.longitude,
            time: Number.isFinite(at(v)) ? colomboTime(at(v)) : null,
            customer: v.customer || 'Visit', purpose: v.visitType || null
          }))
        };
      });
  }

  // ------------------------------------------------------------ pin look
  function pinIcon(v, isToday, fresh, delay) {
    const [c1, c2] = GRADS[hash(v.repId || v.repName) % GRADS.length];
    const src = v.photo !== undefined ? v.photo : UI.repFace(v.repName || '', v.repAvatarUrl);
    const face = `<span class="vp-ini">${esc(initials(v.repName))}</span>` +
      (src ? `<img src="${esc(src)}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.remove()">` : '');
    return L.divIcon({
      className: 'vp-wrap',
      iconSize: [40, 52], iconAnchor: [20, 50], popupAnchor: [0, -46],
      html: `<div class="vp vp-${v.status === 'approved' ? 'approved' : 'pending'}${isToday ? ' vp-today' : ''}${fresh ? ' vp-fresh' : ''}" style="--d:${delay}ms;--c1:${c1};--c2:${c2}">
        <span class="vp-shadow"></span><span class="vp-pulse"></span>
        <span class="vp-pin"><span class="vp-face">${face}</span></span>
        ${v.thumbnailUrl ? `<span class="vp-cam">${camSvg}</span>` : ''}
      </div>`
    });
  }
  const camSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3L7.17 5H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2h-3.17L15 3H9zm3 15a5 5 0 110-10 5 5 0 010 10zm0-2a3 3 0 100-6 3 3 0 000 6z"/></svg>';

  // ------------------------------------------------------------ hover / tap
  // Details show in a fixed panel on the side of the map away from the pin.
  // The map never pans and pins never change size, so nothing on screen shifts
  // while someone points at or taps a visit.
  let dock = null, shownId = null, overDock = false, overId = null;
  const frameEl = () => hostEl && hostEl.closest('.lk-map');

  function ensureDock() {
    const frame = frameEl();
    dock = frame.querySelector('.vd-dock');
    if (dock) return;
    dock = document.createElement('div');
    dock.className = 'vd-dock';
    dock.setAttribute('role', 'dialog');
    dock.setAttribute('aria-label', 'Visit details');
    frame.appendChild(dock);
    dock.addEventListener('mouseenter', () => { overDock = true; clearTimeout(closeT); });
    dock.addEventListener('mouseleave', () => { overDock = false; scheduleClose(350); });
    dock.addEventListener('click', e => {
      const photo = e.target.closest('[data-full]');
      if (photo) { openPhoto(photo.dataset.full, photo.dataset.caption); return; }
      if (e.target.closest('.vd-close')) hideCard(true);
    });
  }

  // Selected visit: a ring/colour change only, never a size change.
  function setSel(id, on) {
    const m = id && markers.get(id);
    if (!m) return;
    if (m.marker.setStyle) m.marker.setStyle(on ? { color: '#257de0', weight: 3 } : { color: '#ffffff', weight: 2 });
    else {
      const el = m.marker.getElement();
      if (el) el.classList.toggle('is-sel', on);
      m.marker.setZIndexOffset(on ? 9000 : m.z);
    }
  }

  function showCard(id, pin) {
    const m = markers.get(id);
    if (!m || !map) return;
    ensureDock();
    if (shownId !== id) {
      setSel(shownId, false);
      dock.innerHTML = `<button class="vd-close" aria-label="Close details">×</button>${detailHtml(m.visit)}`;
      // Keep the panel on the side it is already on, unless the new pin sits under it.
      const pt = map.latLngToContainerPoint(m.marker.getLatLng());
      const w = hostEl.clientWidth;
      const wasOpen = dock.classList.contains('show');
      const onLeft = dock.classList.contains('left');
      const underPanel = onLeft ? pt.x < 340 : pt.x > w - 340;
      if (!wasOpen || underPanel) { dock.classList.toggle('left', pt.x > w / 2); }
      shownId = id;
      setSel(id, true);
    }
    if (pin) pinned = id;
    dock.classList.add('show');
    frameEl().classList.add('has-card');
    // someone using the map: keep the slideshow on this page a while
    if (window.App && App.hold) App.hold(45000);
  }

  function hideCard(force) {
    clearTimeout(closeT);
    if (!force && pinned) return;
    pinned = null;
    setSel(shownId, false);
    shownId = null;
    if (dock) dock.classList.remove('show');
    const f = frameEl(); if (f) f.classList.remove('has-card');
  }

  function scheduleClose(ms) {
    clearTimeout(closeT);
    closeT = setTimeout(() => { if (!pinned && !overDock && !overId) hideCard(false); }, ms);
  }

  function wire(marker, id) {
    marker.on('mouseover', () => {
      overId = id;
      clearTimeout(closeT);
      if (pinned && pinned !== id) return;   // a tapped visit stays until closed
      showCard(id, false);
    });
    marker.on('mouseout', () => { if (overId === id) overId = null; scheduleClose(400); });
    marker.on('click', () => showCard(id, true));
  }

  function detailHtml(v) {
    const thumb = window.VisitStore ? VisitStore.photoSrc(v.thumbnailUrl) : null;
    const full = window.VisitStore ? VisitStore.photoSrc(v.imageUrl) : null;
    const when = Date.parse(v.loggedAt);
    const dateTxt = v.date ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(Date.parse(v.date + 'T00:00:00Z')) : '';
    const row = (ic, label, val) => val ? `<div class="vd-row"><span class="vd-ic">${icon(ic)}</span><div><span class="vd-k">${label}</span><span class="vd-v">${esc(val)}</span></div></div>` : '';
    const product = [v.product, v.brand].filter(Boolean).join(' · ');
    const caption = `${v.customer || 'Visit'} · ${v.repName || ''} · ${dateTxt}`;
    return `<div class="vd">
      ${thumb
        ? `<button class="vd-photo" ${full ? `data-full="${esc(full)}" data-caption="${esc(caption)}"` : ''} aria-label="Open the visit photo">
             <img src="${esc(thumb)}" alt="Photo taken at ${esc(v.customer || 'the visit')}" onload="this.parentNode.classList.add('ok')" onerror="this.parentNode.classList.add('err')">
             <span class="vd-photo-cap">${esc(v.customer || 'Visit photo')}</span>${full ? `<span class="vd-zoom">${icon('expand')}</span>` : ''}
           </button>`
        : `<div class="vd-photo vd-nophoto">${icon('box')}<span>No photo for this visit</span></div>`}
      <div class="vd-body">
        <div class="vd-head">
          <div class="vd-cust">${esc(v.customer || 'Customer not named')}</div>
          <span class="vd-status ${v.status === 'approved' ? 'ok' : 'wait'}">${v.status === 'approved' ? 'Approved' : 'Awaiting review'}</span>
        </div>
        <div class="vd-who"><b>${esc(v.repName || '')}</b> · ${esc(dateTxt)}${Number.isFinite(when) ? ` · ${colomboTime(when)}` : ''}</div>
        ${row('target', 'Purpose of visit', v.visitType)}
        ${row('box', 'Product', product)}
        ${row('invoice', 'What was done', v.notes)}
        ${row('visit', 'Place', v.location)}
      </div>
    </div>`;
  }

  // ------------------------------------------------------------ full photo
  function openPhoto(src, caption) {
    let box = document.getElementById('vdLightbox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'vdLightbox';
      box.className = 'vd-lightbox';
      box.setAttribute('role', 'dialog');
      box.innerHTML = '<figure><img alt=""><figcaption></figcaption></figure><button class="vd-lb-close" aria-label="Close photo">×</button>';
      box.addEventListener('click', () => box.classList.remove('show'));
      document.addEventListener('keydown', e => { if (e.key === 'Escape') box.classList.remove('show'); });
      document.body.appendChild(box);
    }
    const img = box.querySelector('img');
    box.classList.add('loading');
    img.onload = () => box.classList.remove('loading');
    img.onerror = () => { box.classList.remove('loading'); box.querySelector('figcaption').textContent = 'The photo is no longer available.'; };
    img.src = src;
    img.alt = caption || 'Visit photo';
    box.querySelector('figcaption').textContent = caption || '';
    requestAnimationFrame(() => box.classList.add('show'));
    if (window.App && App.hold) App.hold(60000);
  }

  // ------------------------------------------------------------ from Live activity
  function focus(visitId) {
    const m = markers.get(visitId);
    if (!map || !m) return false;
    hostEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    map.flyTo(m.marker.getLatLng(), Math.max(map.getZoom(), 15), { duration: 1 });
    map.once('moveend', () => showCard(visitId, true));
    return true;
  }

  // A pin card or the full photo is open: App holds refreshes and the slideshow.
  function busy() {
    const lb = document.getElementById('vdLightbox');
    if (lb && lb.classList.contains('show')) return true;
    if (!map || !hostEl || !hostEl.isConnected) return false;
    // today's route replay is playing: the slideshow waits until it has finished
    if (replay && replay.playing) return true;
    return !!(dock && dock.isConnected && dock.classList.contains('show'));
  }

  // Settings > Route replay (App.prefs.routeReplay). Off stops one that is playing and
  // clears the routes; on plays today's routes again the next time the map updates.
  function replayOn() { return !(window.App && App.prefs && App.prefs.routeReplay === false); }
  function setReplay(on) {
    clearTimeout(replayT);
    if (!on) { if (replay) replay.stop(); replayed = false; }
    else if (map) update();
  }

  const colours = who => GRADS[hash(who) % GRADS.length];
  return { mount, update, focus, busy, setReplay, base, pinIcon, colours };
})();

if (typeof window !== 'undefined') window.FieldMap = FieldMap;
