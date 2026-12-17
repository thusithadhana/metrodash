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

  let map = null, hostEl = null, layer = null;
  const markers = new Map(); // visitId -> { marker, sig }
  let filter = null;          // 'today' | 'month'; null until the first data decides
  let userPicked = false;
  let fitted = false;
  let firstDrawDone = false;
  let pinned = null;          // marker opened by a click/tap stays open
  let closeT = null;

  const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const hasGps = v => Number.isFinite(v.latitude) && Number.isFinite(v.longitude) && Math.abs(v.latitude) > 0.01;
  const GRADS = [['#338ced', '#22c3e6'], ['#9887ef', '#338ced'], ['#00a888', '#22c3e6'], ['#e24d8b', '#9887ef'], ['#e76624', '#d28e05'], ['#0aac23', '#00a888'], ['#eb6263', '#e24d8b'], ['#d28e05', '#e76624']];
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

  // ------------------------------------------------------------ mount
  function mount(root) {
    const el = root.querySelector('.lk-map-el');
    if (!el) return;
    if (el === hostEl && map) { update(); return; }   // card kept by App: just refresh
    if (map) { try { map.remove(); } catch (_e) { } }
    map = null; markers.clear(); fitted = false; firstDrawDone = false; pinned = null;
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
    map = L.map(el, { center: SL_CENTER, zoom: 7, minZoom: 6, maxZoom: 18, maxBounds: [[-2, 72], [18, 90]], zoomControl: true, scrollWheelZoom: true, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
    }).addTo(map);
    map.fitBounds(SL_BOUNDS);
    layer = L.layerGroup().addTo(map);
    map.on('click', () => { pinned = null; });
    map.on('movestart', () => { moving = true; });
    map.on('moveend', () => {
      moving = false;
      // after the pan: close a hover-opened card only if the pointer is on neither the pin nor the card
      markers.forEach(m => { if (m.marker.isPopupOpen() && pinned !== m.marker) scheduleClose(m.marker, 900); });
    });
    // The card animates open; let Leaflet measure once it has its size.
    setTimeout(() => map && map.invalidateSize(), 400);
    setTimeout(() => map && map.invalidateSize(), 1300);
    update();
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
    markers.forEach((m, id) => { if (!keep.has(id)) { layer.removeLayer(m.marker); markers.delete(id); if (pinned === m.marker) pinned = null; } });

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
      const fresh = firstDrawDone && !have;
      const delay = fresh ? 0 : Math.min(added, 40) * 70;
      added++;
      const marker = L.marker(p, { icon: pinIcon(v, v.date === today, fresh, delay), riseOnHover: true, keyboard: true, title: v.customer || 'Visit', zIndexOffset: i });
      marker.bindPopup(() => detailHtml(v), { className: 'vd-popup', maxWidth: 330, minWidth: 270, autoPanPadding: [24, 24], closeButton: true });
      wire(marker);
      marker.addTo(layer);
      markers.set(v.id, { marker, sig, visit: v });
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
  }

  // ------------------------------------------------------------ pin look
  function pinIcon(v, isToday, fresh, delay) {
    const [c1, c2] = GRADS[hash(v.repId || v.repName) % GRADS.length];
    const src = v.repAvatarUrl && window.SalesFeedAPI ? SalesFeedAPI.avatarSrc(v.repAvatarUrl) : null;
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
  // Opening a card can pan the map to make room, which slides the pin out from
  // under the pointer; leaving is only judged once the map has stopped moving.
  let overMarker = null, moving = false;
  function scheduleClose(marker, ms) {
    clearTimeout(closeT);
    closeT = setTimeout(() => {
      if (moving || pinned === marker || overPopup || overMarker === marker) return;
      marker.closePopup();
    }, ms);
  }
  function wire(marker) {
    marker.on('mouseover', () => {
      overMarker = marker;
      clearTimeout(closeT);
      if (pinned && pinned !== marker) return;
      if (!marker.isPopupOpen()) marker.openPopup();
    });
    marker.on('mouseout', () => {
      if (overMarker === marker) overMarker = null;
      if (pinned === marker || moving) return;
      scheduleClose(marker, 350);
    });
    marker.on('click', () => { pinned = marker; marker.openPopup(); });
    marker.on('popupopen', e => {
      const node = e.popup.getElement();
      if (!node) return;
      hostEl.closest('.lk-map').classList.add('has-card');
      node.addEventListener('mouseenter', () => { overPopup = true; clearTimeout(closeT); });
      node.addEventListener('mouseleave', () => { overPopup = false; if (pinned !== marker) scheduleClose(marker, 300); });
      node.querySelectorAll('[data-full]').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); openPhoto(b.dataset.full, b.dataset.caption); }));
      // someone using the map: keep the slideshow on this page a while
      if (window.App && App.hold) App.hold(45000);
    });
    marker.on('popupclose', () => {
      overPopup = false; if (pinned === marker) pinned = null;
      if (hostEl) hostEl.closest('.lk-map').classList.remove('has-card');
    });
  }
  let overPopup = false;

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
    map.once('moveend', () => { pinned = m.marker; m.marker.openPopup(); });
    return true;
  }

  return { mount, update, focus };
})();

if (typeof window !== 'undefined') window.FieldMap = FieldMap;
