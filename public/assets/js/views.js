/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - views
 * Nine pages rendered from the analysed model (Analytics.analyze). Nothing is
 * typed in: every figure, ranking, champion and sentence comes from the data.
 */

const Views = (() => {
  const { esc, lkr, pct, int, icon, avatar, cu } = UI;
  const { ring, bars, columns, donut, seg, meter, series } = Viz;

  // --------------------------------------------------------------- building blocks
  let idx = 0; // stagger counter, reset per render
  const nextI = () => idx++;

  function card(title, body, { span = 'span-12', sub = '', right = '', cls = '' } = {}) {
    return `<section class="card anim ${span} ${cls}" style="--i:${nextI()}">
      ${title ? `<header class="card-h"><div><h3 class="card-title">${title}</h3>${sub ? `<div class="card-sub">${sub}</div>` : ''}</div>${right ? `<div class="right">${right}</div>` : ''}</header>` : ''}
      ${body}</section>`;
  }

  function kpi({ ic, label, value, sub = '', color = 'var(--accent)', meterHtml = '', span = 'span-3', tip = '' }) {
    return `<section class="card kpi anim ${span}" style="--i:${nextI()};--c:${color}" ${tip ? `data-tip="${esc(tip)}"` : ''}>
      <div class="kpi-top"><div class="kpi-icon">${icon(ic)}</div><div class="kpi-label">${label}</div></div>
      <div class="kpi-value">${value}</div>
      ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
      ${meterHtml}</section>`;
  }

  const statusPill = s => {
    const map = { good: ['s-good', 'check', 'Ahead of pace'], warning: ['s-warning', 'alert', 'Slightly behind'], critical: ['s-critical', 'critical', 'Far behind'], info: ['s-info', 'info', 'No target'] };
    const [cls, ic, text] = map[s] || map.info;
    return `<span class="pill ${cls}">${icon(ic)}${text}</span>`;
  };
  const sevIcon = { critical: 'critical', warning: 'alert', good: 'check', info: 'info' };
  const sevLabel = { critical: 'Critical', warning: 'Watch', good: 'Positive', info: 'Info' };

  function insightCard(it, compact = false) {
    return `<article class="insight sev-${it.severity}${compact ? ' compact' : ''}" ${compact ? `data-tip="${esc(it.text)}"` : ''}>
      <div class="ic">${icon(sevIcon[it.severity])}</div>
      <div style="min-width:0"><div class="insight-area">${esc(it.area)} · ${sevLabel[it.severity]}</div>
      <div class="insight-title">${esc(it.title)}</div><div class="insight-text">${esc(it.text)}</div></div></article>`;
  }

  const paceLabel = m => `Today: ${pct(m.period.elapsedPct, 0)} of ${m.period.monthName}`;

  function lbRow(r, i, { value, sub = '', share = null, color = 'var(--accent)', person = null }) {
    const rk = i < 3 ? ` r${i + 1}` : '';
    return `<div class="lb-row anim" style="--i:${nextI()}">
      <span class="rank${rk}">${i + 1}</span>
      ${avatar(person || { name: r.name }, 36)}
      <div class="lb-main"><div class="lb-name">${esc(r.name)}</div>${sub ? `<div class="lb-sub">${sub}</div>` : ''}
        ${share != null ? `<div class="lb-bar"><span class="grow" style="width:${Math.max(2, Math.min(100, share))}%;--c:${color};--i:${i}"></span></div>` : ''}</div>
      <div class="lb-val">${value}</div></div>`;
  }

  // Fold a long category list into top N + "Other" (never cycle colours).
  function topWithOther(list, key, n = 6, nameKey = 'name') {
    const sorted = [...list].sort((a, b) => b[key] - a[key]);
    const top = sorted.slice(0, n).map((it, i) => ({ name: it[nameKey], value: it[key], color: series(i) }));
    const rest = sorted.slice(n).reduce((a, it) => a + it[key], 0);
    if (rest > 0) top.push({ name: `Other (${sorted.length - n})`, value: rest, color: 'var(--axis)' });
    return top;
  }

  function fieldUnavailable(f, compact = false) {
    const msg = f.state === 'loading' ? 'Connecting to the sales app…'
      : f.state === 'offline' ? 'Start the dashboard with "npm start" to load the sales app.'
      : (f.error || 'The sales app feed is not reachable right now.');
    if (compact) return `<div class="muted" style="font-size:13px">${esc(msg)}</div>`;
    return `<div class="empty"><div class="empty-ic">${icon('wifi')}</div><h3>Waiting for the sales app</h3>
      <p>${esc(msg)}</p><p class="faint" style="font-size:12px">This page fills in on its own as soon as the feed answers. It checks every 45 seconds.</p></div>`;
  }

  // --------------------------------------------------------------- 1. Command center
  function overview(m) {
    const R = m.revenue.total, P = m.period, F = m.field, Pp = m.pipeline, Dt = m.debtors;
    const fieldCard = F.available ? (() => {
      const active = F.leaderboard.filter(r => r.touches > 0).slice(0, 7);
      return card('Field sales · live', `
        <div class="strip">
          <div class="mini"><div class="mini-k">Visits today</div><div class="mini-v">${cu(F.team.visitsToday, 'int', 'f.visits')}</div></div>
          <div class="mini"><div class="mini-k">Calls today</div><div class="mini-v">${cu(F.team.callsToday, 'int', 'f.calls')}</div></div>
          <div class="mini"><div class="mini-k">In field</div><div class="mini-v">${cu(F.team.inField, 'int', 'f.infield')}<span class="faint" style="font-size:13px"> / ${F.team.activeReps}</span></div></div>
        </div>
        <div style="display:flex;margin-top:14px;padding-left:8px">${active.map((r, i) => `<span style="margin-left:-8px" data-tip="${esc(`<b>${r.name}</b><br>${r.visits} visits · ${r.calls} calls`)}">${avatar(r, 38)}</span>`).join('') || '<span class="faint">No activity logged yet today</span>'}</div>`,
        { span: '', right: `<span class="pill live">LIVE</span>` });
    })() : card('Field sales · live', fieldUnavailable(F, true), { span: '' });

    const divs = m.revenue.divisions.filter(d => d.projection > 0);
    const maxPct = Math.max(100, ...divs.map(d => d.pct || 0));
    return `<div class="grid">
      ${card('', `<div class="hero">
          <div>
            <div class="hero-label">CSBM revenue · ${esc(P.monthName)} month to date</div>
            <div class="hero-value">${cu(R.actual, 'lkr', 'rev.actual')}</div>
            <div class="hero-of">of <strong>${lkr(R.projection)}</strong> projection · gap ${lkr(R.gap)}</div>
            <div class="hero-stats">
              <div class="mini"><div class="mini-k">Run-rate per day</div><div class="mini-v">${cu(R.runRate, 'lkr', 'rev.rr')}</div></div>
              <div class="mini" data-tip="Projected month-end at the current daily run-rate"><div class="mini-k">Month-end forecast</div><div class="mini-v">${cu(R.forecastPct, 'pct', 'rev.fc')}</div><div class="mini-s">${lkr(R.forecast)}</div></div>
              <div class="mini"><div class="mini-k">Needed per day</div><div class="mini-v">${cu(R.requiredPerDay, 'lkr', 'rev.need')}</div><div class="mini-s">${P.daysLeft} days left</div></div>
            </div>
          </div>
          ${ring({ pct: R.pct, size: 210, stroke: 16, pace: P.elapsedPct, center: `<div class="ring-value" style="font-size:40px">${cu(R.pct, 'pct', 'rev.pct')}</div>`, label: 'of projection', tip: `Pace marker: ${pct(P.elapsedPct)} of the month has passed` })}
        </div>`, { span: 'span-8' })}
      <div class="stack span-4">
        ${fieldCard}
        ${card('Debt over 90 days', `
          <div style="display:flex;align-items:baseline;gap:10px"><div class="kpi-value">${cu(Dt.over90, 'lkr', 'dt.o90')}</div><span class="muted">${pct(Dt.pct)} of ${lkr(Dt.total)}</span></div>
          <div style="margin-top:12px">${seg([{ name: 'Current', value: Dt.current, color: 'var(--s1)' }, { name: 'Over 90 days', value: Dt.over90, color: 'var(--critical)' }], { format: lkr })}</div>
          <div class="legend inline" style="margin-top:10px"><div class="legend-row"><span class="sw" style="--c:var(--s1)"></span><span class="nm">Current</span></div><div class="legend-row"><span class="sw" style="--c:var(--critical)"></span><span class="nm">Over 90 days</span></div></div>`, { span: '' })}
      </div>

      ${kpi({ ic: 'invoice', label: "Today's copier invoicing", value: cu(Pp.todayTotal, 'lkr', 'p.today'), color: 'var(--s3)',
        sub: Pp.copierRequired ? `Need ~${lkr(Pp.copierRequired)}/day · <b>${pct(Pp.todayVsRequired, 0)}</b> of it` : 'AMC + estimate invoices',
        meterHtml: Pp.copierRequired ? meter(Pp.todayVsRequired, { color: 'var(--s3)' }) : '' })}
      ${kpi({ ic: 'pipeline', label: 'Pending AMC + estimates', value: cu(Pp.pendingTotal, 'lkr', 'p.pending'), color: 'var(--s7)',
        sub: `AMC ${lkr(Pp.amcTotal)} · Estimates ${lkr(Pp.estTotal)}` })}
      ${kpi({ ic: 'service', label: 'Copier coordinators vs target', value: cu(m.service.coordPct, 'pct', 's.coord'), color: 'var(--s1)',
        sub: `${lkr(m.service.coordActual)} of ${lkr(m.service.coordTarget)}`, meterHtml: meter(m.service.coordPct, { pace: P.elapsedPct }) })}
      ${kpi({ ic: 'calendar', label: 'Estimates generated', value: cu(Pp.genTotal, 'int', 'p.gen'), color: 'var(--s4)',
        sub: Pp.genLatest ? `${Pp.genLatest.count} on ${Analytics.shortDate(Pp.genLatest.date)} · ${Pp.genAvg.toFixed(1)}/day avg` : 'Month to date' })}

      ${card('Divisions vs projection', bars(divs.map(d => ({
        name: d.name, value: d.pct || 0, target: P.elapsedPct, color: 'var(--accent)',
        valueText: pct(d.pct), subText: lkr(d.actual),
        tip: `<b>${esc(d.name)}</b><br>${lkr(d.actual)} of ${lkr(d.projection)} (${pct(d.pct)})<br>Gap ${lkr(d.gap)}`
      })), { max: maxPct }), { span: 'span-7', sub: `Bar = achieved %, tick = where the month is today (${pct(P.elapsedPct, 0)})` })}
      ${card('What needs attention', `<div class="stack" style="gap:10px">${m.insights.slice(0, 4).map(it => insightCard(it, true)).join('')}</div>`,
        { span: 'span-5', sub: 'Auto-analysed from live data', right: `<button class="pill s-info" data-go="insights">All ${m.insights.length}</button>` })}
    </div>`;
  }

  // --------------------------------------------------------------- 2. Revenue
  function revenue(m) {
    const R = m.revenue.total, P = m.period;
    const divs = m.revenue.divisions;
    const rows = divs.map(d => `<tr>
        <td><b>${esc(d.name)}</b></td><td class="r">${lkr(d.projection)}</td><td class="r">${lkr(d.actual)}</td>
        <td class="r"><b>${pct(d.pct)}</b></td><td class="r">${lkr(d.gap)}</td><td class="r">${pct(d.share)}</td><td>${statusPill(d.status)}</td></tr>`).join('');
    return `<div class="grid">
      ${card('Month progress', `<div style="display:grid;place-items:center;gap:18px;padding:6px 0">
          ${ring({ pct: R.pct, size: 220, stroke: 18, pace: P.elapsedPct, center: `<div class="ring-value" style="font-size:42px">${cu(R.pct, 'pct', 'rev.pct')}</div>`, label: `${lkr(R.actual)} achieved` })}
          <div class="strip" style="width:100%">
            <div class="mini"><div class="mini-k">Projection</div><div class="mini-v">${lkr(R.projection)}</div></div>
            <div class="mini"><div class="mini-k">Forecast</div><div class="mini-v">${lkr(R.forecast)}</div></div>
          </div></div>`, { span: 'span-4', sub: paceLabel(m) })}
      ${card('Division scorecard', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Division</th><th class="r">Projection</th><th class="r">Actual</th><th class="r">Achieved</th><th class="r">Gap</th><th class="r">Share</th><th>Pace</th></tr></thead><tbody>${rows}</tbody></table></div>`,
        { span: 'span-8', sub: 'Pace compares each division with the share of the month that has passed' })}
      ${card('Revenue contribution', donut(topWithOther(divs, 'actual', 6), { format: lkr, center: `<div class="ring-value" style="font-size:22px">${lkr(R.actual)}</div><div class="ring-label">total</div>` }), { span: 'span-6', sub: 'Share of month-to-date actual' })}
      ${card('Gap to projection', bars([...divs].filter(d => d.gap > 0).sort((a, b) => b.gap - a.gap).map(d => ({
        name: d.name, value: d.gap, color: 'var(--s2)', valueText: lkr(d.gap), subText: `${pct(100 - (d.pct || 0), 0)} left`,
        tip: `<b>${esc(d.name)}</b><br>Needs ${lkr(P.daysLeft ? d.gap / P.daysLeft : d.gap)} a day`
      }))), { span: 'span-6', sub: `Still to invoice before ${P.monthName} ends` })}
    </div>`;
  }

  // --------------------------------------------------------------- 3. Field sales (live app)
  // --------------------------------------------------------------- Sri Lanka map (coming soon)
  // Placeholder until the sales app feed carries visit locations. Coastline is a
  // simplified [lat, lon] trace; projected to the SVG with a plain equirectangular fit.
  const LK_COAST = [[9.82, 80.03], [9.83, 80.24], [9.72, 80.38], [9.52, 80.45], [9.30, 80.70], [9.05, 80.88], [8.78, 81.08], [8.56, 81.24],
    [8.30, 81.38], [7.98, 81.55], [7.72, 81.70], [7.38, 81.84], [7.02, 81.88], [6.72, 81.82], [6.42, 81.66], [6.22, 81.40], [6.12, 81.12],
    [6.02, 80.84], [5.92, 80.59], [6.00, 80.30], [6.10, 80.10], [6.40, 79.98], [6.70, 79.92], [6.94, 79.85], [7.22, 79.83], [7.60, 79.80],
    [8.00, 79.82], [8.25, 79.74], [8.55, 79.90], [8.85, 79.93], [9.02, 79.76], [9.12, 79.84], [9.30, 80.05], [9.52, 80.08], [9.62, 79.94], [9.75, 79.92]];
  const LK_CITIES = [['Jaffna', 9.66, 80.02], ['Anuradhapura', 8.31, 80.41], ['Trincomalee', 8.57, 81.21], ['Kurunegala', 7.49, 80.36],
    ['Batticaloa', 7.72, 81.69], ['Kandy', 7.29, 80.63], ['Colombo', 6.93, 79.86], ['Ratnapura', 6.70, 80.40], ['Badulla', 6.99, 81.06],
    ['Galle', 6.05, 80.22], ['Hambantota', 6.12, 81.12]];
  const lkXY = (lat, lon) => [(lon - 79.55) * 100 + 20, (9.95 - lat) * 100 + 20];
  const lkPath = (() => { // Catmull-Rom -> cubic Bezier for a soft, modern outline
    const p = LK_COAST.map(([a, b]) => lkXY(a, b)), n = p.length, f = v => v.toFixed(1);
    let d = `M${f(p[0][0])},${f(p[0][1])}`;
    for (let i = 0; i < n; i++) {
      const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
      d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)},${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)},${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])},${f(p2[1])}`;
    }
    return d + 'Z';
  })();

  function lkMap() {
    const c = LK_CITIES.map(([name, lat, lon], i) => { const [x, y] = lkXY(lat, lon); return { name, x, y, i }; });
    const hub = c.find(p => p.name === 'Colombo');
    const routes = c.filter(p => p !== hub).map(p => {
      const mx = (hub.x + p.x) / 2 - (p.y - hub.y) * .18, my = (hub.y + p.y) / 2 + (p.x - hub.x) * .18;
      return `<path class="lk-route" style="--d:${(p.i * .37).toFixed(2)}s" d="M${hub.x.toFixed(1)},${hub.y.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${p.x.toFixed(1)},${p.y.toFixed(1)}"/>`;
    }).join('');
    const pins = c.map(p => `<g transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><g class="lk-pin${p === hub ? ' hub' : ''}" style="--d:${(p.i * .37).toFixed(2)}s">
        <circle class="lk-ping" r="4"/><circle class="lk-ping two" r="4"/><circle class="lk-dot" r="${p === hub ? 4.2 : 3}"/>
        <text x="7" y="3.5">${p.name}</text></g></g>`).join('');
    const feats = [['visit', 'Live rep positions', 'See every sales person on the map as they check in'],
      ['target', 'Tagged customer locations', 'Each visit pinned to the shop or office it happened at'],
      ['calendar', 'Coverage by district', 'Spot the areas the team has not reached this month']];
    return card('', `<div class="lk-wrap">
        <div class="lk-copy">
          <span class="lk-soon"><span class="lk-soon-dot"></span>Coming soon</span>
          <h3 class="lk-title">Field sales map</h3>
          <p class="lk-lead">Where the team is and which customers they visited, live on a map of Sri Lanka. The page turns on as soon as the sales app sends location details.</p>
          <div class="lk-feats">${feats.map(([ic, t, s], i) => `<div class="lk-feat" style="--k:${i}"><span class="lk-feat-ic">${icon(ic)}</span><div><b>${t}</b><span>${s}</span></div></div>`).join('')}</div>
          <div class="lk-status"><span class="lk-bar"><span></span></span>Waiting for location data from the sales app</div>
        </div>
        <div class="lk-stage" aria-hidden="true">
          <div class="lk-halo"></div>
          <svg class="lk-svg" viewBox="0 0 290 445">
            <defs>
              <pattern id="lkDots" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.05" class="lk-grid-dot"/></pattern>
              <linearGradient id="lkFill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent-2);stop-opacity:.30"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:.08"/></linearGradient>
              <linearGradient id="lkEdge" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent-2)"/><stop offset="1" style="stop-color:var(--accent)"/></linearGradient>
              <radialGradient id="lkSweep" gradientUnits="userSpaceOnUse" cx="135" cy="230" r="260"><stop offset="0" style="stop-color:var(--accent-2);stop-opacity:.55"/><stop offset="1" style="stop-color:var(--accent-2);stop-opacity:0"/></radialGradient>
              <clipPath id="lkClip"><path d="${lkPath}"/></clipPath>
              <filter id="lkGlow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>
            </defs>
            <path class="lk-shadow" d="${lkPath}" filter="url(#lkGlow)"/>
            <path d="${lkPath}" fill="url(#lkFill)"/>
            <g clip-path="url(#lkClip)">
              <rect width="290" height="445" fill="url(#lkDots)"/>
              <g class="lk-radar" style="transform-origin:135px 230px"><path d="M135,230 L395,230 A260,260 0 0,0 334,63 Z" fill="url(#lkSweep)"/></g>
            </g>
            <path class="lk-edge" d="${lkPath}" pathLength="1"/>
            ${routes}${pins}
          </svg>
          <div class="lk-badge"><span>Coming soon</span></div>
        </div>
      </div>`, { span: 'span-12', cls: 'lk-card' });
  }

  function field(m) {
    const F = m.field, P = m.period;
    if (!F.available) return `<div class="grid">${card('', fieldUnavailable(F), { span: 'span-12' })}
      ${[0, 1, 2, 3].map(() => `<div class="card anim span-3" style="--i:${nextI()}"><div class="skeleton" style="height:72px;width:72px;border-radius:50%;margin:0 auto 14px"></div><div class="skeleton" style="height:14px;margin-bottom:8px"></div><div class="skeleton" style="height:40px"></div></div>`).join('')}
      ${lkMap()}</div>`;
    const T = F.team;
    const topId = F.leaderboard[0] && F.leaderboard[0].touches > 0 ? F.leaderboard[0].id : null;
    const STATUS_TXT = { field: 'In field', office: 'In office', leave: 'On leave', not_marked: 'Not marked' };
    const maxMonth = Math.max(0, ...F.reps.map(r => r.monthVisits));
    const repCards = F.leaderboard.map(r => {
      const ringColor = r.progress == null ? 'var(--text-3)' : r.progress >= 100 ? 'var(--good)' : r.onPace ? 'var(--accent)' : 'var(--warning)';
      return `<article class="rep anim${r.id === topId ? ' is-top' : ''}" style="--i:${nextI()}">
        ${r.id === topId ? '<span class="crown">TOP TODAY</span>' : ''}
        <div class="av-ring" style="--rc:${ringColor};--p:${r.progress == null ? 100 : Math.min(100, r.progress)}" data-tip="${esc(r.progress == null ? 'No monthly target set' : `${r.monthVisits} of ${r.monthTarget} visits this month (${r.progress}%)`)}">
          ${avatar(r, 72, `<span class="status-dot st-${esc(r.status)}"></span>`)}
        </div>
        <div><div class="rep-name">${esc(r.name)}</div><div class="rep-meta">${STATUS_TXT[r.status] || 'Not marked'} · ${r.lastType ? (r.lastType === 'visit' ? 'Visit' : 'Call') + ' ' : ''}${esc(UI.ago(Date.parse(r.lastAt)))}</div></div>
        <div class="rep-stats">
          <div class="rep-stat"><b>${cu(r.visits, 'int', `rep.${r.id}.v`)}</b><span>Visits</span></div>
          <div class="rep-stat"><b>${cu(r.calls, 'int', `rep.${r.id}.c`)}</b><span>Calls</span></div>
        </div>
        <div class="rep-prog">
          <div class="rep-prog-top"><span>${r.progress == null ? 'Visits this month' : 'Month target'}</span><b>${r.progress == null ? `${r.monthVisits}` : `${r.monthVisits}/${r.monthTarget}`}</b></div>
          ${r.progress == null
            // No target set: bar shows this rep's month against the team's best, so it still reads at a glance.
            ? meter(maxMonth ? (r.monthVisits / maxMonth) * 100 : 0, { color: 'var(--accent)' })
            : meter(r.progress, { pace: P.elapsedPct, color: ringColor, paceLabel: '' })}
        </div></article>`;
    }).join('');
    const repById = new Map(F.reps.map(r => [r.id, r]));
    const feedHtml = F.recent.length ? F.recent.map(a => {
      const rep = repById.get(a.repId) || { id: a.repId, name: a.repName };
      const typeIc = `<span class="feed-type ${a.type === 'visit' ? 'visit' : 'call'}">${icon(a.type === 'visit' ? 'visit' : 'call')}</span>`;
      return `<div class="feed-item" data-act="${esc(a.at + a.repId)}">${avatar(rep, 34, typeIc)}
        <div style="min-width:0"><div class="feed-title">${esc(a.repName || rep.name)}</div><div class="feed-sub">${a.type === 'visit' ? 'Visit' : 'Call'} · ${esc(a.label)}</div></div>
        <div class="feed-time">${UI.colomboTime(Date.parse(a.at))}</div></div>`;
    }).join('') : '<div class="faint" style="padding:12px 4px">No visits or calls logged yet today.</div>';
    const att = [
      { name: 'In field', value: T.inField, color: 'var(--good)' },
      { name: 'In office', value: T.inOffice, color: 'var(--s1)' },
      { name: 'On leave', value: T.onLeave, color: 'var(--warning)', darkInk: true },
      { name: 'Not marked', value: T.notMarked, color: 'var(--axis)' }
    ];
    const updated = F.generatedAt ? `Updated ${UI.colomboTime(F.generatedAt)} Sri Lanka time` : '';
    const live = F.stale ? `<span class="pill s-warning">${icon('alert')}DELAYED</span>` : F.state === 'error' ? `<span class="pill s-warning">${icon('alert')}RECONNECTING</span>` : `<span class="pill live">LIVE</span>`;
    return `<div class="grid">
      ${kpi({ ic: 'visit', label: 'Customer visits today', value: cu(T.visitsToday, 'int', 'f.visits'), color: 'var(--s3)', sub: `${F.activeToday} of ${T.activeReps} reps active today` })}
      ${kpi({ ic: 'call', label: 'Calls logged today', value: cu(T.callsToday, 'int', 'f.calls'), color: 'var(--s7)', sub: T.activeReps ? `${(T.callsToday / T.activeReps).toFixed(1)} per rep` : '' })}
      ${kpi({ ic: 'target', label: 'Monthly visit target', value: F.monthPct != null ? cu(F.monthPct, 'pct', 'f.month') : cu(T.visitsMonth, 'int', 'f.monthv'), color: 'var(--s1)',
        sub: F.monthPct != null ? `${T.visitsMonth} of ${T.targetVisits} · need ${Math.ceil(F.visitsNeededPerDay)}/day` : 'Approved visits this month (no target set)',
        meterHtml: F.monthPct != null ? meter(F.monthPct, { pace: P.elapsedPct }) : '' })}
      ${kpi({ ic: 'calendar', label: 'Assigned visits open', value: cu(T.assignmentsOpen, 'int', 'f.open'), color: T.assignmentsOverdue ? 'var(--critical)' : 'var(--s6)',
        sub: T.assignmentsOverdue ? `<span class="pill s-critical">${icon('critical')}${T.assignmentsOverdue} overdue</span>` : `<span class="pill s-good">${icon('check')}None overdue</span>` })}
      ${card('Sales team today', `<div class="reps">${repCards || '<div class="faint">No active reps in the feed.</div>'}</div>`, { span: 'span-8', sub: updated, right: live })}
      <div class="stack span-4">
        ${card('Attendance', `${seg(att, { format: v => `${v} reps` })}
          <div class="legend" style="margin-top:14px">${att.map(a => `<div class="legend-row"><span class="sw" style="--c:${a.color}"></span><span class="nm">${a.name}</span><span class="vl">${a.value}</span><span class="pc">${T.activeReps ? Math.round(a.value / T.activeReps * 100) : 0}%</span></div>`).join('')}</div>`, { span: '', sub: `${T.activeReps} active reps` })}
        ${card('Live activity', `<div class="feed">${feedHtml}</div>`, { span: '', sub: 'Latest visits and calls from the sales app' })}
      </div>
      ${lkMap()}
    </div>`;
  }

  // --------------------------------------------------------------- 4. Sales teams
  function sales(m) {
    const S = m.sales;
    const pMax = S.printer[0] ? S.printer[0].actual : 1;
    const tMax = S.toner[0] ? S.toner[0].value : 1;
    return `<div class="grid">
      ${kpi({ ic: 'box', label: 'Printer consumables sales', value: cu(S.printerTotal, 'lkr', 's.pc'), color: 'var(--s1)', sub: `${S.printer.length} sellers · top 3 = ${pct(S.printerTop3Share, 0)}` })}
      ${kpi({ ic: 'target', label: 'Printer consumables vs target', value: S.printerTarget ? cu(Analytics.pct(S.printerTotal, S.printerTarget), 'pct', 's.pcp') : '—', color: 'var(--s7)',
        sub: S.printerTarget ? `${lkr(S.printerTarget)} target across ${S.printerWithTarget} sellers` : 'No targets in the sheet', meterHtml: S.printerTarget ? meter(Analytics.pct(S.printerTotal, S.printerTarget), { pace: m.period.elapsedPct }) : '' })}
      ${kpi({ ic: 'sales', label: 'Toner sales value', value: cu(S.tonerTotal, 'lkr', 's.tn'), color: 'var(--s3)', sub: `${S.toner.length} sellers · top 3 = ${pct(S.tonerTop3Share, 0)}` })}
      ${kpi({ ic: 'box', label: 'Toner units sold', value: cu(S.tonerQty, 'int', 's.tq'), color: 'var(--s4)', sub: `Avg ${lkr(S.tonerAvgUnit)} per unit` })}
      ${card('Printer consumables leaderboard', `<div class="lb">${S.printer.slice(0, 10).map((r, i) => lbRow(r, i, {
        value: `${lkr(r.actual)}<small>${r.pct != null ? pct(r.pct) + ' of target' : 'no target'}</small>`,
        sub: r.target ? `Target ${lkr(r.target)}` : 'Target not set', share: (r.actual / pMax) * 100, color: 'var(--s1)'
      })).join('')}</div>`, { span: 'span-6', sub: `Top ${Math.min(10, S.printer.length)} of ${S.printer.length}` })}
      ${card('Toner sales leaderboard', `<div class="lb">${S.toner.slice(0, 10).map((r, i) => lbRow(r, i, {
        value: `${lkr(r.value)}<small>${r.qty} units</small>`, sub: `${pct(Analytics.pct(r.value, S.tonerTotal))} of toner sales`, share: (r.value / tMax) * 100, color: 'var(--s3)'
      })).join('')}</div>`, { span: 'span-6', sub: `Top ${Math.min(10, S.toner.length)} of ${S.toner.length}` })}
    </div>`;
  }

  // --------------------------------------------------------------- 5. Copier service
  function service(m) {
    const S = m.service, P = m.period;
    const tMax = S.techs[0] ? S.techs[0].total : 1;
    return `<div class="grid">
      ${kpi({ ic: 'service', label: 'Coordinators invoiced', value: cu(S.coordActual, 'lkr', 'sv.ca'), color: 'var(--s1)', sub: `${pct(S.coordPct)} of ${lkr(S.coordTarget)}`, meterHtml: meter(S.coordPct, { pace: P.elapsedPct }) })}
      ${kpi({ ic: 'team', label: 'Technician turnover', value: cu(S.techTotal, 'lkr', 'sv.tt'), color: 'var(--s3)', sub: `${S.techs.length} technicians · avg ${lkr(S.techAvg)}` })}
      ${kpi({ ic: 'invoice', label: 'Estimate turnover', value: cu(S.techEstimate, 'lkr', 'sv.te'), color: 'var(--s7)', sub: `${pct(Analytics.pct(S.techEstimate, S.techTotal), 0)} of technician turnover` })}
      ${kpi({ ic: 'calendar', label: 'AMC turnover', value: cu(S.techAmc, 'lkr', 'sv.ta'), color: 'var(--s4)', sub: `${pct(Analytics.pct(S.techAmc, S.techTotal), 0)} of technician turnover` })}
      ${card('Copier coordinators', bars(S.coordinators.map(c => ({
        name: c.name, sub: c.role ? (c.role === 'EST' ? 'Estimates' : 'AMC') : '', value: c.actual, target: c.target, color: 'var(--s1)',
        valueText: lkr(c.actual), subText: c.pct != null ? pct(c.pct) : 'no target',
        tip: `<b>${esc(c.name)}${c.role ? ' ' + c.role : ''}</b><br>${lkr(c.actual)} of ${lkr(c.target)}`
      }))), { span: 'span-6', sub: 'Bar = invoiced, tick = monthly target' })}
      ${card('Team leaders', bars(S.teamLeaders.map(t => ({
        name: t.name, value: t.actual, target: t.target, color: 'var(--s7)', valueText: lkr(t.actual), subText: pct(t.pct),
        tip: `<b>${esc(t.name)}</b><br>${lkr(t.actual)} of ${lkr(t.target)}`
      }))), { span: 'span-6', sub: 'Bar = invoiced, tick = monthly target' })}
      ${card('Top technicians', `<div class="lb">${S.techs.slice(0, 8).map((t, i) => lbRow(t, i, {
        value: `${lkr(t.total)}<small>${t.area}</small>`, sub: `Estimates ${lkr(t.estimate)} · AMC ${lkr(t.amc)}`, share: (t.total / tMax) * 100, color: 'var(--s3)'
      })).join('')}</div>`, { span: 'span-7', sub: `Top 8 of ${S.techs.length} by total turnover` })}
      ${card('Turnover by area', donut(topWithOther(S.areas, 'total', 6, 'area'), { format: lkr, center: `<div class="ring-value" style="font-size:22px">${S.areas.length}</div><div class="ring-label">areas</div>` }), { span: 'span-5' })}
    </div>`;
  }

  // --------------------------------------------------------------- 6. Pipeline & daily
  function pipeline(m) {
    const Pp = m.pipeline, Fu = m.followUps, P = m.period;
    const coordNames = Pp.gen.map(g => g.name);
    const genCols = Pp.genDates.map((d, di) => ({
      label: Analytics.shortDate(d),
      stack: Pp.gen.map((g, gi) => ({ value: (g.days[di] && g.days[di].count) || 0, color: series(gi) })),
      valueText: Pp.genByDay[di] ? Pp.genByDay[di].count : 0,
      tip: `<b>${esc(Analytics.shortDate(d))}</b><br>` + Pp.gen.map(g => `${esc(g.name)}: ${(g.days[di] && g.days[di].count) || 0}`).join('<br>')
    }));
    return `<div class="grid">
      ${kpi({ ic: 'invoice', label: 'Invoiced today', value: cu(Pp.todayTotal, 'lkr', 'p.today'), color: 'var(--s3)', sub: `AMC ${lkr(Pp.todayAmc)} · Estimates ${lkr(Pp.todayEstimate)}` })}
      ${kpi({ ic: 'calendar', label: 'AMC pending', value: cu(Pp.amcTotal, 'lkr', 'p.amc'), color: 'var(--s1)', sub: `${Pp.amc.length} coordinators` })}
      ${kpi({ ic: 'pipeline', label: 'Estimates pending', value: cu(Pp.estTotal, 'lkr', 'p.est'), color: 'var(--s7)', sub: `${Pp.est.length} coordinators` })}
      ${kpi({ ic: 'call', label: 'Follow-up calls', value: cu(Fu.pct, 'pct', 'fu.pct'), color: 'var(--s4)', sub: `${int(Fu.achieved)} of ${int(Fu.target)} · ${Fu.onPace} on pace`, meterHtml: meter(Fu.pct, { pace: P.elapsedPct }) })}
      ${card("Today's invoicing", bars(Pp.dailyCopier.map(d => ({ name: d.name, sub: d.role === 'EST' ? 'Estimates' : d.role === 'AMC' ? 'AMC' : '', value: d.value, color: 'var(--s3)', valueText: lkr(d.value) }))), { span: 'span-4', sub: 'Copier invoices by coordinator' })}
      ${card('AMC pending', bars(Pp.amc.map(d => ({ name: d.name, value: d.value, color: 'var(--s1)', valueText: lkr(d.value), subText: pct(Analytics.pct(d.value, Pp.amcTotal), 0) }))), { span: 'span-4', sub: lkr(Pp.amcTotal) + ' total' })}
      ${card('Estimates pending', bars(Pp.est.map(d => ({ name: d.name, value: d.value, color: 'var(--s7)', valueText: lkr(d.value), subText: pct(Analytics.pct(d.value, Pp.estTotal), 0) }))), { span: 'span-4', sub: lkr(Pp.estTotal) + ' total' })}
      ${card('Estimates generated per day', `${columns(genCols, { height: 200 })}
        <div class="legend inline" style="margin-top:14px">${coordNames.map((n, i) => `<div class="legend-row"><span class="sw" style="--c:${series(i)}"></span><span class="nm">${esc(n)}</span><span class="vl">${Pp.gen[i].mtd}</span></div>`).join('')}</div>`,
        { span: 'span-6', sub: `${Pp.genTotal} this month · ${Pp.genAvg.toFixed(1)} a day` })}
      ${card('Follow-up calls by coordinator', bars(Fu.list.map(r => ({
        name: r.name, value: r.pct, target: P.elapsedPct, color: 'var(--s4)', valueText: pct(r.pct, 0), subText: `${r.achieved}/${r.target}`,
        tip: `<b>${esc(r.name)}</b><br>${r.achieved} of ${r.target} calls · ${r.perDay}/day`
      })), { max: Math.max(100, ...Fu.list.map(r => r.pct)), compact: true }), { span: 'span-6', sub: 'Bar = achieved %, tick = month pace' })}
    </div>`;
  }

  // --------------------------------------------------------------- 7. Debtors & risk
  function debtors(m) {
    const Dt = m.debtors;
    const rows = Dt.departments.map(d => `<tr>
      <td><b>${esc(d.name)}</b></td><td class="r">${lkr(d.total)}</td><td class="r">${lkr(d.over90)}</td>
      <td class="r"><b>${pct(d.pct, 0)}</b></td><td style="width:34%">${seg([{ name: 'Current', value: d.current, color: 'var(--s1)' }, { name: 'Over 90', value: d.over90, color: 'var(--critical)' }], { format: lkr }).replace('class="seg"', 'class="seg" style="height:14px"')}</td></tr>`).join('');
    return `<div class="grid">
      ${card('', `<div class="hero"><div>
          <div class="hero-label">Total debtors</div>
          <div class="hero-value">${cu(Dt.total, 'lkr', 'dt.total')}</div>
          <div class="hero-of"><strong>${lkr(Dt.over90)}</strong> is over 90 days</div>
          <div class="hero-stats">
            <div class="mini"><div class="mini-k">Current</div><div class="mini-v">${lkr(Dt.current)}</div></div>
            <div class="mini"><div class="mini-k">Over 90 days</div><div class="mini-v">${lkr(Dt.over90)}</div></div>
            <div class="mini"><div class="mini-k">Largest exposure</div><div class="mini-v" style="font-size:15px">${esc(Dt.departments[0] ? Dt.departments[0].name : '—')}</div></div>
          </div></div>
          ${ring({ pct: Dt.pct, size: 190, stroke: 16, color: 'var(--critical)', gradient: false, center: `<div class="ring-value" style="font-size:36px">${cu(Dt.pct, 'pct', 'dt.pct')}</div>`, label: 'over 90 days' })}
        </div>`, { span: 'span-8' })}
      ${card('Who holds the overdue debt', donut(topWithOther(Dt.departments, 'over90', 5), { format: lkr, size: 150, stroke: 20 }), { span: 'span-4' })}
      ${card('Debtors by department', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Department</th><th class="r">Total</th><th class="r">Over 90</th><th class="r">Ratio</th><th>Current vs over 90</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="legend inline" style="margin-top:12px"><div class="legend-row"><span class="sw" style="--c:var(--s1)"></span><span class="nm">Current</span></div><div class="legend-row"><span class="sw" style="--c:var(--critical)"></span><span class="nm">Over 90 days</span></div></div>`,
        { span: 'span-12', sub: 'Sorted by overdue amount' })}
    </div>`;
  }

  // --------------------------------------------------------------- 8. Champions
  function champions(m) {
    if (!m.champions.length) return `<div class="grid">${card('', '<div class="empty"><h3>No champions yet</h3><p>Rankings appear as soon as data arrives.</p></div>')}</div>`;
    return `<div class="champs">${m.champions.map(c => `
      <article class="champ anim" style="--i:${nextI()}">
        <div class="champ-cat">${esc(c.category)}</div>
        <div class="champ-row">
          ${c.rep ? avatar(c.rep, 54) : c.kind === 'division' ? `<div class="medal">${icon('revenue')}</div>` : `<div class="medal">${icon('medal')}</div>`}
          <div style="min-width:0"><div class="champ-name">${esc(c.name)}</div><div class="champ-detail">${esc(c.detail)}</div></div>
        </div>
        <div class="champ-value">${esc(c.value)}</div>
      </article>`).join('')}</div>`;
  }

  // --------------------------------------------------------------- 9. Insights
  function insights(m) {
    const groups = ['critical', 'warning', 'good', 'info'];
    const counts = Object.fromEntries(groups.map(g => [g, m.insights.filter(i => i.severity === g).length]));
    return `<div class="grid">
      ${groups.map((g, gi) => kpi({ ic: sevIcon[g], label: { critical: 'Critical', warning: 'Watch closely', good: 'Going well', info: 'Good to know' }[g], value: cu(counts[g], 'int', 'ins.' + g),
        color: Viz.statusColor(g), sub: `${counts[g]} of ${m.insights.length} findings` })).join('')}
      ${card('All findings', `<div class="insights">${m.insights.map(it => insightCard(it)).join('')}</div>`,
        { span: 'span-12', sub: 'Generated automatically from Google Sheets and the sales app every time the data changes' })}
    </div>`;
  }

  // --------------------------------------------------------------- About (never in the slideshow)
  function about(m) {
    const D = window.DashboardData || {};
    const s = D.sheetsSyncState || {};
    const f = D.salesActivity || {};
    const sheetsOk = !!s.lastSuccessTimestamp;
    const feedOk = f.state === 'live' && f.feed;
    const status = (ok, text) => `<span class="pill ${ok ? 's-good' : 's-warning'}">${icon(ok ? 'check' : 'alert')}${esc(text)}</span>`;
    const features = [
      ['field', 'Live sales app', 'Visits, calls, attendance and photos from the field team, every 45 seconds.'],
      ['pipeline', 'Live Google Sheets', `${s.totalGids || 14} worksheets read every 60 seconds. No manual updates.`],
      ['insights', 'Auto-analysis', 'Pace, month-end forecast, required run-rate, champions and alerts worked out on every refresh.'],
      ['overview', 'Any screen', 'Boardroom TVs, desktops, tablets and phones. Dark and light themes.']
    ];
    return `<div class="about">
      <section class="card about-hero anim" style="--i:${nextI()}">
        <div class="about-glow" aria-hidden="true"></div>
        <div class="about-photo">
          <div class="about-ring" aria-hidden="true"></div>
          <img src="assets/images/developer_photo.jpg" alt="Thusitha Dhananjaya" onerror="this.closest('.about-photo').classList.add('no-photo')">
          <span class="about-initials" aria-hidden="true">TD</span>
        </div>
        <div class="about-id">
          <div class="about-badge">Designed &amp; developed by</div>
          <h2 class="about-name">Thusitha Dhananjaya</h2>
          <div class="about-role">Enterprise Systems Architect &amp; Full-Stack Engineer</div>
          <div class="about-org"><img src="assets/images/metrologo.png" alt="">Metropolitan Technologies (Pvt) Ltd</div>
          <p class="about-bio">Metropolitan Management Intelligence brings Google Sheets and the sales team's mobile app together on one live screen, and analyses it automatically so management sees where the month stands at a glance.</p>
          <button class="about-back" data-go="overview">${icon('play')}Back to the live dashboard</button>
        </div>
      </section>
      <div class="about-features">${features.map(([ic, t, d]) => `
        <article class="card about-feature anim" style="--i:${nextI()}">
          <div class="kpi-icon">${icon(ic)}</div><h3>${t}</h3><p>${d}</p></article>`).join('')}</div>
      ${card('System status', `<div class="about-status">
          <div><span class="k">Google Sheets</span>${status(sheetsOk, sheetsOk ? `${s.successCount || ''}${s.totalGids ? '/' + s.totalGids : ''} tabs · ${UI.secondsAgo(s.lastSuccessTimestamp)}` : 'Connecting')}</div>
          <div><span class="k">Sales app</span>${status(feedOk, feedOk ? 'Live' : (f.error ? 'Waiting for access' : 'Connecting'))}</div>
          <div><span class="k">Reporting period</span><b>${m ? esc(m.period.monthName + ' ' + m.period.year) : '—'}</b></div>
          <div><span class="k">Pages in slideshow</span><b>${PAGES.filter(p => !p.static).length}</b></div>
        </div>`, { span: '', sub: 'This page stays put: the slideshow never shows it and never moves away from it.' })}
    </div>`;
  }

  const PAGES = [
    { id: 'overview', title: 'Command Center', eyebrow: 'Live overview', icon: 'overview', render: overview },
    { id: 'field', title: 'Field Sales', eyebrow: 'Sales app · live', icon: 'field', render: field, live: true },
    { id: 'revenue', title: 'Revenue & Divisions', eyebrow: 'CSBM projection', icon: 'revenue', render: revenue },
    { id: 'sales', title: 'Sales Teams', eyebrow: 'Consumables & toner', icon: 'sales', render: sales },
    { id: 'service', title: 'Copier Service', eyebrow: 'Coordinators & technicians', icon: 'service', render: service },
    { id: 'pipeline', title: 'Pipeline & Daily', eyebrow: 'AMC, estimates & follow-ups', icon: 'pipeline', render: pipeline },
    { id: 'debtors', title: 'Debtors & Risk', eyebrow: 'Collections', icon: 'debtors', render: debtors },
    { id: 'champions', title: 'Champions', eyebrow: 'Auto-ranked from live data', icon: 'champions', render: champions },
    { id: 'insights', title: 'Insights', eyebrow: 'Auto-analysis', icon: 'insights', render: insights },
    // static: reachable from the sidebar only; the slideshow skips it and never leaves it on its own.
    { id: 'about', title: 'About', eyebrow: 'System & developer', icon: 'info', render: about, static: true }
  ];
  const SLIDES = PAGES.filter(p => !p.static).length; // slides are always the first SLIDES entries

  function render(page, m) { idx = 0; return `<div class="view">${page.render(m)}</div>`; }

  return { PAGES, SLIDES, render };
})();

if (typeof window !== 'undefined') window.Views = Views;
