/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - application shell v3
 *
 * Navigation, slideshow (with gentle auto-scroll for kiosk TVs), View
 * Transitions between pages, and live auto-update: Google Sheets every 60 s,
 * the sales app feed every 45 s. Every update re-runs the analysis; the page
 * re-renders in place and numbers tween from their previous values.
 */

const App = {
  state: {
    page: 0,
    playing: true,
    slideMs: 45000,
    elapsed: 0,
    holdUntil: 0,
    lastTick: 0,
    model: null,
    dataSig: '',
    fieldSig: '',
    seenActivity: new Set(),
    sheetsSyncing: false
  },
  el: {},

  // ------------------------------------------------------------------ boot
  async init() {
    const $ = id => document.getElementById(id);
    this.el = {
      shell: $('shell'), nav: $('nav'), indicator: $('navIndicator'), viewport: $('viewport'),
      title: $('pageTitle'), eyebrow: $('pageEyebrow'), period: $('periodChip'),
      sheetsChip: $('sheetsChip'), feedChip: $('feedChip'), clock: $('clock'),
      play: $('btnPlay'), progress: $('progressBar'), count: $('pageCount'), ticker: $('tickerTrack'),
      splash: $('splash'), splashText: $('splashText'), toast: $('toast'), settings: $('settings'), backdrop: $('backdrop')
    };
    this.loadPrefs();
    this.applyTheme(this.prefs.theme);
    this.state.slideMs = this.prefs.slideMs;
    this.state.playing = this.prefs.autoplay;

    const params = new URLSearchParams(location.search);
    const fromHash = Views.PAGES.findIndex(p => `#/${p.id}` === location.hash);
    if (fromHash >= 0) this.state.page = fromHash;
    else if (params.has('page')) this.state.page = Math.max(0, Math.min(Views.PAGES.length - 1, parseInt(params.get('page'), 10) - 1 || 0));
    if (params.has('pause')) this.state.playing = false;

    UI.initTooltips();
    UI.initSpotlight();
    this.buildNav();
    this.bindEvents();
    this.tickClock();
    setInterval(() => this.tickClock(), 1000);
    addEventListener('resize', () => { this.state.scrollRoom = null; }, { passive: true });

    // Live data: sales app feed (via server.js) and Google Sheets.
    if (window.SalesFeedAPI) {
      SalesFeedAPI.onUpdate(() => this.onFieldUpdate());
      if (window.VisitStore) VisitStore.onUpdate(() => this.onVisitsUpdate());
      SalesFeedAPI.start();
    }
    const firstSync = this.syncSheets(true);
    if (!params.has('nosplash')) {
      this.el.splashText.textContent = 'Connecting to Google Sheets and the sales app…';
      await Promise.race([firstSync, new Promise(r => setTimeout(r, 3500))]);
      await new Promise(r => setTimeout(r, 300));
    }
    this.recompute();
    this.renderPage({ transition: false });
    this.el.splash.classList.add('done');
    setInterval(() => this.syncSheets(false), 60000);
    requestAnimationFrame(t => this.loop(t));
  },

  // ------------------------------------------------------------------ prefs
  loadPrefs() {
    // Light theme by default. v2 drops a theme saved before light became the default.
    const defaults = { v: 2, theme: 'light', slideMs: 45000, autoplay: true, routeReplay: true };
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('mmi-prefs') || '{}') || {}; } catch (_e) { }
    if (saved.v !== 2) delete saved.theme;
    delete saved.collapsed;
    this.prefs = { ...defaults, ...saved, v: 2 };
    // The sidebar always starts minimised; the expand button opens it for this visit only.
    this.el.shell.classList.add('collapsed');
    this.syncCollapseButton(true);
  },
  syncCollapseButton(collapsed) {
    const b = document.getElementById('btnCollapse'); if (!b) return;
    b.setAttribute('aria-label', collapsed ? 'Expand menu' : 'Collapse menu');
    b.title = collapsed ? 'Expand menu' : 'Collapse menu';
    const t = b.querySelector('.side-foot-text'); if (t) t.textContent = collapsed ? 'Expand' : 'Collapse';
  },
  savePrefs() {
    const { collapsed, ...keep } = this.prefs;
    try { localStorage.setItem('mmi-prefs', JSON.stringify(keep)); } catch (_e) { }
  },

  applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#eef2f8' : '#060a14');
    const btn = document.getElementById('btnTheme');
    if (btn) btn.innerHTML = UI.icon(theme === 'light' ? 'moon' : 'sun');
    document.querySelectorAll('[data-theme-opt]').forEach(b => b.classList.toggle('on', b.dataset.themeOpt === theme));
  },
  toggleTheme() {
    const next = this.prefs.theme === 'light' ? 'dark' : 'light';
    this.prefs.theme = next; this.savePrefs();
    const swap = () => this.applyTheme(next);
    if (document.startViewTransition && !this.reducedMotion()) document.startViewTransition(swap); else swap();
  },
  reducedMotion() { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; },

  // ------------------------------------------------------------------ data
  async syncSheets(initial) {
    if (this.state.sheetsSyncing || typeof GoogleSheetsAPI === 'undefined') return;
    this.state.sheetsSyncing = true;
    document.getElementById('btnSync')?.classList.add('spin');
    try { await GoogleSheetsAPI.syncAllSheets(); } catch (_e) { }
    this.state.sheetsSyncing = false;
    document.getElementById('btnSync')?.classList.remove('spin');
    this.updateChips();
    // The first sync can finish after the first render (slow network): apply it then.
    if (this.state.model) this.onDataChanged('sheets');
  },

  sheetSignature() {
    const D = DashboardData;
    const keys = ['csbmProjectionList', 'csbmDebtorsList', 'copierCoordinatorsList', 'copierTeamLeadersList', 'copierTechniciansList', 'printerConsumablesList', 'tonerSalesList', 'amcPendingList', 'estimatePendingList', 'followUpCallsList', 'dailyCopierInvoicedList', 'dailyAmcInvoicedList', 'dailyEstimateInvoicedList', 'dailyGenerateEstimateList', 'staffPhotos', 'departmentInvoicedList', 'technicianVisitsList', 'technicianOldJobsList', 'technicianJobs', 'sheetMonth'];
    return JSON.stringify(keys.map(k => D[k]));
  },
  fieldSignature() {
    const s = DashboardData.salesActivity || {};
    const v = DashboardData.salesVisits;
    return `${s.state}|${s.error || ''}|${s.feed ? JSON.stringify(s.feed) : ''}|v${v ? v.version : 0}`;
  },

  recompute() {
    this.state.model = Analytics.analyze(DashboardData);
    this.state.dataSig = this.sheetSignature();
    this.state.fieldSig = this.fieldSignature();
    this.updateTicker();
    this.updateNavBadges();
    this.updateChips();
  },

  onFieldUpdate() {
    this.updateChips();
    if (!this.state.model) return;
    this.onDataChanged('field');
  },

  // Visit logs arrived (customer names for Live activity, pins for the map).
  // Only the Field Sales page shows them, so other pages are left alone.
  onVisitsUpdate() {
    if (!this.state.model) return;
    const page = Views.PAGES[this.state.page];
    this.state.fieldSig = this.fieldSignature();
    if (page.id === 'field') this.queueRefresh('');
  },

  onDataChanged(source) {
    const sheetSig = this.sheetSignature();
    const fieldSig = this.fieldSignature();
    const changed = sheetSig !== this.state.dataSig || fieldSig !== this.state.fieldSig;
    if (!changed) return;
    const fieldOnly = sheetSig === this.state.dataSig;
    this.recompute();
    const page = Views.PAGES[this.state.page];
    const usesField = ['overview', 'field', 'champions', 'insights'].includes(page.id);
    if (!fieldOnly || usesField) this.queueRefresh(source === 'field' ? 'Sales app activity updated' : 'Google Sheets data updated');
  },

  // ------------------------------------------------------------------ nav
  buildNav() {
    const item = (p, i) => `
      <button class="nav-item${p.static ? ' nav-static' : ''}" data-page="${i}" title="${p.title}${p.static ? '' : ` (${i + 1})`}">
        ${UI.icon(p.icon)}<span class="nav-label">${p.title}</span>
        ${p.live ? '<span class="nav-live" hidden></span>' : ''}${p.id === 'insights' ? '<span class="nav-badge" hidden></span>' : ''}
      </button>`;
    this.el.nav.insertAdjacentHTML('beforeend', Views.PAGES.map((p, i) => p.static ? '' : item(p, i)).join(''));
    // Pages outside the slideshow (About) sit at the foot of the sidebar.
    document.querySelector('.side-foot')?.insertAdjacentHTML('afterbegin', Views.PAGES.map((p, i) => p.static ? item(p, i) : '').join(''));
    document.querySelectorAll('.sidebar .nav-item').forEach(b => b.addEventListener('click', () => {
      this.go(parseInt(b.dataset.page, 10));
      this.el.shell.classList.remove('nav-open'); this.el.backdrop.classList.remove('show');
    }));
  },
  moveIndicator() {
    const active = document.querySelector(`.sidebar .nav-item[data-page="${this.state.page}"]`);
    document.querySelectorAll('.sidebar .nav-item').forEach(b => b.classList.toggle('active', b === active));
    const inNav = active && this.el.nav.contains(active);
    this.el.indicator.style.opacity = inNav ? '' : '0';
    if (inNav) {
      this.el.indicator.style.transform = `translateY(${active.offsetTop}px)`;
      this.el.indicator.style.height = `${active.offsetHeight}px`;
      active.scrollIntoView({ block: 'nearest' });
    }
  },
  updateNavBadges() {
    const m = this.state.model; if (!m) return;
    const badge = this.el.nav.querySelector('.nav-badge');
    if (badge) { badge.hidden = !m.score.critical; badge.textContent = m.score.critical; }
    const live = this.el.nav.querySelector('.nav-live');
    if (live) live.hidden = !m.field.available;
  },

  // ------------------------------------------------------------------ render
  isStaticPage() { return !!Views.PAGES[this.state.page]?.static; },
  go(i, dir = null) {
    const n = Views.PAGES.length;
    const next = ((i % n) + n) % n;
    if (next === this.state.page && this.el.viewport.childElementCount) return;
    this.state.page = next;
    this.state.elapsed = 0;
    this.renderPage({ transition: true });
  },
  // Next / previous cycle through slideshow pages only; from About they return to the slides.
  next() { const s = Views.SLIDES; this.go(this.isStaticPage() ? 0 : (this.state.page + 1) % s); },
  prev() { const s = Views.SLIDES; this.go(this.isStaticPage() ? s - 1 : (this.state.page - 1 + s) % s); },

  renderPage({ transition = true, refresh = false } = {}) {
    const page = Views.PAGES[this.state.page];
    const m = this.state.model;
    let html;
    try { html = Views.render(page, m); } catch (e) {
      // One bad row must never freeze the wall display: show a notice and keep cycling.
      console.error('Render failed for', page.id, e);
      html = `<div class="view"><div class="card span-12"><h3>${UI.esc(page.title || page.id)}</h3><p class="muted">This page could not be drawn from the current data (${UI.esc(e.message)}). It will retry on the next refresh.</p></div></div>`;
    }
    const vp = this.el.viewport;
    // Only the newest render may draw. An animated swap finishes later than a
    // plain one, so without this an older page could overwrite a newer one.
    const seq = this.state.renderSeq = (this.state.renderSeq || 0) + 1;

    const apply = () => {
      if (seq !== this.state.renderSeq) return;
      const keepScroll = refresh ? vp.scrollTop : 0;
      // On a data refresh, entrance animations stay off (is-refresh) until the
      // next page change, so updated cards never fade in from blank again.
      vp.classList.toggle('is-refresh', refresh);
      // A data refresh swaps only the cards whose content changed; the map card
      // (and the user's zoom and open pin) always stays.
      if (!(refresh && this.patchView(vp, html))) {
        // Layout changed (e.g. the feed just came online): redraw, but move the
        // existing map card into the new page instead of building a new map.
        const keepMaps = refresh ? [...vp.querySelectorAll('.lk-card')] : [];
        vp.innerHTML = html;
        const slots = [...vp.querySelectorAll('.lk-card')];
        if (slots.length === keepMaps.length) slots.forEach((slot, i) => slot.replaceWith(keepMaps[i]));
        this.stampSources(vp);
      }
      vp.scrollTop = keepScroll;
      this.state.scrollRoom = null;
      this.afterRender(vp, refresh);
    };

    // header
    if (!refresh) {
      this.state.pendingRefresh = null; // a full page draw already shows the latest data
      this.el.eyebrow.textContent = page.eyebrow;
      this.el.title.innerHTML = `<span class="swap">${UI.esc(page.title)}</span>`;
      document.title = `${page.title} · Metropolitan MI`;
      try { history.replaceState(null, '', `${location.pathname}${location.search}#/${page.id}`); } catch (_e) { }
      this.moveIndicator();
      this.el.count.textContent = page.static ? page.title : `${this.state.page + 1} / ${Views.SLIDES}`;
      document.body.classList.toggle('on-static', !!page.static);
      // On About nothing moves, so the button offers "play" (it returns to the slides).
      const showPause = this.state.playing && !page.static;
      this.el.play.innerHTML = UI.icon(showPause ? 'pause' : 'play');
      this.el.play.setAttribute('aria-label', page.static ? 'Back to the slideshow' : (showPause ? 'Pause slideshow' : 'Play slideshow'));
    }

    if (transition && document.startViewTransition && !this.reducedMotion()) document.startViewTransition(apply);
    else apply();
  },

  // Layout containers are walked into; everything else (a card) is swapped whole.
  isLayout(el) { return el.classList.contains('view') || el.classList.contains('grid') || el.classList.contains('stack'); },
  hashHtml(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return `${s.length}:${h}`; },
  // Remember each card's source markup (before scripts touch it), so a refresh can tell what changed.
  stampSources(root) {
    [...root.children].forEach(el => { el._src = this.hashHtml(el.outerHTML); if (this.isLayout(el)) this.stampSources(el); });
  },
  // Replace only cards whose content changed. The map card is never replaced.
  // Returns false (caller redraws everything) when the page layout differs.
  patchView(vp, html) {
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    this.stampSources(tmp);
    const walk = (oldP, newP) => {
      const oldKids = [...oldP.children], newKids = [...newP.children];
      if (oldKids.length !== newKids.length) return false;
      for (let i = 0; i < oldKids.length; i++) {
        const o = oldKids[i], n = newKids[i];
        if (o.className.split(' ').includes('lk-card') !== n.className.split(' ').includes('lk-card')) return false;
        if (this.isLayout(o) !== this.isLayout(n)) return false;
      }
      oldKids.forEach((o, i) => {
        const n = newKids[i];
        if (o.classList.contains('lk-card') || o._src === n._src) return;   // unchanged: leave it alone
        if (this.isLayout(o)) { o._src = n._src; if (!walk(o, n)) oldP.replaceChild(n, o); return; }
        oldP.replaceChild(n, o);
      });
      return true;
    };
    if (!vp.firstElementChild || !vp.firstElementChild._src || !tmp.firstElementChild) return false;
    return walk(vp, tmp);
  },

  // Someone is reading the screen: pointing at it, or a pin card / photo is open.
  isReading() {
    return Date.now() < (this.state.readUntil || 0) || !!(window.FieldMap && FieldMap.busy());
  },
  // Data that arrives while someone is reading waits, then shows when they stop.
  queueRefresh(toastText) {
    if (this.isReading()) { this.state.pendingRefresh = toastText || this.state.pendingRefresh || ''; return; }
    this.state.pendingRefresh = null;
    this.renderPage({ transition: false, refresh: true });
    if (toastText) this.toast(toastText);
  },
  flushPendingRefresh() {
    if (this.state.pendingRefresh == null || this.isReading()) return;
    const t = this.state.pendingRefresh;
    this.state.pendingRefresh = null;
    this.renderPage({ transition: false, refresh: true });
    if (t) this.toast(t);
  },

  afterRender(root, refresh) {
    // Pause the map card's looping animations while it is scrolled out of view.
    if (!this.lkObserver && 'IntersectionObserver' in window) {
      this.lkObserver = new IntersectionObserver(es => es.forEach(e => e.target.classList.toggle('is-off', !e.isIntersecting)));
    }
    if (this.lkObserver) root.querySelectorAll('.lk-card').forEach(c => this.lkObserver.observe(c));
    if (window.FieldMap) FieldMap.mount(root);
    if (window.EngineerMap) EngineerMap.mount(root, this.state.model && this.state.model.engineers);
    // A visit in Live activity that has a pin: click to fly to it on the map.
    root.querySelectorAll('.feed-item[data-visit]:not([data-bound])').forEach(it => { it.dataset.bound = '1'; it.addEventListener('click', () => { if (FieldMap.focus(it.dataset.visit)) this.hold(60000); }); });
    UI.loadAvatars(root);
    UI.animateCounts(root, { fromPrevious: refresh });
    // Cards kept across a refresh already have their handlers.
    root.querySelectorAll('[data-go]:not([data-bound])').forEach(b => { b.dataset.bound = '1'; b.addEventListener('click', () => {
      const i = Views.PAGES.findIndex(p => p.id === b.dataset.go);
      if (i >= 0) this.go(i);
    }); });
    // highlight sales-app activity that wasn't on screen before
    const fresh = [];
    root.querySelectorAll('.feed-item[data-act]').forEach(it => {
      const k = it.dataset.act;
      if (this.state.seenActivity.size && !this.state.seenActivity.has(k)) fresh.push(it);
      this.state.seenActivity.add(k);
    });
    if (refresh) fresh.forEach(it => it.classList.add('is-new'));
  },

  // ------------------------------------------------------------------ chips, clock, ticker
  tickClock() {
    const now = Date.now();
    this.el.clock.innerHTML = `<strong>${UI.colomboTime(now, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong><span class="k chip-label">${UI.colomboTime(now, { weekday: 'short', day: 'numeric', month: 'short' })}</span>`;
    if (now % 5000 < 1000) this.updateChips();
  },

  updateChips() {
    const s = DashboardData.sheetsSyncState || {};
    const sc = this.el.sheetsChip;
    const ok = s.status === 'GREEN' || s.status === 'ORANGE';
    sc.className = `chip ${s.status === 'GREEN' ? 'ok' : s.status === 'ORANGE' ? 'warn' : 'bad'}`;
    sc.innerHTML = `<span class="dot"></span><span class="k chip-label">Sheets</span><strong>${ok ? UI.secondsAgo(s.lastSuccessTimestamp) : s.status === 'CONNECTING' ? 'connecting' : 'offline'}</strong>`;
    sc.setAttribute('data-tip', ok ? `Google Sheets: ${s.successCount} of ${s.totalGids} tabs synced. Auto-sync every 60 s.` : s.status === 'CONNECTING' ? 'Connecting to Google Sheets.' : `Google Sheets could not be reached. ${s.lastSuccessTimestamp ? 'Showing the last figures received.' : 'Figures appear as soon as it answers.'}`);

    const f = DashboardData.salesActivity || {};
    const fc = this.el.feedChip;
    const feedOk = f.state === 'live' && f.feed;
    fc.className = `chip ${feedOk ? 'ok' : f.feed ? 'warn' : f.state === 'loading' ? '' : 'bad'}`;
    fc.innerHTML = `<span class="dot"></span><span class="k chip-label">Sales app</span><strong>${feedOk ? 'live' : f.feed ? 'reconnecting' : f.state === 'loading' ? 'connecting' : 'offline'}</strong>`;
    fc.setAttribute('data-tip', UI.esc(f.error || (feedOk ? 'Live visits and calls from the mobile sales app. Updates every 45 s.' : 'Waiting for the sales app feed.')));

    const m = this.state.model;
    if (m) this.el.period.innerHTML = `<span class="k chip-label">Period</span><strong>${m.period.monthName} ${m.period.year}</strong><span class="k">day ${m.period.day}/${m.period.daysInMonth}</span>`;
  },

  updateTicker() {
    const m = this.state.model;
    if (!m || !this.el.ticker) return;
    const items = m.insights.map(i => `<span class="tick sev-${i.severity}"><span class="d"></span><b>${UI.esc(i.title)}</b> ${UI.esc(i.text.split('. ')[0])}.</span>`).join('');
    this.el.ticker.innerHTML = items + items; // duplicated for a seamless loop
    this.el.ticker.style.setProperty('--dur', `${Math.max(40, m.insights.length * 9)}s`);
  },

  toast(text) {
    const t = this.el.toast;
    t.innerHTML = `<span class="dot"></span>${UI.esc(text)}`;
    t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), 2600);
  },

  // ------------------------------------------------------------------ slideshow loop
  loop(t) {
    const dt = this.state.lastTick ? Math.min(100, t - this.state.lastTick) : 0;
    this.state.lastTick = t;
    const reading = this.isReading();
    const held = Date.now() < this.state.holdUntil || document.hidden || reading;
    if (!reading && this.state.pendingRefresh != null) this.flushPendingRefresh();
    if (this.isStaticPage()) {
      // About never auto-advances, even with the slideshow on.
      this.state.elapsed = 0;
      this.el.progress.style.transform = 'scaleX(0)';
    } else if (this.state.playing && !held) {
      this.state.elapsed += dt;
      const trips = window.EngineerMap || null;
      // kiosk: glide long pages down during the middle of the slide
      const vp = this.el.viewport;
      // Measure the page once per render, not every frame (each read forces a layout).
      if (this.state.scrollRoom == null) this.state.scrollRoom = vp.scrollHeight - vp.clientHeight;
      const room = this.state.scrollRoom;
      const glides = room > 40 && innerWidth > 860;
      // Always a calm 40 px a second: a long page stays longer, and moves on only once its end has been shown.
      const slideMs = glides ? Math.max(this.state.slideMs, (room / 40 * 1000) / 0.6) : this.state.slideMs;
      let p = Math.min(1, this.state.elapsed / slideMs);
      // Engineers' maps: their trips finish before the page scrolls on (or ends); no new one starts meanwhile.
      const mark = glides ? 0.2 : 1;
      if (p < mark) this.state.tripsSeen = false;
      else if (trips && !this.state.tripsSeen) {
        if (trips.rest(true)) { p = mark; this.state.elapsed = mark * slideMs; }
        else { this.state.tripsSeen = true; trips.rest(false); }
      }
      this.el.progress.style.transform = `scaleX(${p})`;
      if (glides) {
        const k = Math.min(1, Math.max(0, (p - 0.2) / 0.6));
        // steady speed, with a gentle start and stop
        const e = 0.1, c = 2 * e * (1 - e);
        vp.scrollTop = room * (k < e ? k * k / c : k > 1 - e ? 1 - (1 - k) * (1 - k) / c : (k - e / 2) / (1 - e));
      }
      if (p >= 1 && (!trips || this.state.tripsSeen)) this.next();
    } else if (!this.state.playing) {
      this.el.progress.style.transform = 'scaleX(0)';
    }
    requestAnimationFrame(tt => this.loop(tt));
  },
  setPlaying(on) {
    this.state.playing = on;
    this.prefs.autoplay = on; this.savePrefs();
    this.el.play.innerHTML = UI.icon(on ? 'pause' : 'play');
    this.el.play.setAttribute('aria-label', on ? 'Pause slideshow' : 'Play slideshow');
    document.querySelectorAll('[data-auto-opt]').forEach(b => b.classList.toggle('on', (b.dataset.autoOpt === 'on') === on));
  },
  hold(ms = 30000) { this.state.holdUntil = Date.now() + ms; },

  // ------------------------------------------------------------------ events
  bindEvents() {
    const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
    on('btnPrev', 'click', () => { this.prev(); this.hold(); });
    on('btnNext', 'click', () => { this.next(); this.hold(); });
    on('btnPlay', 'click', () => {
      // Play pressed on About: go back to the slides and play.
      if (this.isStaticPage()) { this.setPlaying(true); this.go(0); return; }
      this.setPlaying(!this.state.playing);
    });
    on('btnTheme', 'click', () => this.toggleTheme());
    on('btnFull', 'click', () => this.toggleFullscreen());
    on('btnSync', 'click', () => { this.syncSheets(false); if (window.SalesFeedAPI) { clearTimeout(SalesFeedAPI.timerId); SalesFeedAPI.poll(); } });
    on('btnCollapse', 'click', () => {
      const collapsed = this.el.shell.classList.toggle('collapsed');
      this.syncCollapseButton(collapsed);
      setTimeout(() => this.moveIndicator(), 460);
    });
    on('btnMenu', 'click', () => { this.el.shell.classList.add('nav-open'); this.el.backdrop.classList.add('show'); });
    on('backdrop', 'click', () => { this.el.shell.classList.remove('nav-open'); this.el.backdrop.classList.remove('show'); this.closeSettings(); });
    on('btnSettings', 'click', e => { e.stopPropagation(); this.toggleSettings(); });
    document.addEventListener('click', e => { if (!e.target.closest('#settings') && !e.target.closest('#btnSettings')) this.closeSettings(); });

    this.el.settings.querySelectorAll('[data-theme-opt]').forEach(b => b.addEventListener('click', () => {
      this.prefs.theme = b.dataset.themeOpt; this.savePrefs(); this.applyTheme(this.prefs.theme);
    }));
    this.el.settings.querySelectorAll('[data-slide-opt]').forEach(b => b.addEventListener('click', () => {
      this.state.slideMs = this.prefs.slideMs = parseInt(b.dataset.slideOpt, 10) * 1000; this.savePrefs();
      this.el.settings.querySelectorAll('[data-slide-opt]').forEach(x => x.classList.toggle('on', x === b));
    }));
    this.el.settings.querySelectorAll('[data-auto-opt]').forEach(b => b.addEventListener('click', () => this.setPlaying(b.dataset.autoOpt === 'on')));
    // Today's route replay on the field map (Field Sales page), on or off; saved in this browser.
    const syncReplay = () => this.el.settings.querySelectorAll('[data-replay-opt]').forEach(x => x.classList.toggle('on', (x.dataset.replayOpt === 'on') === this.prefs.routeReplay));
    this.el.settings.querySelectorAll('[data-replay-opt]').forEach(b => b.addEventListener('click', () => {
      this.prefs.routeReplay = b.dataset.replayOpt === 'on'; this.savePrefs(); syncReplay();
      if (window.FieldMap && FieldMap.setReplay) FieldMap.setReplay(this.prefs.routeReplay);
    }));
    syncReplay();
    this.el.settings.querySelectorAll('[data-slide-opt]').forEach(x => x.classList.toggle('on', parseInt(x.dataset.slideOpt, 10) * 1000 === this.state.slideMs));
    this.setPlaying(this.state.playing);

    // a person using the screen pauses the slideshow for a while
    ['pointerdown', 'wheel', 'touchstart'].forEach(ev => this.el.viewport.addEventListener(ev, () => { this.hold(); this.state.readUntil = Date.now() + 12000; }, { passive: true }));
    // Moving the mouse over the page counts as reading: updates wait and the
    // slideshow stays put until the pointer has been still for 12 s.
    let lastMove = 0;
    this.el.viewport.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      const now = Date.now();
      if (now - lastMove < 500) return;
      lastMove = now;
      this.state.readUntil = now + 12000;
    }, { passive: true });
    this.el.viewport.addEventListener('pointerleave', () => { this.state.readUntil = Math.min(this.state.readUntil || 0, Date.now() + 1500); });

    document.addEventListener('keydown', e => {
      if (e.target.closest('input, textarea, select')) return;
      const k = e.key;
      if (k === 'ArrowRight') { this.next(); this.hold(); }
      else if (k === 'ArrowLeft') { this.prev(); this.hold(); }
      else if (k === ' ') { e.preventDefault(); this.setPlaying(!this.state.playing); }
      else if (k === 't' || k === 'T') this.toggleTheme();
      else if (k === 'f' || k === 'F') this.toggleFullscreen();
      else if (k === 'r' || k === 'R') document.getElementById('btnSync')?.click();
      else if (/^[1-9]$/.test(k) && parseInt(k, 10) <= Views.SLIDES) { this.go(parseInt(k, 10) - 1); this.hold(); }
      else if (k === 'Escape') { this.closeSettings(); this.el.shell.classList.remove('nav-open'); this.el.backdrop.classList.remove('show'); }
    });
    window.addEventListener('hashchange', () => {
      const i = Views.PAGES.findIndex(p => `#/${p.id}` === location.hash);
      if (i >= 0 && i !== this.state.page) this.go(i);
    });
    window.addEventListener('resize', () => this.moveIndicator());
  },

  toggleSettings() {
    const s = this.el.settings;
    if (s.classList.contains('open')) return this.closeSettings();
    const r = document.getElementById('btnSettings').getBoundingClientRect();
    s.style.top = `${r.bottom + 10}px`;
    s.style.right = `${Math.max(12, innerWidth - r.right)}px`;
    s.classList.add('open');
  },
  closeSettings() { this.el.settings.classList.remove('open'); },

  toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => { });
    else document.exitFullscreen?.();
  }
};

window.App = App;
document.addEventListener('DOMContentLoaded', () => App.init());
