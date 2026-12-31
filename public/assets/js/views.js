/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - views
 * Ten pages rendered from the analysed model (Analytics.analyze). Nothing is
 * typed in: every figure, ranking, champion and sentence comes from the data.
 */

const Views = (() => {
  const { esc, lkr, pct, int, icon, avatar, cu } = UI;
  const { ring, bars, columns, donut, seg, meter, series } = Viz;

  // --------------------------------------------------------------- building blocks
  let idx = 0; // stagger counter, reset per render
  const nextI = () => idx++;

  // A sheet list exists only once its tab has been read, so nothing is shown as a figure before that.
  const ready = needs => !needs || needs.every(k => Array.isArray(DashboardData[k]));
  const WAITING = '<div class="waiting">Waiting for data</div>';

  function card(title, body, { span = 'span-12', sub = '', right = '', cls = '', needs = null, waitTitle = '' } = {}) {
    if (!ready(needs)) { title = title || waitTitle; body = WAITING; sub = ''; right = ''; }
    return `<section class="card anim ${span} ${cls}" style="--i:${nextI()}">
      ${title ? `<header class="card-h"><div><h3 class="card-title">${title}</h3>${sub ? `<div class="card-sub">${sub}</div>` : ''}</div>${right ? `<div class="right">${right}</div>` : ''}</header>` : ''}
      ${body}</section>`;
  }

  function kpi({ ic, label, value, sub = '', color = 'var(--accent)', meterHtml = '', span = 'span-3', tip = '', needs = null }) {
    if (!ready(needs)) { value = '—'; sub = 'Waiting for data'; meterHtml = ''; tip = ''; }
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

  // attention: work not done, so a warning sign instead of a place or medal
  function lbRow(r, i, { value, sub = '', share = null, color = 'var(--accent)', person = null, attention = false }) {
    const rk = i < 3 ? ` r${i + 1}` : '';
    return `<div class="lb-row anim" style="--i:${nextI()}">
      ${attention ? `<span class="rank warn" style="--c:${color}">${icon('alert')}</span>` : `<span class="rank${rk}">${i + 1}</span>`}
      ${avatar(person || r, 36)}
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
    const invoicedOn = esc(Pp.invoiceDay);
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
        </div>`, { span: 'span-8', needs: ['csbmProjectionList'], waitTitle: 'CSBM revenue' })}
      <div class="stack span-4">
        ${fieldCard}
        ${card('Debt over 90 days', `
          <div style="display:flex;align-items:baseline;gap:10px"><div class="kpi-value">${cu(Dt.over90, 'lkr', 'dt.o90')}</div><span class="muted">${pct(Dt.pct)} of ${lkr(Dt.total)}</span></div>
          <div style="margin-top:12px">${seg([{ name: 'Current', value: Dt.current, color: 'var(--s1)' }, { name: 'Over 90 days', value: Dt.over90, color: 'var(--critical)' }], { format: lkr })}</div>
          <div class="legend inline" style="margin-top:10px"><div class="legend-row"><span class="sw" style="--c:var(--s1)"></span><span class="nm">Current</span></div><div class="legend-row"><span class="sw" style="--c:var(--critical)"></span><span class="nm">Over 90 days</span></div></div>`, { span: '', needs: ['csbmDebtorsList'] })}
      </div>

      ${kpi({ ic: 'invoice', needs: ['dailyCopierInvoicedList', 'csbmProjectionList'], label: `Copier invoiced on ${invoicedOn}`, value: cu(Pp.todayTotal, 'lkr', 'p.today'), color: 'var(--s3)',
        sub: Pp.copierRequired ? `Need ~${lkr(Pp.copierRequired)}/day · <b>${pct(Pp.todayVsRequired, 0)}</b> of it` : 'AMC + estimate invoices',
        meterHtml: Pp.copierRequired ? meter(Pp.todayVsRequired, { color: 'var(--s3)' }) : '' })}
      ${kpi({ ic: 'pipeline', needs: ['amcPendingList', 'estimatePendingList'], label: 'Pending AMC + estimates', value: cu(Pp.pendingTotal, 'lkr', 'p.pending'), color: 'var(--s7)',
        sub: `AMC ${lkr(Pp.amcTotal)} · Estimates ${lkr(Pp.estTotal)}` })}
      ${kpi({ ic: 'service', needs: ['copierCoordinatorsList'], label: 'Copier coordinators vs target', value: cu(m.service.coordPct, 'pct', 's.coord'), color: 'var(--s1)',
        sub: `${lkr(m.service.coordActual)} of ${lkr(m.service.coordTarget)}`, meterHtml: meter(m.service.coordPct, { pace: P.elapsedPct }) })}
      ${kpi({ ic: 'calendar', needs: ['dailyGenerateEstimateList'], label: 'Estimates generated', value: cu(Pp.genTotal, 'int', 'p.gen'), color: 'var(--s4)',
        sub: Pp.genLatest ? `${Pp.genLatest.count} on ${Analytics.shortDate(Pp.genLatest.date)} · ${Pp.genAvg.toFixed(1)}/day avg` : 'Month to date' })}

      ${card('Divisions vs projection', bars(divs.map(d => ({
        name: d.name, value: d.pct || 0, target: P.elapsedPct, color: 'var(--accent)',
        valueText: pct(d.pct), subText: lkr(d.actual),
        tip: `<b>${esc(d.name)}</b><br>${lkr(d.actual)} of ${lkr(d.projection)} (${pct(d.pct)})<br>Gap ${lkr(d.gap)}`
      })), { max: maxPct }), { span: 'span-7', needs: ['csbmProjectionList'], sub: `Bar = achieved %, tick = where the month is today (${pct(P.elapsedPct, 0)})` })}
      ${card('What needs attention', m.insights.length ? `<div class="stack" style="gap:10px">${m.insights.slice(0, 4).map(it => insightCard(it, true)).join('')}</div>` : WAITING,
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
          </div></div>`, { span: 'span-4', needs: ['csbmProjectionList'], sub: paceLabel(m) })}
      ${card('Division scorecard', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Division</th><th class="r">Projection</th><th class="r">Actual</th><th class="r">Achieved</th><th class="r">Gap</th><th class="r">Share</th><th>Pace</th></tr></thead><tbody>${rows}</tbody></table></div>`,
        { span: 'span-8', needs: ['csbmProjectionList'], sub: 'Pace compares each division with the share of the month that has passed' })}
      ${lastDayCard(m, 'span-12')}
      ${card('Revenue contribution', donut(topWithOther(divs, 'actual', 6), { format: lkr, center: `<div class="ring-value" style="font-size:22px">${lkr(R.actual)}</div><div class="ring-label">total</div>` }), { span: 'span-6', needs: ['csbmProjectionList'], sub: 'Share of month-to-date actual' })}
      ${card('Gap to projection', bars([...divs].filter(d => d.gap > 0).sort((a, b) => b.gap - a.gap).map(d => ({
        name: d.name, value: d.gap, color: 'var(--s2)', valueText: lkr(d.gap), subText: `${pct(100 - (d.pct || 0), 0)} left`,
        tip: `<b>${esc(d.name)}</b><br>Needs ${lkr(P.daysLeft ? d.gap / P.daysLeft : d.gap)} a day`
      }))), { span: 'span-6', needs: ['csbmProjectionList'], sub: `Still to invoice before ${P.monthName} ends` })}
    </div>`;
  }

  // Every department on its own last invoiced day, so a department that invoiced nothing on the newest day is not shown as 0.
  const lastDayCard = (m, span) => card('Last day invoiced by department', bars(m.pipeline.lastDay.map(d => ({
    name: d.name, sub: d.dayText, value: d.value, color: 'var(--s3)', valueText: lkr(d.value),
    tip: `<b>${esc(d.name)}</b><br>${lkr(d.value)} on ${esc(d.dayText)}`
  }))), { span, needs: ['departmentInvoicedList'], sub: "Each department's own last invoiced day" });

  // --------------------------------------------------------------- 3. Field sales (live app)
  // --------------------------------------------------------------- Sri Lanka visit map
  // Every visit logged this month with a GPS position, pinned where it happened
  // (FieldMap in field-map.js draws and animates the pins; hover or tap a pin
  // for the customer, purpose, notes and photo). App.renderPage keeps this card,
  // the map and the user's zoom across data refreshes; FieldMap updates the
  // numbers in place.
  function lkMap() {
    const stats = [['today', 'Visits pinned today', 'var(--s3)'], ['month', 'Pinned this month', 'var(--s1)'], ['reps', 'Sales people on map', 'var(--s7)'], ['nogps', 'Visits without GPS', 'var(--text-3)']];
    return card('', `<div class="lk-wrap">
        <div class="lk-copy">
          <span class="lk-soon"><span class="lk-soon-dot"></span>Live visit map</span>
          <h3 class="lk-title">Field sales map</h3>
          <p class="lk-lead">Each customer visit from the sales app, pinned where it happened. Point at a pin, or tap it, to see who went, why, what was done and the photo taken there.</p>
          <div class="lk-stats">${stats.map(([k, t, c], i) => `<div class="lk-stat" style="--k:${i};--c:${c}"><b data-lk-stat="${k}">–</b><span>${t}</span></div>`).join('')}</div>
          <div class="lk-filter seg-ctl" role="group" aria-label="Show visits from">
            <button data-lk-filter="today">Today</button><button data-lk-filter="month">This month</button>
          </div>
          <div class="lk-legend">
            <span><i class="lk-lg approved"></i>Approved</span><span><i class="lk-lg pending"></i>Awaiting review</span><span><i class="lk-lg today"></i>Today (photo pin)</span><span><i class="lk-lg dot"></i>Earlier this month</span>
          </div>
          <div class="lk-status" data-lk-status><span class="lk-bar"><span></span></span><span data-lk-status-text>Loading visit locations from the sales app…</span></div>
        </div>
        <div class="lk-frame">
          <div class="lk-map">
            <div class="lk-map-el" aria-label="Map of Sri Lanka with visit pins"></div>
            <div class="lk-badge" aria-hidden="true"><span class="lk-badge-dot"></span><span data-lk-badge>Live visits</span></div>
          </div>
        </div>
      </div>`, { span: 'span-12', cls: 'lk-card' });
  }

  function field(m) {
    const F = m.field, P = m.calendar;
    if (!F.available) return `<div class="grid">${lkMap()}${card('', fieldUnavailable(F), { span: 'span-12' })}
      ${[0, 1, 2, 3].map(() => `<div class="card anim span-3" style="--i:${nextI()}"><div class="skeleton" style="height:72px;width:72px;border-radius:50%;margin:0 auto 14px"></div><div class="skeleton" style="height:14px;margin-bottom:8px"></div><div class="skeleton" style="height:40px"></div></div>`).join('')}</div>`;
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
      // The feed has no customer; the visit log logged at the same moment does.
      const v = a.type === 'visit' && window.VisitStore ? VisitStore.matchActivity(a.repId, a.at) : null;
      const onMap = v && Number.isFinite(v.latitude) && Number.isFinite(v.longitude);
      return `<div class="feed-item${onMap ? ' has-pin' : ''}" data-act="${esc(a.at + a.repId)}"${onMap ? ` data-visit="${esc(v.id)}" title="Show on the map"` : ''}>${avatar(rep, 34, typeIc)}
        <div style="min-width:0"><div class="feed-title">${esc(a.repName || rep.name)}</div>
          ${v && v.customer ? `<div class="feed-cust">${icon('sales')}<span>${esc(v.customer)}</span></div>` : ''}
          <div class="feed-sub">${a.type === 'visit' ? 'Visit' : 'Call'} · ${esc(a.label)}</div></div>
        <div class="feed-time">${UI.colomboTime(Date.parse(a.at))}${onMap ? `<span class="feed-pin">${icon('visit')}</span>` : ''}</div></div>`;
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
      ${lkMap()}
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
        ${card('Live activity', `<div class="feed">${feedHtml}</div>`, { span: '', sub: 'Latest visits and calls, with the customer visited' })}
      </div>
    </div>`;
  }

  // --------------------------------------------------------------- 4. Sales teams
  function sales(m) {
    const S = m.sales;
    const pMax = S.printer[0] ? S.printer[0].actual : 1;
    const tMax = S.toner[0] ? S.toner[0].value : 1;
    return `<div class="grid">
      ${kpi({ ic: 'box', needs: ['printerConsumablesList'], label: 'Printer consumables sales', value: cu(S.printerTotal, 'lkr', 's.pc'), color: 'var(--s1)', sub: `${S.printer.length} sellers · top 3 = ${pct(S.printerTop3Share, 0)}` })}
      ${kpi({ ic: 'target', needs: ['printerConsumablesList'], label: 'Printer consumables vs target', value: S.printerTarget ? cu(Analytics.pct(S.printerTotal, S.printerTarget), 'pct', 's.pcp') : '—', color: 'var(--s7)',
        sub: S.printerTarget ? `${lkr(S.printerTarget)} target across ${S.printerWithTarget} sellers` : 'No targets in the sheet', meterHtml: S.printerTarget ? meter(Analytics.pct(S.printerTotal, S.printerTarget), { pace: m.period.elapsedPct }) : '' })}
      ${kpi({ ic: 'sales', needs: ['tonerSalesList'], label: 'Toner sales value', value: cu(S.tonerTotal, 'lkr', 's.tn'), color: 'var(--s3)', sub: `${S.toner.length} sellers · top 3 = ${pct(S.tonerTop3Share, 0)}` })}
      ${kpi({ ic: 'box', needs: ['tonerSalesList'], label: 'Toner units sold', value: cu(S.tonerQty, 'int', 's.tq'), color: 'var(--s4)', sub: `Avg ${lkr(S.tonerAvgUnit)} per unit` })}
      ${card('Printer consumables leaderboard', `<div class="lb">${S.printer.slice(0, 10).map((r, i) => lbRow(r, i, {
        value: `${lkr(r.actual)}<small>${r.pct != null ? pct(r.pct) + ' of target' : 'no target'}</small>`,
        sub: r.target ? `Target ${lkr(r.target)}` : 'Target not set', share: (r.actual / pMax) * 100, color: 'var(--s1)'
      })).join('')}</div>`, { span: 'span-6', needs: ['printerConsumablesList'], sub: `Top ${Math.min(10, S.printer.length)} of ${S.printer.length}` })}
      ${card('Toner sales leaderboard', `<div class="lb">${S.toner.slice(0, 10).map((r, i) => lbRow(r, i, {
        value: `${lkr(r.value)}<small>${r.qty} units</small>`, sub: `${pct(Analytics.pct(r.value, S.tonerTotal))} of toner sales`, share: (r.value / tMax) * 100, color: 'var(--s3)'
      })).join('')}</div>`, { span: 'span-6', needs: ['tonerSalesList'], sub: `Top ${Math.min(10, S.toner.length)} of ${S.toner.length}` })}
    </div>`;
  }

  // --------------------------------------------------------------- 5. Copier service
  function service(m) {
    const S = m.service, P = m.period;
    const tMax = S.techs[0] ? S.techs[0].total : 1;
    return `<div class="grid">
      ${kpi({ ic: 'service', needs: ['copierCoordinatorsList'], label: 'Coordinators invoiced', value: cu(S.coordActual, 'lkr', 'sv.ca'), color: 'var(--s1)', sub: `${pct(S.coordPct)} of ${lkr(S.coordTarget)}`, meterHtml: meter(S.coordPct, { pace: P.elapsedPct }) })}
      ${kpi({ ic: 'team', needs: ['copierTechniciansList'], label: 'Technician turnover', value: cu(S.techTotal, 'lkr', 'sv.tt'), color: 'var(--s3)', sub: `${S.techs.length} technicians · avg ${lkr(S.techAvg)}` })}
      ${kpi({ ic: 'invoice', needs: ['copierTechniciansList'], label: 'Estimate turnover', value: cu(S.techEstimate, 'lkr', 'sv.te'), color: 'var(--s7)', sub: `${pct(Analytics.pct(S.techEstimate, S.techTotal), 0)} of technician turnover` })}
      ${kpi({ ic: 'calendar', needs: ['copierTechniciansList'], label: 'AMC turnover', value: cu(S.techAmc, 'lkr', 'sv.ta'), color: 'var(--s4)', sub: `${pct(Analytics.pct(S.techAmc, S.techTotal), 0)} of technician turnover` })}
      ${card('Copier coordinators', bars(S.coordinators.map(c => ({
        person: c, name: c.name, sub: c.role ? (c.role === 'EST' ? 'Estimates' : 'AMC') : '', value: c.actual, target: c.target, color: 'var(--s1)',
        valueText: lkr(c.actual), subText: c.pct != null ? pct(c.pct) : 'no target',
        tip: `<b>${esc(c.name)}${c.role ? ' ' + c.role : ''}</b><br>${lkr(c.actual)} of ${lkr(c.target)}`
      }))), { span: 'span-6', needs: ['copierCoordinatorsList'], sub: 'Bar = invoiced, tick = monthly target' })}
      <div class="stack span-6">
        ${card('Team leaders', bars(S.teamLeaders.map(t => ({
          person: t, name: t.name, value: t.actual, target: t.target, color: 'var(--s7)', valueText: lkr(t.actual), subText: pct(t.pct),
          tip: `<b>${esc(t.name)}</b><br>${lkr(t.actual)} of ${lkr(t.target)}`
        }))), { span: '', needs: ['copierTeamLeadersList'], sub: 'Bar = invoiced, tick = monthly target' })}
        ${S.workshop ? card('IPSS Workshop', `<div style="display:flex;align-items:center;gap:14px;margin-bottom:22px">${avatar(S.workshop, 46)}
            <div style="flex:1;min-width:0"><div class="lb-name">${esc(S.workshop.name)}</div><div class="lb-sub">Target ${lkr(S.workshop.target)}</div></div>
            <div class="lb-val" style="font-size:20px">${cu(S.workshop.actual, 'lkr', 'sv.ws')}<small>${pct(S.workshop.pct)} of target</small></div></div>
          ${meter(S.workshop.pct, { pace: P.elapsedPct, color: 'var(--s4)' })}`, { span: '', sub: 'Own target, separate from the field team leaders' }) : ''}
      </div>
      ${card('Top technicians', `<div class="lb">${S.techs.slice(0, 8).map((t, i) => lbRow(t, i, {
        value: `${lkr(t.total)}<small>${t.area}</small>`, sub: `Estimates ${lkr(t.estimate)} · AMC ${lkr(t.amc)}`, share: (t.total / tMax) * 100, color: 'var(--s3)'
      })).join('')}</div>`, { span: 'span-7', needs: ['copierTechniciansList'], sub: `Top 8 of ${S.techs.length} by total turnover` })}
      ${card('Turnover by area', donut(topWithOther(S.areas, 'total', 6, 'area'), { format: lkr, center: `<div class="ring-value" style="font-size:22px">${S.areas.length}</div><div class="ring-label">areas</div>` }), { span: 'span-5', needs: ['copierTechniciansList'] })}
    </div>`;
  }

  // --------------------------------------------------------------- Field service engineers
  // The map cards are kept across data refreshes; EngineerMap (engineer-map.js) shows one engineer after another in each.
  function engineersMap(g) {
    const stats = [['people', 'Technicians', 'var(--s1)'], ['jobs', 'Jobs closed', 'var(--s3)'], ['map', 'On the map', 'var(--s7)']];
    return card('', `<div class="em-wrap">
        <div class="em-top"><div><span class="lk-soon"><span class="lk-soon-dot"></span>Last working day</span><h3 class="lk-title">${esc(g.title)}</h3></div>
          <div class="lk-stats em-stats">${stats.map(([k, t, c], i) => `<div class="lk-stat" style="--k:${i};--c:${c}"><b data-em-stat="${k}">–</b><span>${t}</span></div>`).join('')}</div></div>
        <div class="lk-frame"><div class="lk-map">
          <div class="lk-map-el em-map-el" data-em-group="${g.id}" aria-label="Map of Sri Lanka with the closed jobs of the ${esc(g.title)}"></div>
          <div class="lk-badge" aria-hidden="true"><span class="lk-badge-dot"></span><span data-em-badge>Technicians</span></div>
        </div></div>
        <div class="em-card" data-em-card></div>
        <p class="em-note"><span data-em-noplace></span>The reports have no visit times: the order of places is the shortest way, and the distance is an estimate between the machines' recorded locations.</p>
      </div>`, { span: 'span-6', cls: ready(['technicianVisitsList']) ? 'lk-card' : '', needs: ['technicianVisitsList'], waitTitle: esc(g.title) });
  }

  // Departments side by side, each with its own summary and its own people.
  const DEPT_ROWS = 8;
  function deptColumns(cols) {
    return `<div class="dept-cols">${cols.map(d => `<div class="dept-col" style="--c:${d.color}">
        <div class="dept-sum"><div class="dept-name">${esc(d.department)}</div><div class="dept-n">${int(d.total)}<small>${d.label}</small></div>
          ${d.share == null ? '' : `<div class="dept-bar"><span style="width:${Math.min(100, d.share)}%"></span></div>`}<div class="dept-note">${d.note}</div></div>
        <div class="lb">${d.rows.slice(0, DEPT_ROWS).join('') || '<div class="dept-more">Nothing waiting</div>'}</div>
        ${d.rows.length > DEPT_ROWS ? `<div class="dept-more">and ${d.rows.length - DEPT_ROWS} more</div>` : ''}</div>`).join('')}</div>`;
  }

  function engineers(m) {
    const E = m.engineers, B = E.breakdowns, V = E.services;
    const share = (a, b) => pct(Analytics.pct(a, b), 0);
    const people = n => `${n} technician${n === 1 ? '' : 's'}`;
    const oldCard = (title, O, color, label, line) => card(title, deptColumns(O.departments.map(d => ({
      department: d.department, total: d.total, label, color, share: d.received ? d.closed / d.received * 100 : null,
      note: `${int(d.closed)} of ${int(d.received)} closed (${share(d.closed, d.received)})<br>${d.list.length ? `${people(d.list.length)} · oldest ${int(d.oldest)} days` : 'Nothing waiting'}`,
      rows: d.list.map((r, i) => lbRow(r, i, { value: int(r.count), sub: `${line(r)} · oldest ${int(r.oldest)} days`, share: (r.count / d.list[0].count) * 100, color, attention: true }))
    }))), { span: 'span-12', needs: ['technicianOldJobsList'], sub: 'Needs attention · received in the last 30 days · each department on its own' });
    return `<div class="grid">
      ${E.maps.map(engineersMap).join('')}
      ${kpi({ ic: 'check', needs: ['technicianVisitsList'], label: `Jobs closed on ${esc(E.newestDay || 'the last day')}, all departments`, value: cu(E.newestJobs, 'int', 'e.new'), color: 'var(--s3)', sub: `By ${E.newestPeople} engineers`, span: 'span-4' })}
      ${kpi({ ic: 'alert', needs: ['technicianOldJobsList'], label: 'Breakdowns waiting 8-30 days, all departments', value: cu(B.total, 'int', 'e.bd'), color: 'var(--critical)', sub: `${int(B.closed)} of ${int(B.received)} closed in 30 days (${share(B.closed, B.received)})`, span: 'span-4' })}
      ${kpi({ ic: 'clock', needs: ['technicianOldJobsList'], label: 'Service jobs not closed, 30 days, all departments', value: cu(V.total, 'int', 'e.sv'), color: 'var(--warning)', sub: `${int(V.closed)} of ${int(V.received)} closed in 30 days (${share(V.closed, V.received)})`, span: 'span-4' })}
      ${oldCard('Breakdowns not closed after 1 week', B, 'var(--critical)', 'breakdowns waiting', r => `closed ${int(r.closed)} of ${int(r.received)}`)}
      ${oldCard('Service jobs not closed', V, 'var(--warning)', 'services waiting', r => `over 1 week: ${int(r.overWeek)}`)}
      ${card('Jobs closed on the last working day', deptColumns(E.dayDepartments.map(d => {
        const list = [...d.list].sort((a, b) => b.jobs.length - a.jobs.length);
        return { department: d.department, total: d.jobs, label: 'jobs closed', color: 'var(--s3)', share: null, note: people(list.length),
          rows: list.map((g, i) => lbRow(g, i, { value: g.jobs.length, sub: `${esc(g.dayText)}${g.avgTaken == null ? '' : ` · avg ${g.avgTaken.toFixed(1)} days from call`}`, share: (g.jobs.length / list[0].jobs.length) * 100, color: 'var(--s3)' })) };
      })), { span: 'span-12', needs: ['technicianVisitsList'], sub: 'Each technician\'s own last working day, by department' })}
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
      ${kpi({ ic: 'invoice', needs: ['dailyCopierInvoicedList', 'dailyAmcInvoicedList', 'dailyEstimateInvoicedList'], label: `Copier invoiced on ${esc(Pp.invoiceDay)}`, value: cu(Pp.todayTotal, 'lkr', 'p.today'), color: 'var(--s3)', sub: `AMC ${lkr(Pp.todayAmc)} · Estimates ${lkr(Pp.todayEstimate)}` })}
      ${kpi({ ic: 'calendar', needs: ['amcPendingList'], label: 'AMC pending', value: cu(Pp.amcTotal, 'lkr', 'p.amc'), color: 'var(--s1)', sub: `${Pp.amc.length} coordinators` })}
      ${kpi({ ic: 'pipeline', needs: ['estimatePendingList'], label: 'Estimates pending', value: cu(Pp.estTotal, 'lkr', 'p.est'), color: 'var(--s7)', sub: `${Pp.est.length} coordinators` })}
      ${kpi({ ic: 'call', needs: ['followUpCallsList'], label: 'Follow-up calls', value: cu(Fu.pct, 'pct', 'fu.pct'), color: 'var(--s4)', sub: `${int(Fu.achieved)} of ${int(Fu.target)} · ${Fu.onPace} on pace`, meterHtml: meter(Fu.pct, { pace: P.elapsedPct }) })}
      ${card('Copier invoiced by coordinator', bars([...Pp.dailyAmc, ...Pp.dailyEstimate].sort((a, b) => b.value - a.value).map(d => ({ person: d, name: d.name, sub: d.role === 'EST' ? 'Estimates' : d.role === 'AMC' ? 'AMC' : '', value: d.value, color: 'var(--s3)', valueText: lkr(d.value) }))), { span: 'span-4', needs: ['dailyAmcInvoicedList', 'dailyEstimateInvoicedList'], sub: `Last invoiced day: ${esc(Pp.invoiceDay)}` })}
      ${card('AMC pending', bars(Pp.amc.map(d => ({ person: d, name: d.name, value: d.value, color: 'var(--s1)', valueText: lkr(d.value), subText: pct(Analytics.pct(d.value, Pp.amcTotal), 0) }))), { span: 'span-4', needs: ['amcPendingList'], sub: lkr(Pp.amcTotal) + ' total' })}
      ${card('Estimates pending', bars(Pp.est.map(d => ({ person: d, name: d.name, value: d.value, color: 'var(--s7)', valueText: lkr(d.value), subText: pct(Analytics.pct(d.value, Pp.estTotal), 0) }))), { span: 'span-4', needs: ['estimatePendingList'], sub: lkr(Pp.estTotal) + ' total' })}
      ${card('Estimates generated per day', `${columns(genCols, { height: 200 })}
        <div class="legend inline" style="margin-top:14px">${coordNames.map((n, i) => `<div class="legend-row"><span class="sw" style="--c:${series(i)}"></span>${UI.staffPhoto(Pp.gen[i], 24)}<span class="nm">${esc(n)}</span><span class="vl">${Pp.gen[i].mtd}</span></div>`).join('')}</div>`,
        { span: 'span-6', needs: ['dailyGenerateEstimateList'], sub: `${Pp.genTotal} this month · ${Pp.genAvg.toFixed(1)} a day` })}
      ${card('Follow-up calls by coordinator', bars(Fu.list.map(r => ({
        person: r, name: r.name, value: r.pct, target: P.elapsedPct, color: 'var(--s4)', valueText: pct(r.pct, 0), subText: `${r.achieved}/${r.target}`,
        tip: `<b>${esc(r.name)}</b><br>${r.achieved} of ${r.target} calls · ${r.perDay}/day`
      })), { max: Math.max(100, ...Fu.list.map(r => r.pct)), compact: true }), { span: 'span-6', needs: ['followUpCallsList'], sub: 'Bar = achieved %, tick = month pace' })}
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
        </div>`, { span: 'span-8', needs: ['csbmDebtorsList'], waitTitle: 'Total debtors' })}
      ${card('Who holds the overdue debt', donut(topWithOther(Dt.departments, 'over90', 5), { format: lkr, size: 150, stroke: 20 }), { span: 'span-4', needs: ['csbmDebtorsList'] })}
      ${card('Debtors by department', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Department</th><th class="r">Total</th><th class="r">Over 90</th><th class="r">Ratio</th><th>Current vs over 90</th></tr></thead><tbody>${rows}</tbody></table></div>
        <div class="legend inline" style="margin-top:12px"><div class="legend-row"><span class="sw" style="--c:var(--s1)"></span><span class="nm">Current</span></div><div class="legend-row"><span class="sw" style="--c:var(--critical)"></span><span class="nm">Over 90 days</span></div></div>`,
        { span: 'span-12', needs: ['csbmDebtorsList'], sub: 'Sorted by overdue amount' })}
    </div>`;
  }

  // --------------------------------------------------------------- 8. Champions
  function champions(m) {
    if (!m.champions.length) return `<div class="grid">${card('', '<div class="empty"><h3>Waiting for data</h3><p>Rankings appear as soon as data arrives.</p></div>')}</div>`;
    return `<div class="champs">${m.champions.map(c => `
      <article class="champ anim" style="--i:${nextI()}">
        <div class="champ-cat">${esc(c.category)}</div>
        <div class="champ-row">
          ${c.rep ? avatar(c.rep, 54) : c.kind === 'division' ? `<div class="medal">${icon('revenue')}</div>` : UI.staffPhoto(c, 54) || `<div class="medal">${icon('medal')}</div>`}
          <div style="min-width:0"><div class="champ-name">${esc(c.name)}</div><div class="champ-detail">${esc(c.detail)}</div></div>
        </div>
        <div class="champ-value">${esc(c.value)}</div>
      </article>`).join('')}</div>`;
  }

  // --------------------------------------------------------------- 9. Insights
  function insights(m) {
    if (!m.insights.length) return `<div class="grid">${card('All findings', WAITING)}</div>`;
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
      ['pipeline', 'Live Google Sheets', `${s.totalGids || 21} worksheets read every 60 seconds. No manual updates.`],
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
    { id: 'engineers', title: 'Service Engineers', eyebrow: 'Last working day & old jobs', icon: 'visit', render: engineers },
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
