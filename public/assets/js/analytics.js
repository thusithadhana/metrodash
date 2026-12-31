/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - Auto-analysis engine
 *
 * Turns the raw Google Sheets lists and the live Sales Activity Feed into one
 * analysed model: month pace, run-rates, forecasts, rankings, champions and
 * plain-language insights. Pure functions over DashboardData; re-run on every
 * data update so every number on screen is derived, never typed in.
 */

const Analytics = (() => {
  const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const sum = (list, key) => list.reduce((a, it) => a + num(typeof key === 'function' ? key(it) : it[key]), 0);
  const pct = (a, b) => (num(b) > 0 ? (num(a) / num(b)) * 100 : null);
  const byDesc = key => (a, b) => num(b[key]) - num(a[key]);
  const isTotalRow = name => /^(grand\s+)?total\b|^-|^-no sales/i.test(String(name || '').trim());
  const clean = list => (Array.isArray(list) ? list : []);

  const titleCase = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()
    .replace(/(^|[\s(.-])([a-z])/g, (m, p, c) => p + c.toUpperCase());

  // "CHALANI EST" -> { name: "Chalani", role: "EST" }; "AA-AMITH" -> "Amith"
  function personName(raw) {
    let s = String(raw || '').replace(/^[A-Z]{1,3}-/, '').trim();
    let role = null;
    const m = s.match(/^(.*?)\s+(EST|AMC)$/i);
    if (m) { s = m[1]; role = m[2].toUpperCase(); }
    return { name: titleCase(s), role };
  }

  // Calendar position in Sri Lanka time. While the sheet is still on an earlier month
  // ("2026-12" in the first days of January), that month is shown as finished.
  function period(now = new Date(), sheetMonth = null) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Colombo', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'
    }).formatToParts(now).map(p => [p.type, p.value]));
    const year = num(parts.year), month = num(parts.month), day = num(parts.day);
    if (sheetMonth && sheetMonth < `${year}-${String(month).padStart(2, '0')}`) {
      const [y, mo] = sheetMonth.split('-').map(Number);
      const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
      return { year: y, month: mo, day: days, daysInMonth: days, monthName: titleCase(MONTHS[mo - 1]), daysLeft: 0, elapsedPct: 100 };
    }
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const dayFraction = (num(parts.hour) * 60 + num(parts.minute)) / 1440;
    const elapsed = Math.min(1, (day - 1 + dayFraction) / daysInMonth);
    return {
      year, month, day, daysInMonth,
      monthName: titleCase(MONTHS[month - 1]),
      daysLeft: daysInMonth - day + 1,      // including today
      elapsedPct: elapsed * 100              // share of the month gone
    };
  }

  // "2026-12-28" -> "28 Dec"
  function dayText(iso) {
    const m = String(iso || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
    return m ? `${Number(m[2])} ${titleCase(MONTHS[m[1] - 1].slice(0, 3))}` : '';
  }
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  // ---------------------------------------------------------------- people still active
  // Nobody without activity for 30 days is listed (same rule as the smartboard app).
  const ACTIVE_DAYS = 30;
  // Not a group line such as "(UNASSIGNED)" or "OTHERS (NOT OSS)".
  const isTechnician = name => !/^\(|^OTHERS|^NO TECHNICIAN/i.test(name);
  function busyTechnicians(D) {
    const rows = Object.values(D.technicianJobs || {}).flat();
    return rows.length ? new Set(rows.filter(r => r.receivedLast30Days > 0 && isTechnician(r.technician)).map(r => r.technician)) : null;
  }

  // ---------------------------------------------------------------- sections
  function revenue(D, P) {
    const divisions = clean(D.csbmProjectionList).filter(d => !isTotalRow(d.department)).map(d => ({
      name: d.department,
      projection: num(d.projectionAmount),
      actual: num(d.actualAmount)
    }));
    const projection = sum(divisions, 'projection');
    const actual = sum(divisions, 'actual');
    const runRate = P.day > 0 ? actual / Math.max(1, P.day - 1 + 0.5) : 0;
    const forecast = actual + runRate * Math.max(0, P.daysLeft - 0.5);
    divisions.forEach(d => {
      d.pct = pct(d.actual, d.projection);
      d.share = pct(d.actual, actual) || 0;
      d.gap = Math.max(0, d.projection - d.actual);
      d.paceRatio = d.pct == null || P.elapsedPct <= 0 ? null : d.pct / P.elapsedPct;
      d.status = d.paceRatio == null ? 'info' : d.paceRatio >= 1 ? 'good' : d.paceRatio >= 0.6 ? 'warning' : 'critical';
    });
    divisions.sort(byDesc('actual'));
    const total = {
      projection, actual,
      pct: pct(actual, projection),
      gap: Math.max(0, projection - actual),
      requiredPerDay: P.daysLeft > 0 ? Math.max(0, projection - actual) / P.daysLeft : 0,
      runRate,
      forecast,
      forecastPct: pct(forecast, projection)
    };
    total.paceRatio = total.pct == null || P.elapsedPct <= 0 ? null : total.pct / P.elapsedPct;
    return { total, divisions };
  }

  function debtors(D) {
    const departments = clean(D.csbmDebtorsList).filter(d => !isTotalRow(d.department)).map(d => ({
      name: d.department,
      total: num(d.totalDebtors),
      over90: num(d.over90Days)
    }));
    departments.forEach(d => { d.current = Math.max(0, d.total - d.over90); d.pct = pct(d.over90, d.total) || 0; });
    const total = sum(departments, 'total');
    const over90 = sum(departments, 'over90');
    departments.forEach(d => { d.shareOfRisk = pct(d.over90, over90) || 0; });
    departments.sort(byDesc('over90'));
    return { total, over90, current: total - over90, pct: pct(over90, total) || 0, departments };
  }

  function targetList(list, nameKey) {
    return clean(list).filter(r => !isTotalRow(r[nameKey])).map(r => {
      const p = personName(r[nameKey]);
      const target = num(r.targetAmount);
      const actual = num(r.actualAmount);
      return { raw: r[nameKey], name: p.name, role: p.role, target, actual, pct: target > 0 ? pct(actual, target) : null };
    }).sort(byDesc('actual'));
  }

  function service(D, P) {
    const coordinators = targetList(D.copierCoordinatorsList, 'coordinator');
    // The IPSS workshop has its own target; it is never ranked with the field team leaders.
    const isWorkshop = r => /WORKSHOP/i.test(r.raw) || /^NISHANTHA$/i.test(r.raw);
    const leaders = targetList(D.copierTeamLeadersList, 'teamLeader');
    const teamLeaders = leaders.filter(r => !isWorkshop(r));
    const workshop = leaders.filter(isWorkshop).map(r => {
      const raw = r.raw.replace(/^IPSS WORKSHOP\s*-\s*/i, '');
      return { ...r, raw, name: titleCase(raw) };
    })[0] || null;
    const busy = busyTechnicians(D);
    const techs = clean(D.copierTechniciansList).filter(t => !isTotalRow(t.technicianName) && (!busy || num(t.totalTurnover) !== 0 || busy.has(t.technicianName))).map(t => ({
      raw: t.technicianName,
      name: titleCase(String(t.technicianName).replace(/\s*\(.*\)\s*/, ' ')),
      area: titleCase(String(t.area || 'Other').trim() || 'Other'),
      amc: num(t.amcTurnover),
      estimate: num(t.estimateTurnover),
      total: num(t.totalTurnover)
    })).sort(byDesc('total'));
    const techTotal = sum(techs, 'total');
    const areaMap = new Map();
    techs.forEach(t => {
      const a = areaMap.get(t.area) || { area: t.area, total: 0, count: 0 };
      a.total += t.total; a.count += 1; areaMap.set(t.area, a);
    });
    const areas = [...areaMap.values()].sort(byDesc('total'));
    areas.forEach(a => { a.share = pct(a.total, techTotal) || 0; a.perTech = a.count ? a.total / a.count : 0; });
    const coordTarget = sum(coordinators, 'target');
    const coordActual = sum(coordinators, 'actual');
    return {
      coordinators, teamLeaders, workshop, techs, areas,
      techTotal,
      techAmc: sum(techs, 'amc'),
      techEstimate: sum(techs, 'estimate'),
      techAvg: techs.length ? techTotal / techs.length : 0,
      coordTarget, coordActual,
      coordPct: pct(coordActual, coordTarget),
      paceRatio: coordTarget > 0 && P.elapsedPct > 0 ? pct(coordActual, coordTarget) / P.elapsedPct : null
    };
  }

  function sales(D) {
    const printer = clean(D.printerConsumablesList).filter(r => !isTotalRow(r.salesperson) && (num(r.actualAmount) > 0 || num(r.targetAmount) > 0)).map(r => ({
      raw: r.salesperson, name: titleCase(r.salesperson), target: num(r.targetAmount), actual: num(r.actualAmount),
      pct: num(r.targetAmount) > 0 ? pct(r.actualAmount, r.targetAmount) : null
    })).sort(byDesc('actual'));
    const toner = clean(D.tonerSalesList).filter(r => !isTotalRow(r.salesperson) && (num(r.salesValue) > 0 || num(r.quantity) > 0)).map(r => ({
      raw: r.salesperson, name: titleCase(r.salesperson), qty: num(r.quantity), value: num(r.salesValue),
      target: num(r.targetAmount), pct: num(r.targetAmount) > 0 ? pct(r.salesValue, r.targetAmount) : null
    })).sort(byDesc('value'));
    const printerTotal = sum(printer, 'actual');
    const tonerTotal = sum(toner, 'value');
    const tonerQty = sum(toner, 'qty');
    const top3Share = (list, key, total) => total > 0 ? pct(sum(list.slice(0, 3), key), total) : 0;
    return {
      printer, toner, printerTotal, tonerTotal, tonerQty,
      printerTarget: sum(printer, 'target'),
      printerWithTarget: printer.filter(p => p.target > 0).length,
      printerTop3Share: top3Share(printer, 'actual', printerTotal),
      tonerTop3Share: top3Share(toner, 'value', tonerTotal),
      tonerAvgUnit: tonerQty > 0 ? tonerTotal / tonerQty : 0,
      tonerHasTargets: toner.some(t => t.target > 0)
    };
  }

  function pipeline(D, P, rev) {
    const amc = clean(D.amcPendingList).filter(r => !isTotalRow(r.coordinator)).map(r => ({ raw: r.coordinator, name: titleCase(r.coordinator), value: num(r.pendingAmount) })).sort(byDesc('value'));
    const est = clean(D.estimatePendingList).filter(r => !isTotalRow(r.coordinator)).map(r => {
      const p = personName(r.coordinator); return { raw: r.coordinator, name: p.name, role: p.role, value: num(r.pendingAmount) };
    }).sort(byDesc('value'));
    const daily = (list) => clean(list).filter(r => !isTotalRow(r.coordinator)).map(r => {
      const p = personName(r.coordinator); return { raw: r.coordinator, name: p.name, role: p.role, value: num(r.invoicedValue) };
    }).sort(byDesc('value'));
    const dailyCopier = daily(D.dailyCopierInvoicedList);
    const dailyAmc = daily(D.dailyAmcInvoicedList);
    const dailyEstimate = daily(D.dailyEstimateInvoicedList);
    const amcTotal = sum(amc, 'value');
    const estTotal = sum(est, 'value');
    const todayTotal = sum(dailyCopier, 'value');
    const copierDivision = rev.divisions.find(d => /IPSS|COPIER/i.test(d.name));
    const copierRequired = copierDivision && P.daysLeft > 0 ? copierDivision.gap / P.daysLeft : null;

    // Estimate generation per coordinator per day
    const dates = clean(D.dailyGenerateEstimateDates);
    const gen = clean(D.dailyGenerateEstimateList).filter(r => !isTotalRow(r.coordinator)).map(r => ({
      raw: r.coordinator,
      name: titleCase(r.coordinator),
      days: clean(r.days).map(d => ({ date: d.date, count: num(d.count) })),
      latest: num(r.todayCount), previous: num(r.yesterdayCount), mtd: num(r.monthToDateCount)
    })).sort(byDesc('mtd'));
    const genByDay = dates.map((date, i) => ({ date, count: gen.reduce((a, g) => a + num(g.days[i] && g.days[i].count), 0) }));
    const genTotal = sum(gen, 'mtd');
    const genWorked = genByDay.filter(d => d.count > 0);

    // Each department on its own last invoiced day.
    const lastDay = clean(D.departmentInvoicedList).map(d => ({ name: d.department, value: num(d.value), day: d.day, dayText: dayText(d.day) })).sort(byDesc('value'));

    return {
      amc, est, amcTotal, estTotal, pendingTotal: amcTotal + estTotal,
      dailyCopier, dailyAmc, dailyEstimate,
      dailyReady: Array.isArray(D.dailyCopierInvoicedList),
      lastDay, invoiceDay: dayText(D.copierInvoiceDate) || 'the last day',
      todayTotal, todayAmc: sum(dailyAmc, 'value'), todayEstimate: sum(dailyEstimate, 'value'),
      copierRequired,
      todayVsRequired: copierRequired ? pct(todayTotal, copierRequired) : null,
      gen, genByDay, genTotal, genDates: dates,
      genAvg: dates.length ? genTotal / dates.length : 0,
      genLatest: genWorked.length ? genWorked[genWorked.length - 1] : null,
      genPrevious: genWorked.length > 1 ? genWorked[genWorked.length - 2] : null
    };
  }

  // Departments are always shown apart, in this order.
  const DEPT_ORDER = ['IPSS', 'BRANCHES', 'AIOS', 'DCP CON', 'OSS'];
  function byDepartment(rows) {
    const g = new Map(), rank = d => { const i = DEPT_ORDER.indexOf(d); return i < 0 ? 99 : i; };
    rows.forEach(r => { if (!g.has(r.department)) g.set(r.department, []); g.get(r.department).push(r); });
    return [...g].map(([department, list]) => ({ department, list })).sort((a, b) => rank(a.department) - rank(b.department) || a.department.localeCompare(b.department));
  }
  // The engineers' two maps. Branch jobs are done by IPSS technicians.
  const MAP_GROUPS = [{ id: 'ipss', title: 'IPSSD technicians', departments: ['IPSS', 'BRANCHES'] }, { id: 'aios', title: 'AIOS & DCP technicians', departments: ['AIOS', 'DCP CON'] }];

  // Field service engineers: jobs closed on each one's own last working day, and jobs waiting too long.
  function engineers(D) {
    const visits = clean(D.technicianVisitsList);
    const groups = new Map();
    visits.forEach(v => {
      const k = `${v.technician}|${v.department}`;
      if (!groups.has(k)) groups.set(k, { key: k, raw: v.technician, name: titleCase(v.technician), department: v.department, day: v.day, jobs: [] });
      const g = groups.get(k);
      if (v.day > g.day) g.day = v.day;
      const taken = daysBetween(v.callDate, v.day);
      g.jobs.push({ ...v, taken: Number.isFinite(taken) && taken >= 0 ? taken : null });
    });
    const days = [...groups.values()].filter(g => isTechnician(g.raw));
    days.forEach(g => {
      g.jobs.sort((a, b) => a.callDate.localeCompare(b.callDate));
      g.dayText = dayText(g.day);
      g.onMap = g.jobs.filter(j => j.latitude != null).length;
      const t = g.jobs.filter(j => j.taken != null);
      g.avgTaken = t.length ? sum(t, 'taken') / t.length : null;
    });
    days.sort((a, b) => b.day.localeCompare(a.day) || b.jobs.length - a.jobs.length || a.name.localeCompare(b.name));
    const newest = days.length ? days[0].day : null;
    const onNewest = days.filter(g => g.day === newest);

    const all = clean(D.technicianOldJobsList);
    const last = all.map(t => t.lastJobReceived).filter(Boolean).sort().pop();
    const old = all.filter(t => isTechnician(t.technician) && (!last || (t.lastJobReceived && daysBetween(t.lastJobReceived, last) <= ACTIVE_DAYS)));
    // Jobs of the last 30 days that are not closed: breakdowns after a week, services from the first day.
    const oldList = (count, overWeek, oldest, received, closed) => {
      const list = old.filter(t => t[count] > 0).map(t => ({
        raw: t.technician, name: titleCase(t.technician), department: t.department, count: t[count], overWeek: t[overWeek], oldest: t[oldest], received: t[received], closed: t[closed]
      })).sort((a, b) => b.count - a.count || b.oldest - a.oldest);
      const departments = byDepartment(old).map(({ department, list: all }) => {
        const mine = list.filter(r => r.department === department);
        return { department, list: mine, total: sum(mine, 'count'), received: sum(all, received), closed: sum(all, closed), oldest: Math.max(0, ...mine.map(r => r.oldest)) };
      }).filter(d => d.total || d.closed);
      return { list, departments, total: sum(list, 'count'), received: sum(old, received), closed: sum(old, closed), people: new Set(list.map(r => r.raw)).size };
    };
    return {
      ready: visits.length > 0,
      maps: MAP_GROUPS.map(m => { const mine = days.filter(g => m.departments.includes(g.department)); return { ...m, days: mine, jobs: mine.reduce((a, g) => a + g.jobs.length, 0), onMap: sum(mine, 'onMap'), people: new Set(mine.map(g => g.raw)).size }; }),
      dayDepartments: byDepartment(days).map(d => ({ ...d, jobs: d.list.reduce((a, g) => a + g.jobs.length, 0) })),
      days, jobs: visits.length, onMap: visits.filter(v => v.latitude != null).length,
      people: new Set(days.map(g => g.raw)).size,
      newestDay: dayText(newest), newestJobs: onNewest.reduce((a, g) => a + g.jobs.length, 0), newestPeople: new Set(onNewest.map(g => g.raw)).size,
      breakdowns: oldList('breakdownsWaiting', 'breakdownsWaiting', 'oldestBreakdownDays', 'breakdownsReceived', 'breakdownsClosed'),
      services: oldList('servicesWaiting', 'servicesOverWeek', 'oldestServiceDays', 'servicesReceived', 'servicesClosed')
    };
  }

  function followUps(D, P) {
    const list = clean(D.followUpCallsList).filter(r => !isTotalRow(r.coordinator)).map(r => ({
      raw: r.coordinator,
      name: personName(r.coordinator).name,
      achieved: num(r.achievedCalls), target: num(r.targetCalls) || 600,
      perDay: num(r.avgCallsPerDay)
    }));
    list.forEach(r => { r.pct = pct(r.achieved, r.target) || 0; r.onPace = r.pct >= P.elapsedPct; });
    list.sort(byDesc('pct'));
    const achieved = sum(list, 'achieved');
    const target = sum(list, 'target');
    return { list, achieved, target, pct: pct(achieved, target) || 0, onPace: list.filter(r => r.onPace).length, silent: list.filter(r => r.achieved === 0) };
  }

  function field(D, P) {
    const s = D.salesActivity || {};
    const feed = s.feed;
    if (!feed) return { available: false, state: s.state || 'loading', error: s.error || null };
    const team = feed.team || {};
    const allReps = clean(feed.reps).map(r => ({
      id: r.id, name: r.name, avatarUrl: r.avatarUrl || null, status: r.status || 'not_marked',
      visits: num(r.visitsToday), calls: num(r.callsToday),
      lastAt: r.lastActivityAt || null, lastType: r.lastActivityType || null,
      monthVisits: num(r.visitsThisMonth),
      monthTarget: r.targetVisitsThisMonth == null ? null : num(r.targetVisitsThisMonth),
      progress: r.progressPercent == null ? null : num(r.progressPercent)
    }));
    // Reps with nothing logged for 30 days are left out, here and in the team counts.
    const dated = allReps.some(r => Number.isFinite(Date.parse(r.lastAt)));
    const isActive = r => !dated || r.visits > 0 || r.calls > 0 || r.monthVisits > 0 || Date.now() - Date.parse(r.lastAt) <= ACTIVE_DAYS * 86400000;
    const reps = allReps.filter(isActive);
    const gone = status => allReps.filter(r => !isActive(r) && (!status || r.status === status)).length;
    const left = (total, status) => Math.max(0, num(total) - gone(status));
    reps.forEach(r => { r.touches = r.visits + r.calls; r.onPace = r.progress == null ? null : r.progress >= P.elapsedPct; });
    const activeToday = reps.filter(r => r.touches > 0);
    const inFieldIdle = reps.filter(r => r.status === 'field' && r.touches === 0);
    const targetVisits = team.targetVisitsThisMonth == null ? null : num(team.targetVisitsThisMonth);
    const generatedAt = Date.parse(feed.generatedAt);
    return {
      available: true,
      state: s.state, error: s.error || null,
      generatedAt: Number.isFinite(generatedAt) ? generatedAt : null,
      stale: Number.isFinite(generatedAt) && Date.now() - generatedAt > 5 * 60000,
      team: {
        activeReps: left(team.activeReps), inField: left(team.inField, 'field'), inOffice: left(team.inOffice, 'office'),
        onLeave: left(team.onLeave, 'leave'), notMarked: left(team.notMarked, 'not_marked'),
        visitsToday: num(team.visitsToday), callsToday: num(team.callsToday),
        visitsMonth: num(team.visitsThisMonth), targetVisits,
        assignmentsOpen: num(team.assignmentsOpen), assignmentsOverdue: num(team.assignmentsOverdue)
      },
      monthPct: targetVisits ? pct(team.visitsThisMonth, targetVisits) : null,
      visitsNeededPerDay: targetVisits && P.daysLeft > 0 ? Math.max(0, targetVisits - num(team.visitsThisMonth)) / P.daysLeft : null,
      reps,
      leaderboard: [...reps].sort((a, b) => (b.visits - a.visits) || (b.calls - a.calls) || a.name.localeCompare(b.name)),
      monthBoard: [...reps].sort((a, b) => num(b.progress) - num(a.progress) || b.monthVisits - a.monthVisits),
      activeToday: activeToday.length,
      inFieldIdle,
      recent: clean(feed.recentActivity).map(a => ({ at: a.at, repId: a.repId, repName: a.repName, type: a.type, label: a.label }))
    };
  }

  // ---------------------------------------------------------------- champions
  function champions(m) {
    const out = [];
    const add = (category, person, value, detail, extra = {}) => { if (person) out.push({ category, name: person, value, detail, ...extra }); };
    const topDiv = [...m.revenue.divisions].filter(d => d.pct != null).sort((a, b) => b.pct - a.pct)[0];
    if (topDiv) add('Top division vs projection', topDiv.name, `${fmtPct(topDiv.pct)}`, `${fmtLkr(topDiv.actual)} of ${fmtLkr(topDiv.projection)}`, { kind: 'division' });
    const field = m.field;
    if (field.available && field.leaderboard[0] && field.leaderboard[0].touches > 0) {
      const r = field.leaderboard[0];
      add('Field sales star today', r.name, `${r.visits} visits`, `${r.calls} calls logged today`, { rep: r, kind: 'rep' });
    }
    if (field.available) {
      const r = field.monthBoard.find(x => x.progress != null);
      if (r) add('Monthly visit leader', r.name, `${r.progress}%`, `${r.monthVisits} of ${r.monthTarget} visits`, { rep: r, kind: 'rep' });
    }
    const c = [...m.service.coordinators].filter(x => x.pct != null).sort((a, b) => b.pct - a.pct)[0];
    if (c) add('Top copier coordinator', c.name + (c.role ? ` (${c.role})` : ''), fmtPct(c.pct), `${fmtLkr(c.actual)} invoiced`, { raw: c.raw });
    const tl = m.service.teamLeaders.filter(x => x.pct != null).sort((a, b) => b.pct - a.pct)[0];
    if (tl) add('Top team leader', tl.name, fmtPct(tl.pct), `${fmtLkr(tl.actual)} of ${fmtLkr(tl.target)}`, { raw: tl.raw });
    const t = m.service.techs[0];
    if (t) add('Top copier technician', t.name, fmtLkr(t.total), `${t.area} • ${fmtPct(pct(t.total, m.service.techTotal))} of team turnover`, { raw: t.raw });
    const p = m.sales.printer[0];
    if (p) add('Printer consumables leader', p.name, fmtLkr(p.actual), p.pct != null ? `${fmtPct(p.pct)} of target` : 'No target set', { raw: p.raw });
    const tn = m.sales.toner[0];
    if (tn) add('Toner sales leader', tn.name, fmtLkr(tn.value), `${tn.qty} units`, { raw: tn.raw });
    const f = m.followUps.list[0];
    if (f && f.achieved > 0) add('Follow-up calls champion', f.name, fmtPct(f.pct), `${f.achieved} of ${f.target} calls`, { raw: f.raw });
    const g = m.pipeline.gen[0];
    if (g && g.mtd > 0) add('Estimate generation leader', g.name, `${g.mtd} estimates`, 'Month to date', { raw: g.raw });
    return out;
  }

  // ---------------------------------------------------------------- insights
  function insights(m) {
    const P = m.period;
    const list = [];
    const add = (severity, area, title, text, page) => list.push({ severity, area, title, text, page });
    const R = m.revenue.total;

    if (R.projection > 0) {
      const behind = R.paceRatio != null && R.paceRatio < 1;
      add(R.paceRatio == null ? 'info' : R.paceRatio >= 1 ? 'good' : R.paceRatio >= 0.6 ? 'warning' : 'critical', 'Revenue',
        behind ? 'CSBM revenue is behind month pace' : 'CSBM revenue is on pace',
        `${fmtLkr(R.actual)} is ${fmtPct(R.pct)} of the ${fmtLkr(R.projection)} projection with ${fmtPct(P.elapsedPct)} of ${P.monthName} gone. ` +
        (P.daysLeft > 0 ? `At today's run-rate the month closes near ${fmtLkr(R.forecast)} (${fmtPct(R.forecastPct)}). ` : '') +
        (P.daysLeft === 0 ? `The month has ended${R.gap > 0 ? ` ${fmtLkr(R.gap)} short` : ''}.` : R.gap > 0 ? `Closing the gap needs ${fmtLkr(R.requiredPerDay)} a day for the remaining ${P.daysLeft} days.` : 'Projection already met.'), 'revenue');
    }
    const lagging = m.revenue.divisions.filter(d => d.status === 'critical' && d.projection > 0).sort((a, b) => b.gap - a.gap);
    if (lagging.length) {
      add('critical', 'Revenue', `${lagging.length} division${lagging.length > 1 ? 's' : ''} far behind pace`,
        lagging.slice(0, 3).map(d => `${d.name} ${fmtPct(d.pct)} (gap ${fmtLkr(d.gap)})`).join(', ') +
        (lagging.length > 3 ? ` and ${lagging.length - 3} more.` : '.'), 'revenue');
    }
    const ahead = m.revenue.divisions.filter(d => d.status === 'good');
    if (ahead.length) add('good', 'Revenue', `${ahead.length} division${ahead.length > 1 ? 's' : ''} ahead of pace`, ahead.map(d => `${d.name} ${fmtPct(d.pct)}`).join(', ') + '.', 'revenue');

    const Dt = m.debtors;
    if (Dt.total > 0) {
      const worst = Dt.departments[0];
      add(Dt.pct >= 15 ? 'critical' : Dt.pct >= 10 ? 'warning' : 'good', 'Debtors', 'Over-90-day debt exposure',
        `${fmtLkr(Dt.over90)} of ${fmtLkr(Dt.total)} owed (${fmtPct(Dt.pct)}) is over 90 days.` +
        (worst ? ` ${worst.name} holds the most: ${fmtLkr(worst.over90)} (${fmtPct(worst.shareOfRisk)} of all overdue).` : ''), 'debtors');
      const hot = Dt.departments.filter(d => d.pct >= 20 && d.over90 >= 1e6);
      if (hot.length) add('warning', 'Debtors', 'Departments with high overdue ratio', hot.map(d => `${d.name} ${fmtPct(d.pct)}`).join(', ') + ' of their book is over 90 days.', 'debtors');
    }

    const S = m.service;
    if (S.coordTarget > 0) {
      add(S.paceRatio >= 1 ? 'good' : S.paceRatio >= 0.6 ? 'warning' : 'critical', 'Copier service', 'Copier coordinators vs target',
        `${fmtLkr(S.coordActual)} of ${fmtLkr(S.coordTarget)} (${fmtPct(S.coordPct)}) with ${fmtPct(P.elapsedPct)} of the month gone.`, 'service');
      const zero = S.coordinators.filter(c => c.target > 0 && c.actual <= 0);
      if (zero.length) add('warning', 'Copier service', 'Coordinators with no invoicing yet', zero.map(c => c.name + (c.role ? ` ${c.role}` : '')).join(', ') + ` have a target but nothing invoiced this month.`, 'service');
    }
    if (S.areas.length > 1) {
      const top = S.areas[0];
      add('info', 'Copier service', `${top.area} drives ${fmtPct(top.share)} of technician turnover`,
        `${top.count} technicians there average ${fmtLkr(top.perTech)} each; team average is ${fmtLkr(S.techAvg)}.`, 'service');
    }

    const Sl = m.sales;
    if (Sl.printer.length) {
      const noTarget = Sl.printer.length - Sl.printerWithTarget;
      add(Sl.printerTop3Share > 60 ? 'warning' : 'info', 'Sales', 'Printer consumables concentration',
        `Top 3 sellers bring ${fmtPct(Sl.printerTop3Share)} of ${fmtLkr(Sl.printerTotal)}.` + (noTarget ? ` ${noTarget} of ${Sl.printer.length} sellers have no target in the sheet.` : ''), 'sales');
    }
    if (Sl.toner.length) {
      add('info', 'Sales', 'Toner sales mix',
        `${Sl.tonerQty} units for ${fmtLkr(Sl.tonerTotal)} (avg ${fmtLkr(Sl.tonerAvgUnit)} per unit). Top 3 sellers: ${fmtPct(Sl.tonerTop3Share)}.` +
        (Sl.tonerHasTargets ? '' : ' Targets are not filled in the sheet yet.'), 'sales');
    }

    const Pp = m.pipeline;
    if (Pp.pendingTotal > 0) {
      add('info', 'Pipeline', 'Pending AMC and estimates', `${fmtLkr(Pp.pendingTotal)} waiting: AMC ${fmtLkr(Pp.amcTotal)}, estimates ${fmtLkr(Pp.estTotal)}.` +
        (R.gap > 0 ? ` That is ${fmtPct(pct(Pp.pendingTotal, R.gap))} of the remaining revenue gap.` : ''), 'pipeline');
    }
    if (Pp.copierRequired && Pp.dailyReady) {
      add(Pp.todayVsRequired >= 100 ? 'good' : Pp.todayVsRequired >= 60 ? 'warning' : 'critical', 'Pipeline', `Copier invoicing on ${Pp.invoiceDay} vs need`,
        `${fmtLkr(Pp.todayTotal)} invoiced on ${Pp.invoiceDay}; copier division needs about ${fmtLkr(Pp.copierRequired)} a day to reach projection.`, 'pipeline');
    }
    if (Pp.genLatest && Pp.genPrevious) {
      const d = Pp.genLatest.count - Pp.genPrevious.count;
      add(d >= 0 ? 'good' : 'warning', 'Pipeline', `Estimates generated ${d >= 0 ? 'up' : 'down'} on ${shortDate(Pp.genLatest.date)}`,
        `${Pp.genLatest.count} estimates vs ${Pp.genPrevious.count} on ${shortDate(Pp.genPrevious.date)}; ${Pp.genTotal} this month (${Pp.genAvg.toFixed(1)} a day).`, 'pipeline');
    }

    const F = m.followUps;
    if (F.list.length) {
      add(F.onPace >= F.list.length / 2 ? 'good' : 'warning', 'Follow-ups', 'Follow-up call pace',
        `${F.onPace} of ${F.list.length} coordinators are on pace (${F.achieved} of ${F.target} calls, ${fmtPct(F.pct)}).` +
        (F.silent.length ? ` No calls yet: ${F.silent.map(s => s.name).join(', ')}.` : ''), 'pipeline');
    }

    const E = m.engineers;
    if (E.breakdowns.total > 0) {
      const worst = E.breakdowns.list[0];
      add('warning', 'Field service', 'Breakdowns open for more than a week',
        `${E.breakdowns.total.toLocaleString('en-US')} breakdowns with ${E.breakdowns.people} active engineers, received in the last 30 days and still open after a week. By department: ${E.breakdowns.departments.filter(d => d.total).map(d => `${d.department} ${d.total.toLocaleString('en-US')}`).join(', ')}. ${worst.name} (${worst.department}) has the most: ${worst.count.toLocaleString('en-US')}.`, 'engineers');
    }

    const Fl = m.field;
    if (Fl.available) {
      const T = Fl.team;
      const C = m.calendar;
      if (Fl.monthPct != null) {
        const ratio = C.elapsedPct > 0 ? Fl.monthPct / C.elapsedPct : null;
        add(ratio >= 1 ? 'good' : ratio >= 0.7 ? 'warning' : 'critical', 'Field sales', 'Monthly visit target',
          `${T.visitsMonth} of ${T.targetVisits} visits (${fmtPct(Fl.monthPct)}). Needs ${Math.ceil(Fl.visitsNeededPerDay)} visits a day to finish.`, 'field');
      }
      if (T.notMarked > 0) add('warning', 'Field sales', `${T.notMarked} rep${T.notMarked > 1 ? 's have' : ' has'} not marked attendance`, 'Attendance is still open for today.', 'field');
      if (Fl.inFieldIdle.length) add('warning', 'Field sales', `${Fl.inFieldIdle.length} rep${Fl.inFieldIdle.length > 1 ? 's' : ''} in the field with no activity logged`, Fl.inFieldIdle.slice(0, 4).map(r => r.name).join(', ') + '.', 'field');
      if (T.assignmentsOverdue > 0) add('critical', 'Field sales', `${T.assignmentsOverdue} overdue assigned visit${T.assignmentsOverdue > 1 ? 's' : ''}`, `${T.assignmentsOpen} assignments open in total.`, 'field');
      if (T.visitsToday + T.callsToday > 0) add('good', 'Field sales', 'Customer touches today', `${T.visitsToday} visits and ${T.callsToday} calls by ${Fl.activeToday} active reps.`, 'field');
    }

    const stalePeriods = Object.entries(m.sheetPeriods || {}).filter(([, mon]) => mon && mon !== P.monthName.toUpperCase());
    if (stalePeriods.length) {
      add('warning', 'Data', 'Some sheet tabs show another month',
        stalePeriods.map(([k, mon]) => `${titleCase(k.replace(/_/g, ' '))}: ${titleCase(mon)}`).join(', ') + `. Pace figures assume ${P.monthName}.`, 'insights');
    }

    const order = { critical: 0, warning: 1, good: 2, info: 3 };
    return list.sort((a, b) => order[a.severity] - order[b.severity]);
  }

  // ---------------------------------------------------------------- format
  // Same rule as the smartboard app: millions from one million up ("LKR 1.25M",
  // "LKR 84.0M"), the full figure below that ("LKR 448,721").
  function fmtLkr(v) {
    const n = num(v), a = Math.round(Math.abs(n));
    const fixed = (x, d) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    const text = a >= 9995000 ? `${fixed(a / 1e6, 1)}M` : a >= 1e6 ? `${fixed(a / 1e6, 2)}M` : fixed(a, 0);
    return `${n < 0 && a > 0 ? '-' : ''}LKR ${text}`;
  }
  function fmtPct(v, digits) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const d = digits != null ? digits : (Math.abs(n) < 10 ? 1 : 0);
    return `${n.toFixed(d)}%`;
  }
  function shortDate(label) {
    const m = String(label || '').match(/^(\d{1,2})[-\s/]([A-Za-z]{3})/);
    return m ? `${m[1]} ${m[2]}` : String(label || '');
  }

  // ---------------------------------------------------------------- main
  function analyze(D = window.DashboardData, now = new Date()) {
    const P = period(now, D.sheetMonth);
    const calendar = period(now); // the sales app is always on today's month
    const rev = revenue(D, P);
    const m = {
      period: P, calendar,
      sheetMonth: (D.sheetPeriods && (D.sheetPeriods.COPIER_COORDINATORS || D.sheetPeriods.CSBM_PROJECTION)) || null,
      sheetPeriods: D.sheetPeriods || {},
      revenue: rev,
      debtors: debtors(D),
      service: service(D, P),
      sales: sales(D),
      followUps: followUps(D, P),
      engineers: engineers(D),
      field: field(D, calendar)
    };
    m.pipeline = pipeline(D, P, rev);
    m.champions = champions(m);
    m.insights = insights(m);
    m.score = {
      critical: m.insights.filter(i => i.severity === 'critical').length,
      warning: m.insights.filter(i => i.severity === 'warning').length,
      good: m.insights.filter(i => i.severity === 'good').length
    };
    return m;
  }

  return { analyze, period, fmtLkr, fmtPct, shortDate, dayText, titleCase, pct };
})();

if (typeof window !== 'undefined') window.Analytics = Analytics;
if (typeof module !== 'undefined' && module.exports) module.exports = Analytics;
