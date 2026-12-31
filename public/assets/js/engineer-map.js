/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - field service engineers map
 *
 * Two maps, IPSS (with the branches) and AIOS with DCP. Each shows one engineer after another: the jobs closed on that engineer's own last
 * working day, listed beside the map and pinned where the machines are; their photo
 * then drives from place to place (RouteReplay.trip) with the estimated distance. A long
 * job list glides slowly to its end before the next engineer comes. Clicking a
 * pin shows its engineer for a minute. The card is kept by App across data
 * refreshes, like the field sales map, so this file fills in its numbers.
 */

const EngineerMap = (() => {
  // One map per department group (data-em-group), each with its own tour.
  const maps = new Map();
  let resting = false;
  function mount(root, engineers) {
    maps.forEach(m => m.check());
    root.querySelectorAll('.em-map-el').forEach(el => {
      const id = el.dataset.emGroup;
      if (!maps.has(id)) maps.set(id, create());
      maps.get(id).mount(el, engineers && engineers.maps.find(g => g.id === id));
    });
  }
  // rest(true): the trips on show finish and no new one starts, so the slideshow can move on. Says whether one is still going.
  function rest(on) {
    if (on && [...maps.values()].some(m => !m.enough())) return true; // a few people on each map first
    if (on !== resting) { resting = on; if (!on) maps.forEach(m => m.wake()); }
    return [...maps.values()].some(m => m.busy());
  }

  function create() {
  const { esc, avatar, loadAvatars, staffPhotoUrl } = UI;
  const TOUR_MS = 10000, READ_MS = 4000, GLIDE = 40; // px a second
  const ROUND = 3;            // people shown on this map before the slideshow may move on

  let host = null, map = null, layer = null, dots = null, data = null, sig = '';
  let at = 0;                 // kept while other pages are on, so each round shows new people
  let timer = null, frame = 0;
  let replay = null, tripT = null, turns = 0, asleep = false, shown = 0;

  const alive = () => !!host && host.isConnected;
  const card = () => host.closest('.lk-card');
  const tour = () => (data ? data.days.filter(g => g.onMap > 0) : []);

  function check() { if (!alive()) stop(); }
  function mount(el, group) {
    data = group || data;
    if (el !== host) {
      stop();
      if (map) { try { map.stop(); map.off(); map.remove(); } catch (_e) { } }
      map = null; host = el; sig = ''; shown = 0;
      if (window.L) {
        map = FieldMap.base(el);
        replay = window.RouteReplay ? RouteReplay.create(map, el.closest('.lk-map'), { mapEl: el, esc, alive }) : null;
        layer = L.layerGroup().addTo(map);
        dots = L.canvas({ padding: 0.3, tolerance: 6 });
        [400, 1300].forEach(ms => setTimeout(() => { if (map && alive()) map.invalidateSize(); }, ms));
      } else el.innerHTML = '<div class="lk-nomap"><span>The map could not load (no internet access to the map service).</span></div>';
    }
    const now = JSON.stringify(data && data.days);
    if (now !== sig) { sig = now; show(TOUR_MS); }
  }

  function stop() { clearTimeout(timer); clearTimeout(tripT); cancelAnimationFrame(frame); if (replay) replay.stop(); }

  const busy = () => alive() && !!replay && replay.playing;
  const enough = () => !alive() || shown >= Math.min(ROUND, tour().length) || tour().length < 2;
  function wake() { if (asleep && alive()) show(TOUR_MS); }

  function route(g) {
    const [c1, c2] = FieldMap.colours(g.raw);
    return { name: g.name, ini: UI.initials(g.name), c1, c2, avatar: staffPhotoUrl(g),
      stops: g.jobs.filter(j => j.latitude != null).map(j => ({ id: j.id, lat: j.latitude, lng: j.longitude, customer: j.jobType || 'Job', purpose: j.model })) };
  }

  function show(stayMs) {
    stop(); asleep = false;
    if (!alive() || !data) return;
    const set = (k, v) => { const n = card().querySelector(`[data-em-stat="${k}"]`); if (n) n.textContent = v; };
    set('people', data.people); set('jobs', data.jobs); set('map', data.onMap);
    const off = data.days.filter(d => !d.onMap).map(d => d.name), no = card().querySelector('[data-em-noplace]');
    if (no) no.textContent = off.length ? `No map location: ${off.join(', ')}. ` : '';
    const list = tour(), g = list.length ? list[at % list.length] : data.days[0];
    if (!g) return;
    drawPins(g);
    const box = card().querySelector('[data-em-card]');
    box.innerHTML = `<div class="em-head">${avatar(g, 54)}<div><div class="em-name">${esc(g.name)}</div>
        <div class="em-sub">${esc(g.department)} · ${esc(g.dayText)} · ${g.jobs.length} ${g.jobs.length === 1 ? 'job' : 'jobs'} closed</div></div></div>
      <div class="em-jobs">${g.jobs.map(j => `<div class="em-job${j.latitude == null ? ' off' : ''}"><i></i><div><b>${esc([j.jobType, j.model].filter(Boolean).join(' · ') || 'Job')}</b>
        <span>Called ${esc(Analytics.dayText(j.callDate) || '-')}, closed ${esc(Analytics.dayText(j.day))}${j.latitude == null ? ' · no map location' : ''}</span></div>
        <em>${j.taken == null ? '' : j.taken === 0 ? 'same day' : `${j.taken} day${j.taken === 1 ? '' : 's'}`}</em></div>`).join('')}</div>`;
    loadAvatars(box);
    const badge = card().querySelector('[data-em-badge]');
    if (badge) badge.textContent = list.length ? `${at % list.length + 1} of ${list.length} technicians` : 'No map locations';

    const jobs = box.querySelector('.em-jobs');
    const room = jobs.scrollHeight - jobs.clientHeight;
    let wait = stayMs;
    if (room > 4) {
      wait = Math.max(stayMs, READ_MS * 2 + room / GLIDE * 1000);
      const t0 = performance.now() + READ_MS;
      const step = t => {
        if (!jobs.isConnected) return;
        jobs.scrollTop = Math.max(0, (t - t0) / 1000 * GLIDE);
        if ((t - t0) / 1000 * GLIDE < room) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }
    const turn = ++turns;
    const go = replay && g.onMap ? new Promise(ok => { tripT = setTimeout(() => { if (resting) ok(); else replay.trip(route(g)).then(ok); }, 1500); }) : null;
    if (list.length > 1) timer = setTimeout(async () => {
      if (go) await go;
      if (turn !== turns) return;
      shown++;
      at = (at + 1) % list.length;   // now, as the slideshow may move on before the next one shows
      timer = setTimeout(() => { if (resting) asleep = true; else show(TOUR_MS); }, 700);
    }, wait);
  }

  function drawPins(g) {
    if (!map) return;
    layer.clearLayers();
    const spots = new Map(), mine = [];
    data.days.forEach(d => d.jobs.filter(j => j.latitude != null).forEach((j, i) => {
      // machines at one place are spread a little, so each pin can be seen
      const k = `${j.latitude},${j.longitude}`, n = spots.get(k) || 0; spots.set(k, n + 1);
      const p = [j.latitude + 0.002 * Math.sqrt(n) * Math.cos(n * 2.4), j.longitude + 0.002 * Math.sqrt(n) * Math.sin(n * 2.4)];
      const on = d === g;
      if (on) mine.push(p);
      const m = on
        ? L.marker(p, { icon: FieldMap.pinIcon({ repId: d.raw, repName: d.name, photo: staffPhotoUrl(d), status: 'approved' }, true, false, i * 90), zIndexOffset: 1000 + i })
        : L.circleMarker(p, { renderer: dots, radius: 6, weight: 2, color: '#ffffff', fillColor: '#338ced', fillOpacity: 0.85, bubblingMouseEvents: false });
      m.bindTooltip(`<b>${esc(d.name)}</b><br>${esc([j.jobType, j.model].filter(Boolean).join(' · '))}`, { direction: 'top', offset: on ? [0, -46] : [0, -6] });
      m.on('click', () => {
        at = Math.max(0, tour().indexOf(d));
        if (window.App && App.hold) App.hold(60000);
        show(60000);
      });
      m.addTo(layer);
    }));
    if (mine.length) map.flyToBounds(L.latLngBounds(mine).pad(0.35), { maxZoom: 12, duration: 1.2 });
  }

  return { mount, check, busy, wake, enough };
  }

  return { mount, rest };
})();

if (typeof window !== 'undefined') window.EngineerMap = EngineerMap;
