/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - Assistant (chatbot)
 *
 * A floating helper that answers questions about the CSBM dashboard in plain
 * language. It reads the SAME live analysed model the dashboard shows
 * (window.Analytics.analyze over window.DashboardData), so every figure it
 * gives is derived from the live Google Sheets + Sales Activity Feed, never
 * typed in. No server, no API key: the answer engine is deterministic.
 *
 * It can:
 *   - greet a Metropolitan user by first name from their company email
 *     (<firstname><surname-initial>@metropolitan.lk -> drop the last letter)
 *   - report CSBM revenue vs projection, by department, with month pace
 *   - break down debtors / over-90 exposure
 *   - rank the most productive people across CSBM (turnover, service, sales, field)
 *   - say which areas are doing well and which need focus (from the insights)
 *   - report today's / recent invoicing and estimate generation
 *
 * Plus the launch experience the dashboard asked for:
 *   - a one-time "What's new" banner on the first visit after this update
 *   - an always-on modern nudge on the launcher inviting people to ask
 */
(function () {
  'use strict';

  var ASSET_AVA = 'assets/images/dashboard-assistant-branded.png';
  var SEEN_KEY = 'mmi-assistant-seen-v1';   // first-visit banner shown
  var NAME_KEY = 'mmi-assistant-name-v1';   // remembered first name
  var EMAIL_KEY = 'mmi-assistant-email-v1'; // remembered sign-in email
  var AI_URL = '/api/assistant';            // server proxy to the free Gemini layer
  var aiState = 'unknown';                  // 'unknown' | 'on' | 'off' (learned at runtime)

  // ---------------------------------------------------------------- helpers
  function A() { return window.Analytics; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function lkr(v) { return A() ? A().fmtLkr(v) : 'LKR ' + Math.round(v || 0).toLocaleString(); }
  function pc(v, d) { return A() ? A().fmtPct(v, d) : (v == null ? '\u2014' : (+v).toFixed(d || 0) + '%'); }
  function titleCase(s) { return A() ? A().titleCase(s) : String(s || ''); }
  function clamp(n) { return Math.max(0, Math.min(100, Number(n) || 0)); }

  // The live analysed model, or null if data is not ready yet.
  function model() {
    try {
      if (!window.Analytics || !window.DashboardData) return null;
      var m = window.Analytics.analyze(window.DashboardData, new Date());
      return m;
    } catch (e) { return null; }
  }
  function hasData(m) { return !!(m && (m.revenue.total.projection > 0 || m.revenue.total.actual > 0 || m.debtors.total > 0 || (m.service && m.service.techs.length) || (m.field && m.field.available))); }

  // Metropolitan email -> first name. thusithad@metropolitan.lk -> "Thusitha".
  // Rule: the local part's last letter is the surname initial; drop it.
  function firstNameFromEmail(email) {
    var m = String(email || '').trim().toLowerCase().match(/^([a-z][a-z.'-]*)@metropolitan\.lk$/i);
    if (!m) return null;
    var local = m[1].replace(/\./g, '');
    if (local.length < 2) return null;
    var first = local.slice(0, -1);               // remove surname initial
    return first.charAt(0).toUpperCase() + first.slice(1);
  }

  // ---------------------------------------------------------------- answer engine
  var SUGGESTIONS = [
    'How are we doing this month?',
    'CSBM revenue by department',
    'Who are the most productive people?',
    'Which areas need focus?',
    'Debtors over 90 days',
    'Last day invoiced by department',
    "Top copier technicians"
  ];

  function barRow(name, valText, pctFill, color) {
    return '<div class="mi-row"><span class="mi-name">' + esc(name) + '</span>' +
      '<span class="mi-val">' + valText + '</span>' +
      '<span class="mi-bar"><span style="width:' + clamp(pctFill) + '%;' + (color ? 'background:' + color : '') + '"></span></span></div>';
  }
  function statusColor(status) {
    return status === 'good' ? 'var(--good)' : status === 'warning' ? 'var(--warning)' : status === 'critical' ? 'var(--critical)' : 'var(--accent)';
  }
  function needData() { return "I'm connected to the live dashboard, but the figures are still loading from Google Sheets. Give it a few seconds and ask me again."; }

  // ---- individual answers (return HTML strings) ----
  function ansOverview(m) {
    var R = m.revenue.total, P = m.period;
    var s = m.score;
    var pace = R.paceRatio == null ? 'info' : R.paceRatio >= 1 ? 'good' : R.paceRatio >= 0.6 ? 'warning' : 'critical';
    var h = '<h4>CSBM \u00b7 ' + esc(P.monthName) + ' so far</h4>';
    h += '<div class="mi-kpi"><b>' + lkr(R.actual) + '</b> <span class="mi-tag ' + pace + '">' + pc(R.pct) + ' of projection</span></div>';
    h += '<div class="mi-faint">' + pc(P.elapsedPct) + ' of the month gone \u00b7 ' + P.daysLeft + ' days left. ' +
      'At today\u2019s run-rate we close near <b>' + lkr(R.forecast) + '</b> (' + pc(R.forecastPct) + ').' +
      (R.gap > 0 ? ' Gap of ' + lkr(R.gap) + ' needs ' + lkr(R.requiredPerDay) + '/day.' : ' Projection already met.') + '</div>';
    h += '<div style="margin-top:8px" class="mi-faint">Health: ' +
      '<span class="mi-tag critical">' + s.critical + ' critical</span> ' +
      '<span class="mi-tag warning">' + s.warning + ' watch</span> ' +
      '<span class="mi-tag good">' + s.good + ' good</span></div>';
    var top = m.insights[0];
    if (top) h += '<div class="mi-ins ' + top.severity + '" style="margin-top:10px"><div class="mi-ins-t">' + esc(top.title) + '</div><div class="mi-ins-x">' + esc(top.text) + '</div></div>';
    return h;
  }

  function ansDivisions(m) {
    var divs = m.revenue.divisions;
    if (!divs.length) return needData();
    var max = Math.max.apply(null, divs.map(function (d) { return d.actual; }).concat([1]));
    var h = '<h4>CSBM revenue by department</h4>';
    h += '<div class="mi-kpi"><b>' + lkr(m.revenue.total.actual) + '</b> <span class="mi-faint">of ' + lkr(m.revenue.total.projection) + ' projected</span></div>';
    divs.forEach(function (d) {
      h += barRow(d.name + '  ' + (d.pct != null ? '\u00b7 ' + pc(d.pct) : ''), lkr(d.actual), (d.actual / max) * 100, statusColor(d.status));
    });
    h += '<div class="mi-faint" style="margin-top:8px">Bars are actual revenue; colour shows pace vs the month.</div>';
    return h;
  }

  function ansDebtors(m) {
    var Dt = m.debtors;
    if (!Dt.total) return needData();
    var h = '<h4>Debtors \u00b7 over-90-day exposure</h4>';
    h += '<div class="mi-kpi"><b>' + lkr(Dt.over90) + '</b> <span class="mi-tag ' + (Dt.pct >= 15 ? 'critical' : Dt.pct >= 10 ? 'warning' : 'good') + '">' + pc(Dt.pct) + ' over 90d</span></div>';
    h += '<div class="mi-faint">Total owed ' + lkr(Dt.total) + ' \u00b7 current ' + lkr(Dt.current) + '.</div>';
    h += '<div style="margin-top:8px">Most overdue:</div>';
    Dt.departments.slice(0, 6).forEach(function (d) {
      h += barRow(d.name + '  \u00b7 ' + pc(d.pct), lkr(d.over90), d.pct, d.pct >= 20 ? 'var(--critical)' : d.pct >= 10 ? 'var(--warning)' : 'var(--good)');
    });
    return h;
  }

  function ansFocus(m) {
    var bad = m.insights.filter(function (i) { return i.severity === 'critical' || i.severity === 'warning'; });
    if (!bad.length) return hasData(m) ? 'Good news \u2014 nothing is flashing red right now. Everything tracked is on or near pace. Ask me for the full overview if you\u2019d like the detail.' : needData();
    var h = '<h4>Areas that need focus</h4>';
    bad.slice(0, 5).forEach(function (i) {
      h += '<div class="mi-ins ' + i.severity + '"><div class="mi-ins-t">' + esc(i.title) + ' <span class="mi-faint">\u00b7 ' + esc(i.area) + '</span></div><div class="mi-ins-x">' + esc(i.text) + '</div></div>';
    });
    return h;
  }

  function ansDoingWell(m) {
    var good = m.insights.filter(function (i) { return i.severity === 'good'; });
    var ahead = m.revenue.divisions.filter(function (d) { return d.status === 'good'; });
    if (!good.length && !ahead.length) return hasData(m) ? 'Nothing is comfortably ahead of pace yet this month. Ask me which areas need focus to see where to push.' : needData();
    var h = '<h4>What\u2019s going well</h4>';
    if (ahead.length) h += '<div class="mi-ins good"><div class="mi-ins-t">' + ahead.length + ' department' + (ahead.length > 1 ? 's' : '') + ' ahead of pace</div><div class="mi-ins-x">' + esc(ahead.map(function (d) { return d.name + ' ' + pc(d.pct); }).join(', ')) + '</div></div>';
    good.slice(0, 4).forEach(function (i) {
      h += '<div class="mi-ins good"><div class="mi-ins-t">' + esc(i.title) + ' <span class="mi-faint">\u00b7 ' + esc(i.area) + '</span></div><div class="mi-ins-x">' + esc(i.text) + '</div></div>';
    });
    return h;
  }

  // Unified "most productive" ranking by LKR contribution across CSBM.
  function peopleByTurnover(m) {
    var out = [];
    (m.service.techs || []).forEach(function (t) { if (t.total > 0) out.push({ name: t.name, value: t.total, role: 'Copier technician', sub: t.area }); });
    (m.service.coordinators || []).forEach(function (c) { if (c.actual > 0) out.push({ name: c.name + (c.role ? ' (' + c.role + ')' : ''), value: c.actual, role: 'Copier coordinator' }); });
    (m.sales.printer || []).forEach(function (p) { if (p.actual > 0) out.push({ name: p.name, value: p.actual, role: 'Printer consumables' }); });
    (m.sales.toner || []).forEach(function (t) { if (t.value > 0) out.push({ name: t.name, value: t.value, role: 'Toner sales' }); });
    out.sort(function (a, b) { return b.value - a.value; });
    return out;
  }

  function ansProductive(m) {
    var ppl = peopleByTurnover(m);
    if (!ppl.length) return needData();
    var max = ppl[0].value || 1;
    var h = '<h4>Most productive across CSBM</h4><div class="mi-faint">Ranked by revenue / turnover contribution this month.</div><div style="margin-top:8px">';
    ppl.slice(0, 8).forEach(function (p, i) {
      h += '<div class="mi-row"><span class="mi-name">' + (i + 1) + '. ' + esc(p.name) + ' <span class="mi-faint">\u00b7 ' + esc(p.role) + (p.sub ? ' \u00b7 ' + esc(p.sub) : '') + '</span></span><span class="mi-val">' + lkr(p.value) + '</span><span class="mi-bar"><span style="width:' + clamp((p.value / max) * 100) + '%"></span></span></div>';
    });
    h += '</div>';
    // field star is a different unit (visits) - mention separately
    if (m.field && m.field.available && m.field.leaderboard[0] && m.field.leaderboard[0].touches > 0) {
      var r = m.field.leaderboard[0];
      h += '<div class="mi-ins good" style="margin-top:8px"><div class="mi-ins-t">Field star today \u00b7 ' + esc(r.name) + '</div><div class="mi-ins-x">' + r.visits + ' visits, ' + r.calls + ' calls logged today.</div></div>';
    }
    return h;
  }

  function ansChampions(m) {
    if (!m.champions.length) return needData();
    var h = '<h4>Category leaders right now</h4>';
    m.champions.slice(0, 8).forEach(function (c) {
      h += '<div class="mi-row"><span class="mi-name">' + esc(c.name) + ' <span class="mi-faint">\u00b7 ' + esc(c.category) + '</span></span><span class="mi-val">' + esc(c.value) + '</span></div>';
    });
    return h;
  }

  function ansTechs(m) {
    var t = m.service.techs;
    if (!t.length) return needData();
    var max = t[0].total || 1;
    var h = '<h4>Top copier technicians</h4><div class="mi-faint">Team turnover ' + lkr(m.service.techTotal) + ' \u00b7 avg ' + lkr(m.service.techAvg) + '.</div><div style="margin-top:8px">';
    t.slice(0, 7).forEach(function (x, i) {
      h += '<div class="mi-row"><span class="mi-name">' + (i + 1) + '. ' + esc(x.name) + ' <span class="mi-faint">\u00b7 ' + esc(x.area) + '</span></span><span class="mi-val">' + lkr(x.total) + '</span><span class="mi-bar"><span style="width:' + clamp((x.total / max) * 100) + '%"></span></span></div>';
    });
    return h + '</div>';
  }

  function ansWorkshop(m) {
    var w = m.service.workshop;
    if (!w) return ansTechs(m);
    return '<h4>IPSS Workshop \u00b7 ' + esc(w.name) + '</h4><div class="mi-kpi"><b>' + lkr(w.actual) + '</b> <span class="mi-faint">' + pc(w.pct) + ' of the ' + lkr(w.target) + ' target</span></div>' +
      '<div class="mi-faint">The workshop has its own target and is not ranked with the field team leaders.</div>';
  }

  function ansEngineers(m) {
    var E = m.engineers;
    if (!E.ready) return needData();
    var h = '<h4>Field service engineers</h4><div class="mi-kpi"><b>' + E.newestJobs + '</b> <span class="mi-faint">jobs closed on ' + esc(E.newestDay) + ' by ' + E.newestPeople + ' engineers</span></div>';
    h += '<div class="mi-faint">' + E.breakdowns.total.toLocaleString() + ' breakdowns waiting 8-30 days \u00b7 ' + E.services.total.toLocaleString() + ' service jobs of the last 30 days not closed.</div>';
    E.breakdowns.departments.forEach(function (d) {
      var s = E.services.departments.find(function (x) { return x.department === d.department; });
      h += '<div class="mi-faint">' + esc(d.department) + ': ' + d.total.toLocaleString() + ' breakdowns, ' + (s ? s.total : 0).toLocaleString() + ' service jobs</div>';
    });
    var list = E.breakdowns.list.slice(0, 6), max = list[0] ? list[0].count : 1;
    if (list.length) h += '<div style="margin-top:8px">Most breakdowns waiting:</div>';
    list.forEach(function (r) { h += barRow(r.name + '  \u00b7 ' + r.department, r.count.toLocaleString(), (r.count / max) * 100, 'var(--critical)'); });
    return h;
  }

  function ansField(m) {
    var F = m.field;
    if (!F || !F.available) return 'The field-sales live feed isn\u2019t connected right now, so I can\u2019t see today\u2019s visits. The CSBM sheet figures are still available \u2014 ask me about revenue, departments or debtors.';
    var T = F.team;
    var h = '<h4>Field sales today</h4>';
    h += '<div class="mi-kpi"><b>' + T.visitsToday + '</b> visits <span class="mi-faint">\u00b7 ' + T.callsToday + ' calls \u00b7 ' + F.activeToday + ' active reps</span></div>';
    if (F.monthPct != null) h += '<div class="mi-faint">Month: ' + T.visitsMonth + ' of ' + T.targetVisits + ' visits (' + pc(F.monthPct) + ').</div>';
    if (F.leaderboard.length) {
      h += '<div style="margin-top:8px">Leaderboard today:</div>';
      var max = Math.max.apply(null, F.leaderboard.map(function (r) { return r.visits; }).concat([1]));
      F.leaderboard.slice(0, 6).forEach(function (r) { h += barRow(r.name, r.visits + ' visits', (r.visits / max) * 100); });
    }
    return h;
  }

  function ansInvoiceToday(m) {
    var P = m.pipeline;
    var h = '<h4>Invoicing &amp; generation</h4>';
    if (P.dailyReady) {
      h += '<div class="mi-kpi"><b>' + lkr(P.todayTotal) + '</b> <span class="mi-faint">copier invoiced on ' + esc(P.invoiceDay) + '</span></div>';
      h += '<div class="mi-faint">AMC ' + lkr(P.todayAmc) + ' \u00b7 estimates ' + lkr(P.todayEstimate) + '.' + (P.copierRequired ? ' Copier needs ~' + lkr(P.copierRequired) + '/day to hit projection.' : '') + '</div>';
    }
    if (P.lastDay && P.lastDay.length) {
      var top = Math.max.apply(null, P.lastDay.map(function (x) { return x.value; }).concat([1]));
      h += '<div style="margin-top:8px">Each department\u2019s last invoiced day:</div>';
      P.lastDay.forEach(function (x) { h += barRow(x.name + '  \u00b7 ' + x.dayText, lkr(x.value), (x.value / top) * 100); });
    }
    if (P.genLatest) {
      var d = P.genPrevious ? P.genLatest.count - P.genPrevious.count : null;
      h += '<div class="mi-ins ' + (d == null ? 'info' : d >= 0 ? 'good' : 'warning') + '" style="margin-top:8px"><div class="mi-ins-t">Estimates generated: ' + P.genLatest.count + (P.genPrevious ? ' (' + (d >= 0 ? '+' : '') + d + ' vs ' + A().shortDate(P.genPrevious.date) + ')' : '') + '</div><div class="mi-ins-x">' + P.genTotal + ' this month, ' + (P.genAvg || 0).toFixed(1) + ' a day.</div></div>';
    }
    if (!P.dailyReady && !P.genLatest) return needData();
    return h;
  }

  function ansPipeline(m) {
    var P = m.pipeline;
    if (!P.pendingTotal) return needData();
    var h = '<h4>Pending pipeline</h4>';
    h += '<div class="mi-kpi"><b>' + lkr(P.pendingTotal) + '</b> <span class="mi-faint">waiting to invoice</span></div>';
    h += '<div class="mi-faint">AMC ' + lkr(P.amcTotal) + ' \u00b7 estimates ' + lkr(P.estTotal) + '.</div>';
    return h;
  }

  function ansCoordinators(m) {
    var c = m.service.coordinators.filter(function (x) { return x.name && x.name.toLowerCase() !== 'n/a' && (x.actual > 0 || x.target > 0); });
    if (!c.length) return hasData(m) ? 'The copier-coordinator figures aren\u2019t filled in the sheet for this month yet, so there\u2019s nothing to show there. I can show you technicians, revenue by department, debtors or who\u2019s leading instead.' : needData();
    var max = Math.max.apply(null, c.map(function (x) { return x.actual; }).concat([1]));
    var h = '<h4>Copier coordinators</h4>';
    if (m.service.coordTarget > 0) h += '<div class="mi-kpi"><b>' + lkr(m.service.coordActual) + '</b> <span class="mi-tag ' + (m.service.coordPct >= 100 ? 'good' : m.service.coordPct >= 60 ? 'warning' : 'critical') + '">' + pc(m.service.coordPct) + ' of target</span></div>';
    c.slice(0, 8).forEach(function (x) {
      h += barRow(x.name + (x.role ? ' (' + x.role + ')' : '') + (x.pct != null ? '  \u00b7 ' + pc(x.pct) : ''), lkr(x.actual), (x.actual / max) * 100);
    });
    return h;
  }

  function ansToner(m) {
    var t = m.sales.toner;
    if (!t.length) return needData();
    var max = t[0].value || 1;
    var h = '<h4>Toner sales</h4><div class="mi-kpi"><b>' + lkr(m.sales.tonerTotal) + '</b> <span class="mi-faint">\u00b7 ' + m.sales.tonerQty + ' units</span></div>';
    t.slice(0, 8).forEach(function (x) { h += barRow(x.name + '  \u00b7 ' + x.qty + 'u', lkr(x.value), (x.value / max) * 100); });
    return h;
  }

  function ansPrinter(m) {
    var p = m.sales.printer;
    if (!p.length) return needData();
    var max = p[0].actual || 1;
    var h = '<h4>Printer consumables</h4><div class="mi-kpi"><b>' + lkr(m.sales.printerTotal) + '</b> <span class="mi-faint">from ' + p.length + ' sellers</span></div>';
    p.slice(0, 8).forEach(function (x) { h += barRow(x.name + (x.pct != null ? '  \u00b7 ' + pc(x.pct) : ''), lkr(x.actual), (x.actual / max) * 100); });
    return h;
  }

  function ansFollowUps(m) {
    var F = m.followUps;
    if (!F.list.length) return needData();
    var h = '<h4>Follow-up calls</h4>';
    h += '<div class="mi-kpi"><b>' + F.achieved + '</b> <span class="mi-faint">of ' + F.target + ' calls \u00b7 ' + pc(F.pct) + '</span></div>';
    h += '<div class="mi-faint">' + F.onPace + ' of ' + F.list.length + ' coordinators on pace.' + (F.silent.length ? ' No calls yet: ' + esc(F.silent.map(function (s) { return s.name; }).join(', ')) + '.' : '') + '</div>';
    var max = Math.max.apply(null, F.list.map(function (r) { return r.achieved; }).concat([1]));
    F.list.slice(0, 6).forEach(function (r) { h += barRow(r.name + '  \u00b7 ' + pc(r.pct), r.achieved + '', (r.achieved / max) * 100, r.onPace ? 'var(--good)' : 'var(--warning)'); });
    return h;
  }

  // department or person lookup by name fragment
  function ansLookup(m, q) {
    var ql = q.toLowerCase();
    var div = m.revenue.divisions.find(function (d) { return ql.indexOf(d.name.toLowerCase()) >= 0 || d.name.toLowerCase().indexOf(ql) >= 0; });
    if (div) {
      var dd = m.debtors.departments.find(function (x) { return x.name === div.name; });
      var h = '<h4>' + esc(div.name) + '</h4>';
      h += '<div class="mi-kpi"><b>' + lkr(div.actual) + '</b> <span class="mi-tag ' + div.status + '">' + pc(div.pct) + ' of projection</span></div>';
      h += '<div class="mi-faint">Projection ' + lkr(div.projection) + ' \u00b7 ' + pc(div.share) + ' of CSBM revenue' + (div.gap > 0 ? ' \u00b7 gap ' + lkr(div.gap) : '') + '.</div>';
      if (dd) h += '<div class="mi-faint" style="margin-top:6px">Debtors ' + lkr(dd.total) + ', over-90 ' + lkr(dd.over90) + ' (' + pc(dd.pct) + ').</div>';
      return h;
    }
    // person across all people lists - only for short, name-like queries, and
    // only on name tokens of 3+ letters at a word boundary (so "r" never matches).
    var ppl = peopleByTurnover(m).concat((m.field && m.field.reps ? m.field.reps.map(function (r) { return { name: r.name, value: null, role: 'Field sales rep', rep: r }; }) : []));
    var hit = (ql.split(/\s+/).length <= 4) ? ppl.find(function (p) {
      var n = p.name.toLowerCase();
      if (n.length >= 3 && ql.indexOf(n) >= 0) return true;
      return n.split(/\s+/).some(function (tok) { tok = tok.replace(/[^a-z]/g, ''); return tok.length >= 3 && new RegExp('\\b' + tok + '\\b').test(ql); });
    }) : null;
    if (hit) {
      if (hit.rep) {
        var r = hit.rep;
        return '<h4>' + esc(r.name) + '</h4><div class="mi-kpi"><b>' + r.visits + '</b> visits today <span class="mi-faint">\u00b7 ' + r.calls + ' calls</span></div>' +
          (r.progress != null ? '<div class="mi-faint">Month: ' + r.monthVisits + ' of ' + r.monthTarget + ' visits (' + r.progress + '%).</div>' : '');
      }
      return '<h4>' + esc(hit.name) + '</h4><div class="mi-kpi"><b>' + lkr(hit.value) + '</b> <span class="mi-faint">\u00b7 ' + esc(hit.role) + (hit.sub ? ' \u00b7 ' + esc(hit.sub) : '') + '</span></div><div class="mi-faint">Turnover contribution this month.</div>';
    }
    return null;
  }

  function ansHelp() {
    return '<h4>I\u2019m your CSBM assistant \ud83d\udc4b</h4>I read the live dashboard and can answer things like:' +
      '<div style="margin-top:6px">\u2022 <b>How are we doing this month?</b><br>' +
      '\u2022 <b>Revenue by department</b> / a specific department<br>' +
      '\u2022 <b>Debtors</b> and over-90-day exposure<br>' +
      '\u2022 <b>Who\u2019s most productive</b> / rank the team<br>' +
      '\u2022 <b>Which areas need focus</b> vs doing well<br>' +
      '\u2022 <b>Today\u2019s invoicing</b> and estimates generated<br>' +
      '\u2022 A <b>person\u2019s</b> numbers by name</div>' +
      '<div class="mi-faint" style="margin-top:8px">Tip: tell me your Metropolitan email and I\u2019ll greet you by name.</div>';
  }

  // Polite "no answer" when the question isn't something the dashboard covers.
  function ansNoAnswer() {
    return '<h4>I\u2019m not sure about that one \ud83d\ude4f</h4>' +
      '<div>I can only answer from the live CSBM dashboard, so I don\u2019t have an answer for that. I can help with things like:</div>' +
      '<div style="margin-top:6px">\u2022 Revenue \u2014 overall or by department<br>' +
      '\u2022 Debtors and over-90-day exposure<br>' +
      '\u2022 Technicians, toner or printer sales<br>' +
      '\u2022 Who\u2019s most productive<br>' +
      '\u2022 What needs focus vs what\u2019s doing well</div>' +
      '<div class="mi-faint" style="margin-top:8px">Try rephrasing, or tap a suggestion below.</div>';
  }

  // ---------------------------------------------------------------- AI layer (free Gemini)
  // Only called for questions the built-in engine could not answer, so common
  // questions stay instant and free. A compact live snapshot grounds the model
  // in real figures; without a server key the call 503s and we keep the engine's
  // polite "no answer" reply.
  function round(v) { return Math.round(Number(v) || 0); }
  function buildContext(m) {
    if (!m) return { ready: false };
    try {
      var take = function (a, n, f) { return (a || []).slice(0, n).map(f); };
      var P = m.period || {}, R = (m.revenue && m.revenue.total) || {};
      return {
        ready: true, currency: 'LKR', asOf: new Date().toISOString(), user: getName() || null,
        period: { month: P.monthName, day: P.day, daysInMonth: P.daysInMonth, daysLeft: P.daysLeft, elapsedPct: round(P.elapsedPct) },
        revenue: {
          actual: round(R.actual), projection: round(R.projection), pct: R.pct == null ? null : round(R.pct), gap: round(R.gap), forecast: round(R.forecast), requiredPerDay: round(R.requiredPerDay),
          departments: take(m.revenue && m.revenue.divisions, 16, function (d) { return { name: d.name, actual: round(d.actual), projection: round(d.projection), pct: d.pct == null ? null : round(d.pct), share: round(d.share), gap: round(d.gap), pace: d.status }; })
        },
        debtors: m.debtors ? { total: round(m.debtors.total), over90: round(m.debtors.over90), over90Pct: round(m.debtors.pct), departments: take(m.debtors.departments, 16, function (d) { return { name: d.name, total: round(d.total), over90: round(d.over90), over90Pct: round(d.pct) }; }) } : null,
        service: m.service ? {
          techTeamTurnover: round(m.service.techTotal), techAvg: round(m.service.techAvg),
          technicians: take(m.service.techs, 14, function (t) { return { name: t.name, area: t.area, total: round(t.total), amc: round(t.amc), estimate: round(t.estimate) }; }),
          coordinators: take(m.service.coordinators, 12, function (c) { return { name: c.name, role: c.role, actual: round(c.actual), target: round(c.target), pct: c.pct == null ? null : round(c.pct) }; })
        } : null,
        sales: m.sales ? { printerTotal: round(m.sales.printerTotal), tonerTotal: round(m.sales.tonerTotal), tonerUnits: round(m.sales.tonerQty), topPrinter: take(m.sales.printer, 10, function (p) { return { name: p.name, actual: round(p.actual) }; }), topToner: take(m.sales.toner, 10, function (t) { return { name: t.name, value: round(t.value), units: round(t.qty) }; }) } : null,
        pipeline: m.pipeline ? { pending: round(m.pipeline.pendingTotal), pendingAmc: round(m.pipeline.amcTotal), pendingEstimates: round(m.pipeline.estTotal), invoicedToday: round(m.pipeline.todayTotal), estimatesGeneratedLatest: m.pipeline.genLatest ? m.pipeline.genLatest.count : null, estimatesGeneratedMonth: m.pipeline.genTotal } : null,
        field: (m.field && m.field.available) ? { available: true, visitsToday: m.field.team.visitsToday, callsToday: m.field.team.callsToday, activeReps: m.field.activeToday, visitsMonth: m.field.team.visitsMonth, visitsTarget: m.field.team.targetVisits, leaderboard: take(m.field.leaderboard, 8, function (r) { return { name: r.name, visits: r.visits, calls: r.calls }; }) } : { available: false },
        followUps: (m.followUps && m.followUps.list && m.followUps.list.length) ? { achieved: m.followUps.achieved, target: m.followUps.target, pct: round(m.followUps.pct), onPace: m.followUps.onPace, coordinators: m.followUps.list.length } : null,
        champions: take(m.champions, 10, function (c) { return { category: c.category, name: c.name, value: c.value }; }),
        insights: take(m.insights, 12, function (i) { return { severity: i.severity, area: i.area, title: i.title, detail: i.text }; })
      };
    } catch (e) { return { ready: true, note: 'partial snapshot' }; }
  }

  // tiny safe markdown -> HTML (bold, italics, bullets, numbered, headings)
  function mdToHtml(src) {
    var s = esc(src);
    s = s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\*)([^*]+?)\*(?!\*)/g, '$1<i>$2</i>');
    var lines = s.split(/\r?\n/), out = [], list = null;
    function closeList() { if (list) { out.push('</' + list + '>'); list = null; } }
    lines.forEach(function (ln) {
      var t = ln.trim();
      if (/^#{1,6}\s+/.test(t)) { closeList(); out.push('<h4>' + t.replace(/^#{1,6}\s+/, '') + '</h4>'); return; }
      var ul = t.match(/^[-*\u2022]\s+(.*)/), ol = t.match(/^\d+[.)]\s+(.*)/);
      if (ul) { if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + ul[1] + '</li>'); return; }
      if (ol) { if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + ol[1] + '</li>'); return; }
      closeList(); if (t) out.push('<p>' + t + '</p>');
    });
    closeList(); return out.join('');
  }

  // Ask the server's Gemini proxy. Resolves to HTML, or null to use the fallback.
  function askServer(question) {
    return fetch(AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: question, context: buildContext(model()) }) })
      .then(function (r) {
        if (r.status === 503 || r.status === 404) { aiState = 'off'; return null; }
        return r.json().then(function (d) {
          if (d && d.success && d.answer) { aiState = 'on'; return mdToHtml(d.answer); }
          if (d && d.fallback) { aiState = 'off'; }
          return null;
        });
      }).catch(function () { return null; });
  }

  // ---------------------------------------------------------------- router
  function route(text) {
    var q = String(text || '').trim();
    var ql = q.toLowerCase();

    // email -> greet
    var email = (q.match(/[a-z0-9._'-]+@metropolitan\.lk/i) || [])[0];
    if (email) {
      var fn = firstNameFromEmail(email);
      if (fn) { setName(fn); return { html: 'Hi <b>' + esc(fn) + '</b>! \ud83d\udc4b Great to see you. Ask me anything about the CSBM dashboard \u2014 revenue, departments, debtors, who\u2019s leading, or what needs focus.' }; }
    }

    var m = model();
    if (/\b(hi|hello|hey|good (morning|afternoon|evening)|hw r u|how are you)\b/.test(ql) && ql.length < 24) {
      var nm = getName();
      return { html: (nm ? 'Hi <b>' + esc(nm) + '</b>! ' : 'Hello! ') + 'I\u2019m the CSBM assistant. Ask me how we\u2019re doing, or tap a suggestion below.' };
    }
    if (/\b(help|what can you|who are you|options|commands)\b/.test(ql)) return { html: ansHelp() };
    if (!m) return { html: needData() };

    // intents (order matters: specific before general)
    if (/\b(most productive|productiv|rank|best employ|top perform|leaderboard)|who.*(productive|best|top|leading|perform)/.test(ql)) return { html: ansProductive(m) };
    if (/\b(champion|category leader|best in each|leader)/.test(ql)) return { html: ansChampions(m) };
    if (/\b(focus|need(s)? (focus|attention|work|improve)|weak|behind|problem|worst|concern|risk|flag)/.test(ql)) return { html: ansFocus(m) };
    if (/\b(doing well|going well|good (news|areas)|strong|ahead|on pace|positive|winning)/.test(ql)) return { html: ansDoingWell(m) };
    if (/\b(debtor|over ?90|overdue|collection|owed|receivable)/.test(ql)) return { html: ansDebtors(m) };
    if (/\bcoordinator/.test(ql)) return { html: ansCoordinators(m) };
    if (/\btoner/.test(ql)) return { html: ansToner(m) };
    if (/\b(printer|consumable)/.test(ql)) return { html: ansPrinter(m) };
    if (/\bfollow[- ]?ups?\b|\bfollow up\b/.test(ql)) return { html: ansFollowUps(m) };
    if (/\b(workshop|nishantha)\b/.test(ql)) return { html: ansWorkshop(m) };
    if (/\bengineers?\b|\bbreakdowns?\b(?! by| of)|\bold jobs\b/.test(ql)) return { html: ansEngineers(m) };
    if (/\b(technicians?|tech\b|copier service|service (turnover|team|perform|doing)|amc)\b/.test(ql)) return { html: ansTechs(m) };
    if (/\b(field|rep\b|reps|visit|sales team|on the road|attendance)\b/.test(ql)) return { html: ansField(m) };
    if (/\b(invoic\w*|generat\w*|install\w*|daily)\b/.test(ql) ||
        (/\b(today|yesterday|last day|this morning)\b/.test(ql) && /\b(invoic|sale|sold|revenue|collect|generat|amc|estimate|do|did|done|much|total|number|figure|business|copier)\b/.test(ql))) return { html: ansInvoiceToday(m) };
    if (/\b(pending|pipeline|waiting)\b/.test(ql)) return { html: ansPipeline(m) };
    if (/\b(by department|per department|by division|breakdown|each department|all department)\b/.test(ql)) return { html: ansDivisions(m) };
    if (/\b(best|top|worst|strongest|weakest|biggest|highest|lowest)\s+(department|division|area)/.test(ql)) return { html: ansDivisions(m) };
    if (/\b(revenue|sales|turnover|projection|target|actual|performance|overview|summary|this month|status|overall|business|company|how (are|r|s|is) (we|the|it|things|business))\b/.test(ql)) {
      if (/\b(department|division|breakdown)\b/.test(ql)) return { html: ansDivisions(m) };
      return { html: ansOverview(m) };
    }

    // name lookup (department or person)
    var look = ansLookup(m, ql);
    if (look) return { html: look };

    // nothing matched - let the AI layer try (if configured); otherwise the
    // polite "no answer" below is shown.
    return { html: ansNoAnswer(), ai: true };
  }

  // ---------------------------------------------------------------- identity store
  function getName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; } }
  function setName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) { } refreshHeader(); }
  function getEmail() { try { return localStorage.getItem(EMAIL_KEY) || ''; } catch (e) { return ''; } }
  function setEmail(em) { try { localStorage.setItem(EMAIL_KEY, em); } catch (e) { } }
  function signOut() {
    try { localStorage.removeItem(NAME_KEY); localStorage.removeItem(EMAIL_KEY); } catch (e) { }
    refreshHeader(); renderSignin();
    addMsg('bot', 'Signed out. Enter your Metropolitan email any time for a personal greeting.');
  }

  // When a real login exists later, the server returns the signed-in user here;
  // today it returns null and we rely on the sign-in field below. Either way the
  // viewer never has to tell the bot their name twice.
  function adoptServerIdentity() {
    fetch('/api/me', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var em = d && d.user && d.user.email;
        if (em) { var fn = firstNameFromEmail(em) || firstNameFromEmail(em + '@metropolitan.lk'); if (fn) { setEmail(em); setName(fn); renderSignin(); } }
      }).catch(function () { });
  }

  // ---------------------------------------------------------------- UI
  var el = {}, ui = { open: false, booted: false };

  function refreshHeader() {
    if (!el.sub) return;
    var m = model();
    var connected = hasData(m);
    el.dot.className = 'mi-dot' + (connected ? '' : ' off');
    el.subtxt.textContent = connected ? 'Live CSBM data' : 'Connecting to data\u2026';
  }

  function scrollDown() { el.log.scrollTop = el.log.scrollHeight; }

  function addMsg(role, html) {
    var row = document.createElement('div');
    row.className = 'mi-msg ' + role;
    var ava = role === 'bot'
      ? '<img class="mi-mava" src="' + ASSET_AVA + '" alt="">'
      : '<span class="mi-mava">' + esc((getName()[0] || 'You'[0]) || 'Y').toUpperCase() + '</span>';
    row.innerHTML = ava + '<div class="mi-bubble">' + html + '</div>';
    el.log.appendChild(row);
    scrollDown();
    return row;
  }

  function typing() {
    var row = document.createElement('div');
    row.className = 'mi-msg bot';
    row.innerHTML = '<img class="mi-mava" src="' + ASSET_AVA + '" alt=""><div class="mi-bubble"><div class="mi-typing"><span></span><span></span><span></span></div></div>';
    el.log.appendChild(row); scrollDown();
    return row;
  }

  // deterministic answers we always own: sign-in / greeting / help
  function fastLocal(q) {
    var ql = q.toLowerCase();
    var email = (q.match(/[a-z0-9._'-]+@metropolitan\.lk/i) || [])[0];
    if (email) {
      var fn = firstNameFromEmail(email);
      if (fn) { setEmail(email); setName(fn); return 'Hi <b>' + esc(fn) + '</b>! \ud83d\udc4b Great to see you. Ask me anything about the CSBM dashboard \u2014 revenue, departments, debtors, who\u2019s leading, or what needs focus.'; }
      return 'That doesn\u2019t look like a Metropolitan email. Use your <b>name@metropolitan.lk</b> address and I\u2019ll greet you by name.';
    }
    if (/\b(help|what can you (do|answer)|who are you|options)\b/.test(ql)) return ansHelp();
    if (/^(hi|hello|hey|yo|hw r u|how are you|good (morning|afternoon|evening))\b/.test(ql) && ql.length < 22) {
      var nm = getName();
      return (nm ? 'Hi <b>' + esc(nm) + '</b>! ' : 'Hello! ') + 'I\u2019m the CSBM assistant. Ask me how we\u2019re doing, or tap a suggestion below.';
    }
    return null;
  }

  function send(text) {
    var q = String(text || '').trim();
    if (!q) return;
    el.root.classList.add('mi-conversing');
    addMsg('me', esc(q));
    el.input.value = '';

    var fast = fastLocal(q);
    var t = typing();
    if (fast) { setTimeout(function () { t.remove(); addMsg('bot', fast); }, 240 + Math.random() * 220); return; }

    // full AI agent: send every question to the AI (Gemini); the rule engine is the
    // fallback, used when the AI is unconfigured or unavailable.
    var r = route(q);
    if (aiState !== 'off') {
      // Never leave the chat "thinking" forever: whichever happens first wins —
      // the AI reply, or (after the guard) the engine's own answer.
      var settled = false;
      var finish = function (html) { if (settled) return; settled = true; clearTimeout(guard); t.remove(); addMsg('bot', html || r.html); };
      var guard = setTimeout(function () { finish(null); }, 16000);
      askServer(q).then(function (html) { finish(html); }, function () { finish(null); });
    } else {
      setTimeout(function () { t.remove(); addMsg('bot', r.html); }, 240 + Math.random() * 220);
    }
  }

  function greeting() {
    var nm = getName();
    var m = model();
    var hello = nm ? 'Hi <b>' + esc(nm) + '</b>! \ud83d\udc4b' : 'Hi there \ud83d\udc4b';
    var line = hasData(m)
      ? ' I\u2019m your CSBM assistant. I\u2019ve got the live dashboard in front of me \u2014 ask me how we\u2019re doing this month, who\u2019s leading, or what needs focus.'
      : ' I\u2019m your CSBM assistant. I\u2019m connecting to the live dashboard data now \u2014 ask me anything about CSBM and I\u2019ll answer the moment it\u2019s ready.';
    return hello + line;
  }

  function open() {
    ui.open = true;
    el.root.classList.add('open');
    dismissBanner();
    if (!ui.greeted) { ui.greeted = true; addMsg('bot', greeting()); }
    setTimeout(function () { el.input.focus(); }, 300);
    refreshHeader();
  }
  function close() { ui.open = false; el.root.classList.remove('open'); }

  function buildChips() {
    el.chips.innerHTML = '';
    SUGGESTIONS.forEach(function (s) {
      var b = document.createElement('button');
      b.className = 'mi-chip'; b.type = 'button'; b.textContent = s;
      b.addEventListener('click', function () { send(s); });
      el.chips.appendChild(b);
    });
  }

  // one-time "what's new" banner on the launcher
  function showBannerIfFirstVisit() {
    var seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { }
    if (seen) return;
    var b = document.createElement('div');
    b.className = 'mi-banner';
    b.innerHTML = '<button class="mi-banner-x" aria-label="Dismiss">\u00d7</button>' +
      '<div class="mi-banner-badge">NEW</div>' +
      '<div class="mi-banner-body"><div class="mi-banner-title">Meet your CSBM Assistant</div>' +
      '<div class="mi-banner-text">Ask anything \u2014 revenue, departments, debtors, top performers, what needs focus \u2014 and get the live numbers instantly.</div>' +
      '<button class="mi-banner-cta">Ask me anything \u2192</button></div>';
    el.root.appendChild(b);
    el.banner = b;
    requestAnimationFrame(function () { b.classList.add('in'); });
    b.querySelector('.mi-banner-x').addEventListener('click', function (e) { e.stopPropagation(); dismissBanner(); });
    b.querySelector('.mi-banner-cta').addEventListener('click', open);
  }
  function dismissBanner() {
    try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { }
    if (el.banner) { el.banner.classList.remove('in'); var n = el.banner; setTimeout(function () { n.remove(); }, 400); el.banner = null; }
    if (el.root) el.root.classList.add('seen');
  }

  function build() {
    if (ui.booted) return; ui.booted = true;
    var root = document.createElement('div');
    root.className = 'mi-assistant';
    root.innerHTML =
      '<button class="mi-launcher" type="button" aria-label="Open the CSBM assistant">' +
        '<span class="mi-launch-pulse" aria-hidden="true"></span>' +
        '<img class="mi-ava" src="' + ASSET_AVA + '" alt="">' +
        '<span class="mi-launch-text">Ask the CSBM Assistant</span>' +
      '</button>' +
      '<section class="mi-panel" role="dialog" aria-label="CSBM assistant">' +
        '<header class="mi-head">' +
          '<img class="mi-ava" src="' + ASSET_AVA + '" alt="">' +
          '<div class="mi-head-txt"><div class="mi-head-title">CSBM Assistant</div>' +
          '<div class="mi-head-sub"><span class="mi-dot"></span><span class="mi-subtxt">Connecting\u2026</span></div></div>' +
          '<button class="mi-x" type="button" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg></button>' +
        '</header>' +
        '<div class="mi-signin"></div>' +
        '<div class="mi-log"></div>' +
        '<div class="mi-chips"></div>' +
        '<div class="mi-input"><input type="text" placeholder="Ask about CSBM\u2026" autocomplete="off" aria-label="Ask a question">' +
          '<button class="mi-send" type="button" aria-label="Send"><svg viewBox="0 0 24 24"><path d="M3 20.5 21 12 3 3.5 3 10l12 2-12 2z"/></svg></button></div>' +
        '<div class="mi-foot">Answers are grounded in the live CSBM dashboard data</div>' +
      '</section>';
    document.body.appendChild(root);

    el.root = root;
    el.launcher = root.querySelector('.mi-launcher');
    el.panel = root.querySelector('.mi-panel');
    el.log = root.querySelector('.mi-log');
    el.chips = root.querySelector('.mi-chips');
    el.input = root.querySelector('.mi-input input');
    el.send = root.querySelector('.mi-send');
    el.dot = root.querySelector('.mi-dot');
    el.sub = root.querySelector('.mi-head-sub');
    el.subtxt = root.querySelector('.mi-subtxt');
    el.signin = root.querySelector('.mi-signin');

    el.launcher.addEventListener('click', open);
    root.querySelector('.mi-x').addEventListener('click', close);
    el.send.addEventListener('click', function () { send(el.input.value); });
    el.input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); send(el.input.value); } });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ui.open) close(); });

    buildChips();
    renderSignin();
    refreshHeader();
    setInterval(refreshHeader, 20000);
    showBannerIfFirstVisit();
    adoptServerIdentity();
  }

  // Sign-in strip: email field when unknown, "signed in as <name>" when known.
  function renderSignin() {
    if (!el.signin) return;
    var nm = getName();
    if (nm) {
      el.signin.className = 'mi-signin known';
      el.signin.innerHTML = '<span class="mi-who"><span class="mi-who-dot"></span>Signed in as <b>' + esc(nm) + '</b></span>' +
        '<button class="mi-signout" type="button">Sign out</button>';
      el.signin.querySelector('.mi-signout').addEventListener('click', signOut);
    } else {
      el.signin.className = 'mi-signin';
      el.signin.innerHTML = '<input class="mi-email" type="email" placeholder="you@metropolitan.lk" autocomplete="email" aria-label="Your Metropolitan email">' +
        '<button class="mi-signin-btn" type="button">Sign in</button>';
      var inp = el.signin.querySelector('.mi-email');
      var go = function () {
        var em = (inp.value || '').trim();
        var fn = firstNameFromEmail(em);
        if (!fn) { inp.classList.add('err'); inp.focus(); return; }
        setEmail(em); setName(fn); renderSignin();
        addMsg('bot', 'Thanks \u2014 you\u2019re signed in as <b>' + esc(fn) + '</b>. \ud83d\udc4b I\u2019ll remember you next time. What would you like to know?');
      };
      el.signin.querySelector('.mi-signin-btn').addEventListener('click', go);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      inp.addEventListener('input', function () { inp.classList.remove('err'); });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
