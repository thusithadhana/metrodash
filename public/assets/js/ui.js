/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - UI helpers
 * Escaping, formatting, icons, avatars (rep photos with initials fallback),
 * smooth count-up numbers that tween from the previous value on live updates,
 * tooltips and the cursor spotlight on cards.
 */

const UI = (() => {
  const A = () => window.Analytics;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const lkr = v => A().fmtLkr(v);
  const pct = (v, d) => A().fmtPct(v, d);
  const int = v => Math.round(Number(v) || 0).toLocaleString('en-US');

  // --------------------------------------------------------------- icons (24px paths)
  const ICONS = {
    overview: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
    revenue: 'M3.5 18.49l6-6.01 4 4L22 6.92l-1.41-1.41-7.09 7.97-4-4L2 16.99z',
    field: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 110-5 2.5 2.5 0 010 5z',
    sales: 'M19 6h-2c0-2.76-2.24-5-5-5S7 3.24 7 6H5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-7-3c1.66 0 3 1.34 3 3H9c0-1.66 1.34-3 3-3zm7 17H5V8h14v12z',
    service: 'M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z',
    pipeline: 'M19 3h-4.18C14.4 1.84 13.3 1 12 1s-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm-2 14l-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z',
    debtors: 'M11.8 10.9c-2.27-.59-3-1.2-3-2.15 0-1.09 1.01-1.85 2.7-1.85 1.78 0 2.44.85 2.5 2.1h2.21c-.07-1.72-1.12-3.3-3.21-3.81V3h-3v2.16c-1.94.42-3.5 1.68-3.5 3.61 0 2.31 1.91 3.46 4.7 4.13 2.5.6 3 1.48 3 2.41 0 .69-.49 1.79-2.7 1.79-2.06 0-2.87-.92-2.98-2.1h-2.2c.12 2.19 1.76 3.42 3.68 3.83V21h3v-2.15c1.95-.37 3.5-1.5 3.5-3.55 0-2.84-2.43-3.81-4.7-4.4z',
    champions: 'M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z',
    insights: 'M9 21c0 .55.45 1 1 1h4c.55 0 1-.45 1-1v-1H9v1zm3-19C8.14 2 5 5.14 5 9c0 2.38 1.19 4.47 3 5.74V17c0 .55.45 1 1 1h6c.55 0 1-.45 1-1v-2.26c1.81-1.27 3-3.36 3-5.74 0-3.86-3.14-7-7-7z',
    visit: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z',
    call: 'M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z',
    team: 'M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z',
    clock: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z',
    target: 'M12 2C6.49 2 2 6.49 2 12s4.49 10 10 10 10-4.49 10-10S17.51 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-13c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zm0 8c-1.65 0-3-1.35-3-3s1.35-3 3-3 3 1.35 3 3-1.35 3-3 3z',
    alert: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
    check: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z',
    info: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z',
    critical: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z',
    medal: 'M12 7l1.8 3.7 4.2.6-3 2.9.7 4.1L12 16.4l-3.7 1.9.7-4.1-3-2.9 4.2-.6z',
    calendar: 'M19 4h-1V2h-2v2H8V2H6v2H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 16H5V9h14v11z',
    invoice: 'M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z',
    box: 'M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-2 .89-2 2v11c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z',
    wifi: 'M1 9l2 2c4.97-4.97 13.03-4.97 18 0l2-2C16.93 2.93 7.08 2.93 1 9zm8 8l3 3 3-3a4.237 4.237 0 00-6 0zm-4-4l2 2a7.074 7.074 0 0110 0l2-2C15.14 9.14 8.87 9.14 5 13z',
    play: 'M8 5v14l11-7z', pause: 'M6 19h4V5H6v14zm8-14v14h4V5h-4z',
    prev: 'M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z', next: 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
    sun: 'M12 7a5 5 0 100 10 5 5 0 000-10zM2 13h2a1 1 0 000-2H2a1 1 0 000 2zm18 0h2a1 1 0 000-2h-2a1 1 0 000 2zM11 2v2a1 1 0 002 0V2a1 1 0 00-2 0zm0 18v2a1 1 0 002 0v-2a1 1 0 00-2 0zM5.99 4.58a1 1 0 00-1.41 1.41l1.06 1.06a1 1 0 001.41-1.41L5.99 4.58zm12.37 12.37a1 1 0 00-1.41 1.41l1.06 1.06a1 1 0 001.41-1.41l-1.06-1.06zm1.06-10.96a1 1 0 00-1.41-1.41l-1.06 1.06a1 1 0 001.41 1.41l1.06-1.06zM7.05 18.36a1 1 0 00-1.41-1.41l-1.06 1.06a1 1 0 001.41 1.41l1.06-1.06z',
    moon: 'M12 3a9 9 0 109 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 01-4.4 2.26 5.403 5.403 0 01-3.14-9.8c-.44-.06-.9-.1-1.36-.1z',
    expand: 'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
    sync: 'M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0020 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 004 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z',
    settings: 'M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 00.12-.61l-1.92-3.32a.488.488 0 00-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 00-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 00-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z',
    menu: 'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z',
    chevron: 'M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z',
    user: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'
  };
  const icon = (name, cls = '') => `<svg viewBox="0 0 24 24" aria-hidden="true" class="${cls}"><path d="${ICONS[name] || ICONS.info}"/></svg>`;

  // --------------------------------------------------------------- people
  const initials = name => String(name || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';
  const GRADS = [['#338ced', '#22c3e6'], ['#9887ef', '#338ced'], ['#00a888', '#22c3e6'], ['#e24d8b', '#9887ef'], ['#e76624', '#d28e05'], ['#0aac23', '#00a888'], ['#eb6263', '#e24d8b'], ['#d28e05', '#e76624']];
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

  // Staff photo from the sheet's "Photos" tab, matched on the name as the sheet writes it.
  const staffPhotoUrl = person => (DashboardData.staffPhotos || {})[GoogleSheetsAPI.photoKey(person.raw || person.name)] || null;

  // A sales rep's staff photo. The sales app spells some names differently ("Jhon Bruno", "JOHN BRUNO"), so without
  // an exact name it takes the one person whose photo name has every part of the rep's name. A shorter photo name is
  // somebody else (SURESH KUMAR is a technician). Two who both fit give no photo. Same rules as the smartboard app.
  let repCache = new Map(), repCacheFor = null;
  function alike(a, b) {
    if (a === b) return true;
    const short = Math.min(a.length, b.length);
    if (short < 4) return false;
    const d = Array.from({ length: a.length + 1 }, (_x, i) => Array.from({ length: b.length + 1 }, (_y, j) => (i === 0 ? j : j === 0 ? i : 0)));
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length] <= (short >= 7 ? 2 : 1);
  }
  function repPhoto(name) {
    const photos = DashboardData.staffPhotos || {};
    if (repCacheFor !== photos) { repCacheFor = photos; repCache = new Map(); }
    const rep = GoogleSheetsAPI.photoKey(name);
    if (!repCache.has(rep)) {
      const words = rep.split(' ');
      const fits = photos[rep] ? [rep] : words.length < 2 ? [] : Object.keys(photos).filter(k => { const parts = k.split(' '); return words.every(w => parts.some(p => alike(w, p))); });
      repCache.set(rep, fits.length === 1 ? photos[fits[0]] : null);
    }
    return repCache.get(rep);
  }
  // The uploaded staff photo first, then the one from the sales app.
  const repFace = (name, avatarUrl) => repPhoto(name) || (avatarUrl && window.SalesFeedAPI ? SalesFeedAPI.avatarSrc(avatarUrl) : null);

  function avatar(person, size = 40, extra = '') {
    const [c1, c2] = GRADS[hash(person.id || person.name) % GRADS.length];
    const src = 'avatarUrl' in person ? repFace(person.name, person.avatarUrl) : staffPhotoUrl(person);
    return `<span class="av" style="--size:${size}px;--ac1:${c1};--ac2:${c2}">` +
      (src ? `<img data-src="${esc(src)}" alt="" decoding="async" referrerpolicy="no-referrer">` : '') +
      `<span class="ini">${esc(initials(person.name))}</span>${extra}</span>`;
  }

  // For rows that had no picture before: the photo when there is one, otherwise nothing.
  const staffPhoto = (person, size = 28) => (person && staffPhotoUrl(person) ? avatar(person, size) : '');

  // Photos load once (the server caches them a day); failures fall back to initials.
  function loadAvatars(root) {
    root.querySelectorAll('.av img[data-src]').forEach(img => {
      const src = img.getAttribute('data-src');
      img.removeAttribute('data-src');
      img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
      img.addEventListener('error', () => img.remove(), { once: true });
      img.src = src;
      if (img.complete && img.naturalWidth) img.classList.add('loaded');
    });
  }

  // --------------------------------------------------------------- count-up
  const lastValues = new Map();
  const FORMATS = {
    lkr: v => lkr(v),
    pct: v => pct(v),
    pct0: v => pct(v, 0),
    int: v => int(v),
    dec1: v => (Number(v) || 0).toFixed(1)
  };
  // <span class="cu" data-v="123" data-f="lkr" data-k="unique.key"></span>
  const cu = (value, format = 'int', key = '') =>
    `<span class="cu" data-v="${Number(value) || 0}" data-f="${format}" data-k="${esc(key)}">${FORMATS[format](value)}</span>`;

  function animateCounts(root, { fromPrevious = false } = {}) {
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.querySelectorAll('.cu').forEach((el, i) => {
      const to = Number(el.dataset.v) || 0;
      const fmt = FORMATS[el.dataset.f] || FORMATS.int;
      const key = el.dataset.k;
      const from = fromPrevious && key && lastValues.has(key) ? lastValues.get(key) : 0;
      if (key) lastValues.set(key, to);
      if (reduce || from === to) { el.textContent = fmt(to); return; }
      const dur = fromPrevious ? 900 : 1400;
      const delay = fromPrevious ? 0 : 150 + Math.min(i, 12) * 45;
      const start = performance.now() + delay;
      el.textContent = fmt(from);
      let finished = false;
      const step = now => {
        if (finished) return;
        const t = Math.min(1, Math.max(0, (now - start) / dur));
        const e = 1 - Math.pow(1 - t, 4); // easeOutQuart
        el.textContent = fmt(from + (to - from) * e);
        if (t < 1) requestAnimationFrame(step); else finished = true;
      };
      requestAnimationFrame(step);
      // Background tabs and some TV browsers pause animation frames: always land on the real value.
      setTimeout(() => { if (!finished) { finished = true; el.textContent = fmt(to); } }, delay + dur + 250);
    });
  }

  // --------------------------------------------------------------- tooltip & spotlight
  let tipEl = null;
  function initTooltips() {
    tipEl = document.createElement('div');
    tipEl.className = 'tip';
    tipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tipEl);
    let current = null;
    const place = e => {
      const pad = 14, w = tipEl.offsetWidth, h = tipEl.offsetHeight;
      let x = e.clientX + pad, y = e.clientY + pad;
      if (x + w > innerWidth - 8) x = e.clientX - w - pad;
      if (y + h > innerHeight - 8) y = e.clientY - h - pad;
      tipEl.style.left = `${x}px`; tipEl.style.top = `${y}px`;
    };
    document.addEventListener('pointerover', e => {
      const t = e.target.closest('[data-tip]');
      if (t === current) return;
      current = t;
      if (!t) { tipEl.classList.remove('show'); return; }
      tipEl.innerHTML = t.getAttribute('data-tip');
      tipEl.classList.add('show');
      place(e);
    });
    document.addEventListener('pointermove', e => { if (current) place(e); }, { passive: true });
    document.addEventListener('pointerleave', () => { current = null; tipEl.classList.remove('show'); });
  }

  function initSpotlight() {
    // At most one update per frame, however fast the pointer moves.
    let last = null, queued = false;
    document.addEventListener('pointermove', e => {
      last = e;
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const card = last.target.closest && last.target.closest('.card, .champ');
        if (!card) return;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${last.clientX - r.left}px`);
        card.style.setProperty('--my', `${last.clientY - r.top}px`);
      });
    }, { passive: true });
  }

  // --------------------------------------------------------------- time
  const colomboTime = (ms, opts = { hour: '2-digit', minute: '2-digit' }) =>
    Number.isFinite(ms) ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', ...opts }).format(ms) : '—';
  function ago(ms) {
    if (!Number.isFinite(ms)) return 'No activity yet';
    const mins = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    if (mins < 1440) return `${Math.floor(mins / 60)} h ${mins % 60} min ago`;
    return colomboTime(ms, { day: 'numeric', month: 'short' });
  }
  const secondsAgo = ms => {
    if (!Number.isFinite(ms)) return 'never';
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
  };

  return { esc, lkr, pct, int, icon, initials, avatar, staffPhoto, staffPhotoUrl, repFace, loadAvatars, cu, animateCounts, initTooltips, initSpotlight, colomboTime, ago, secondsAgo };
})();

if (typeof window !== 'undefined') window.UI = UI;
