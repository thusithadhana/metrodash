/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - DASHBOARD WEB APPLICATION
 * Google Sheets Live Synchronisation Engine & Telemetry Parser
 */

const GoogleSheetsAPI = {
  // "Dashboard App Data": filled every working morning by the Main sheet's script.
  // The smartboard app reads the same tabs, and the tabs keep their IDs.
  SHEET_ID: "1P4JbLRkAN6RAuefF-1v2fIQlMTn9HVgEbq_8PWdBQu4",

  GIDS: {
    AMC_PENDING: "1686118287",
    FOLLOW_UP_CALLS: "586284773",
    ESTIMATE_PENDING: "1117854946",
    COPIER_COORDINATORS: "1958251979",
    COPIER_TEAM_LEADERS: "868298126",
    PRINTER_CONSUMABLES: "2000978731",
    TONER_SALES: "101349919",
    CSBM_PROJECTION: "1116353649",
    CSBM_DEBTORS: "618262882",
    COPIER_TECHNICIANS: "999745263",
    DAILY_COPIER_INVOICED: "1629372102",
    DAILY_AMC_INVOICED: "731872940",
    DAILY_ESTIMATE_INVOICED: "326684079",
    DAILY_GENERATE_ESTIMATE_COPIER: "1855640165",
    DAILY_DEPARTMENT_INVOICED: "141353090",
    TECHNICIAN_OLD_JOBS: "1195175868",
    TECHNICIAN_VISITS: "1849626532",
    TECHNICIAN_JOBS_IPSS: "460232255",
    TECHNICIAN_JOBS_AIOS: "373512706",
    TECHNICIAN_JOBS_DCP: "1705955894",
    TECHNICIAN_JOBS_OSS: "1797266856"
  },

  MONTHS: ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"],
  // "9-Dec-2026" -> "2026-12-09"; null when it is not a day.
  isoDay(label) {
    const m = String(label || "").trim().match(/^(\d{1,2})[-\s\/]([A-Za-z]{3})[a-z]*[-\s\/](\d{4})$/);
    const month = m ? this.MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
    return month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
  },
  isIsoDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "").trim()); },

  parseCsvLines(csv) {
    const lines = csv.split(/\r?\n/);
    const result = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const tokens = [];
      let sb = "";
      let inQuotes = false;

      for (let i = 0; i < trimmed.length; i++) {
        const c = trimmed[i];
        if (c === '"') {
          inQuotes = !inQuotes;
        } else if (c === ',' && !inQuotes) {
          tokens.push(sb.trim());
          sb = "";
        } else {
          sb += c;
        }
      }
      tokens.push(sb.trim());
      if (tokens.some(t => t.length > 0)) {
        result.push(tokens);
      }
    }
    return result;
  },

  cleanNumber(str) {
    if (!str) return 0.0;
    const cleaned = String(str)
      .replace(/"/g, "")
      .replace(/,/g, "")
      .replace(/%/g, "")
      .replace(/LKR/gi, "")
      .trim();
    const num = parseFloat(cleaned);
    return Number.isFinite(num) ? num : 0.0;
  },

  calculatePercentage(numerator, denominator, decimalPlaces = 1) {
    const top = Number(numerator);
    const bottom = Number(denominator);
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= 0) return 0;
    return Number(((top / bottom) * 100).toFixed(decimalPlaces));
  },

  isTotalOrEmpty(label) {
    if (!label) return true;
    const u = String(label).trim().toUpperCase();
    return u.startsWith("TOTAL") || u.startsWith("GRAND TOTAL") || u === "-" || u.startsWith("-NO SALES");
  },

  async fetchSingleSheet(sheetId, gid) {
    const endpoints = [
      `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`,
      `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${gid}`
    ];

    for (const url of endpoints) {
      try {
        const resp = await fetch(url, { method: 'GET', mode: 'cors' });
        if (resp.ok) {
          const text = await resp.text();
          if (text && !text.includes("<html") && !text.includes("<head")) {
            return text;
          }
        }
      } catch (_e) {
        // Continue to alternate endpoint
      }
    }
    return null;
  },

  // Staff photos: an optional tab named "Photos" with the columns Name and Photo,
  // filled by the MetroDash Staff Photos program. Same rules as the smartboard app.
  photoKey(name) {
    return String(name || "").toUpperCase().replace(/[.\s]+/g, " ").trim().replace(/ AMC$/, "").replace(/ EST$/, "").trim();
  },

  // A Drive share link opens a web page, so it is turned into a picture address.
  photoUrl(link) {
    const url = String(link || "").trim();
    if (!url.startsWith("https://")) return null;
    const m = url.match(/^https:\/\/(?:drive|docs)\.google\.com\/(?:file\/d\/|(?:open|uc|thumbnail)\?(?:[^#]*&)?id=)([A-Za-z0-9_-]{10,})/);
    return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w400` : url;
  },

  // Google answers with the first tab when "Photos" does not exist, so anything
  // without the two headings counts as no photos.
  parsePhotos(rows) {
    const head = rows[0] || [];
    if (!/name/i.test(head[0] || "") || !/photo/i.test(head[1] || "")) return {};
    const photos = {};
    rows.slice(1).forEach(cols => {
      const key = this.photoKey(cols[0]);
      const url = this.photoUrl(cols[1]);
      if (key && url) photos[key] = url;
    });
    return photos;
  },

  // When the tab cannot be read, the photos already on screen stay.
  async syncPhotos(sheetId) {
    try {
      const resp = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&headers=1&sheet=Photos`);
      if (!resp.ok) return;
      const text = await resp.text();
      if (!text.includes("<html")) DashboardData.staffPhotos = this.parsePhotos(this.parseCsvLines(text));
    } catch (_e) { }
  },

  async syncAllSheets(onProgress) {
    const sheetId = this.SHEET_ID;
    let successCount = 0;
    const totalGids = Object.keys(this.GIDS).length;

    // Concurrently fetch all sheets
    const fetchPromises = Object.entries(this.GIDS).map(async ([key, gid]) => {
      try {
        const csv = await this.fetchSingleSheet(sheetId, gid);
        if (csv) {
          successCount++;
          if (onProgress) onProgress(successCount, totalGids, key);
          return { key, csv };
        }
      } catch (_err) { }
      return { key, csv: null };
    });

    const [results] = await Promise.all([Promise.all(fetchPromises), this.syncPhotos(sheetId)]);

    // Apply live parsed data if fetched
    results.forEach(({ key, csv }) => {
      if (!csv) return;
      const rows = this.parseCsvLines(csv);
      if (rows.length <= 1) return;
      const dataRows = rows.slice(1);

      // Remember which month each tab's headers name (e.g. "DECEMBER TARGET").
      const monthMatch = (rows[0] || []).join(' ').match(/\b(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER)\b/i);
      DashboardData.sheetPeriods = DashboardData.sheetPeriods || {};
      DashboardData.sheetPeriods[key] = monthMatch ? monthMatch[1].toUpperCase() : null;

      switch (key) {
        case "AMC_PENDING":
          DashboardData.amcPendingList = dataRows.map(cols => ({
            coordinator: (cols[0] || "").replace(/"/g, "").trim(),
            pendingAmount: this.cleanNumber(cols[1])
          })).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "FOLLOW_UP_CALLS":
          DashboardData.followUpCallsList = dataRows.map(cols => {
            const achievedCalls = parseInt(this.cleanNumber(cols[1]), 10) || 0;
            const targetCalls = parseInt(this.cleanNumber(cols[2]), 10) || 600;
            return {
              coordinator: (cols[0] || "").replace(/"/g, "").trim(),
              achievedCalls,
              targetCalls,
              avgCallsPerDay: this.cleanNumber(cols[3]),
              method: (cols[4] || "30 Call * 20 Day").replace(/"/g, "").trim(),
              achievedPercentage: this.calculatePercentage(achievedCalls, targetCalls, 2)
            };
          }).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "ESTIMATE_PENDING":
          DashboardData.estimatePendingList = dataRows.map(cols => ({
            coordinator: (cols[0] || "").replace(/"/g, "").trim(),
            pendingAmount: this.cleanNumber(cols[1])
          })).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "COPIER_COORDINATORS":
          DashboardData.copierCoordinatorsList = dataRows.map(cols => {
            const coordinator = (cols[0] || "").replace(/"/g, "").trim();
            const target = this.cleanNumber(cols[1]);
            const actual = this.cleanNumber(cols[2]);
            const hasTarget = target > 0;
            const pct = hasTarget ? this.calculatePercentage(actual, target) : 0;
            return {
              coordinator,
              targetAmount: target,
              actualAmount: actual,
              achievementPercentage: pct,
              hasTarget: hasTarget
            };
          }).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "COPIER_TEAM_LEADERS":
          DashboardData.copierTeamLeadersList = dataRows.map(cols => {
            const teamLeader = (cols[0] || "").replace(/"/g, "").trim();
            const target = this.cleanNumber(cols[1]);
            const actual = this.cleanNumber(cols[2]);
            const hasTarget = target > 0;
            const pct = hasTarget ? this.calculatePercentage(actual, target) : 0;
            return {
              teamLeader,
              targetAmount: target,
              actualAmount: actual,
              achievementPercentage: pct,
              hasTarget: hasTarget
            };
          }).filter(it => !this.isTotalOrEmpty(it.teamLeader));
          break;

        case "PRINTER_CONSUMABLES":
          DashboardData.printerConsumablesList = dataRows.map(cols => {
            const salesperson = (cols[0] || "").replace(/"/g, "").trim();
            const target = this.cleanNumber(cols[1]);
            const actual = this.cleanNumber(cols[2]);
            const hasTarget = target > 0;
            const pct = hasTarget ? this.calculatePercentage(actual, target) : 0;
            return {
              salesperson,
              targetAmount: target,
              actualAmount: actual,
              achievementPercentage: pct,
              hasTarget: hasTarget
            };
          }).filter(it => !this.isTotalOrEmpty(it.salesperson) && (it.targetAmount > 0 || it.actualAmount > 0));
          break;

        case "TONER_SALES": {
          // The live sheet has separate quantity and sales targets. Resolve by
          // header so a target quantity is never mistaken for a currency target.
          const tonerHeaders = (rows[0] || []).map(value => String(value).toLowerCase().replace(/[^a-z]/g, ""));
          const tonerColumn = (matches, fallback) => {
            const index = tonerHeaders.findIndex(header => matches.every(part => header.includes(part)));
            return index >= 0 ? index : fallback;
          };
          const tonerNameColumn = tonerColumn(["salesperson"], 0);
          const tonerQuantityColumn = tonerColumn(["actual", "quantity"], 1);
          const tonerSalesColumn = tonerColumn(["actual", "sales"], 2);
          const tonerTargetQuantityColumn = tonerColumn(["target", "quantity"], 3);
          const tonerTargetSalesColumn = tonerColumn(["target", "sales"], rows[0]?.length > 4 ? 4 : 3);
          DashboardData.tonerSalesList = dataRows.map(cols => {
            const salesperson = (cols[tonerNameColumn] || "").replace(/"/g, "").trim();
            const quantity = parseInt(this.cleanNumber(cols[tonerQuantityColumn]), 10) || 0;
            const salesValue = this.cleanNumber(cols[tonerSalesColumn]);
            const targetQuantity = this.cleanNumber(cols[tonerTargetQuantityColumn]);
            const target = this.cleanNumber(cols[tonerTargetSalesColumn]);
            const hasTarget = target > 0;
            const achievementPercentage = hasTarget ? this.calculatePercentage(salesValue, target) : 0;
            const quantityAchievementPercentage = targetQuantity > 0
              ? this.calculatePercentage(quantity, targetQuantity)
              : 0;
            return {
              salesperson,
              quantity,
              salesValue,
              actualAmount: salesValue,
              targetQuantity,
              targetAmount: target,
              achievementPercentage,
              quantityAchievementPercentage,
              hasTarget
            };
          }).filter(it => !this.isTotalOrEmpty(it.salesperson) && (it.salesValue > 0 || it.quantity > 0 || it.targetAmount > 0));
          break;
        }

        case "CSBM_PROJECTION":
          DashboardData.csbmProjectionList = dataRows.map(cols => {
            const projectionAmount = this.cleanNumber(cols[1]);
            const actualAmount = this.cleanNumber(cols[2]);
            return {
              department: (cols[0] || "").replace(/"/g, "").trim(),
              projectionAmount,
              actualAmount,
              achievementPercentage: this.calculatePercentage(actualAmount, projectionAmount)
            };
          }).filter(it => !this.isTotalOrEmpty(it.department));
          break;

        case "CSBM_DEBTORS":
          DashboardData.csbmDebtorsList = dataRows.map(cols => {
            const totalDebtors = this.cleanNumber(cols[1]);
            const over90Days = this.cleanNumber(cols[2]);
            return {
              department: (cols[0] || "").replace(/"/g, "").trim(),
              totalDebtors,
              over90Days,
              overduePercentage: this.calculatePercentage(over90Days, totalDebtors)
            };
          }).filter(it => !this.isTotalOrEmpty(it.department));
          break;

        case "COPIER_TECHNICIANS":
          DashboardData.copierTechniciansList = dataRows.map(cols => {
            const amc = this.cleanNumber(cols[1]);
            const est = this.cleanNumber(cols[2]);
            const tot = this.cleanNumber(cols[3]) || (amc + est);
            return {
              technicianName: (cols[0] || "").replace(/"/g, "").trim(),
              amcTurnover: amc,
              estimateTurnover: est,
              totalTurnover: tot,
              area: (cols[4] || "COLOMBO").replace(/"/g, "").trim()
            };
          }).filter(it => !this.isTotalOrEmpty(it.technicianName));
          break;

        case "DAILY_COPIER_INVOICED":
          DashboardData.copierInvoiceDate = this.isIsoDay(dataRows[0][2]) ? dataRows[0][2].trim() : null;
          DashboardData.dailyCopierInvoicedList = dataRows.map(cols => ({
            coordinator: (cols[0] || "").replace(/"/g, "").trim(),
            invoicedValue: this.cleanNumber(cols[1])
          })).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "DAILY_AMC_INVOICED":
          DashboardData.dailyAmcInvoicedList = dataRows.map(cols => ({
            coordinator: (cols[0] || "").replace(/"/g, "").trim(),
            invoicedValue: this.cleanNumber(cols[1])
          })).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "DAILY_ESTIMATE_INVOICED":
          DashboardData.dailyEstimateInvoicedList = dataRows.map(cols => ({
            coordinator: (cols[0] || "").replace(/"/g, "").trim(),
            invoicedValue: this.cleanNumber(cols[1])
          })).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;

        case "DAILY_DEPARTMENT_INVOICED":
          // Value on the newest invoice day, then the department's own last invoice day and its value:
          // a department that invoiced nothing on the newest day still shows its own last day.
          DashboardData.departmentInvoicedList = dataRows.map(cols => {
            const own = this.isIsoDay(cols[5]);
            return {
              department: (cols[0] || "").trim(),
              value: this.cleanNumber(own ? cols[6] : cols[1]),
              day: own ? cols[5].trim() : this.isIsoDay(cols[2]) ? cols[2].trim() : null
            };
          }).filter(it => !this.isTotalOrEmpty(it.department));
          break;

        case "TECHNICIAN_JOBS_IPSS":
        case "TECHNICIAN_JOBS_AIOS":
        case "TECHNICIAN_JOBS_DCP":
        case "TECHNICIAN_JOBS_OSS":
          DashboardData.technicianJobs = {
            ...DashboardData.technicianJobs,
            [key]: dataRows.map(cols => ({ technician: (cols[0] || "").trim(), department: (cols[1] || "").trim(), receivedLast30Days: this.cleanNumber(cols[7]) }))
              .filter(it => !this.isTotalOrEmpty(it.technician))
          };
          break;

        case "TECHNICIAN_OLD_JOBS":
          DashboardData.technicianOldJobsList = dataRows.map(cols => ({
            technician: (cols[0] || "").trim(), department: (cols[1] || "").trim(),
            // Only jobs received in the last 30 days; the columns with older ones are left out.
            breakdownsReceived: this.cleanNumber(cols[12]), breakdownsClosed: this.cleanNumber(cols[13]), breakdownsWaiting: this.cleanNumber(cols[3]), oldestBreakdownDays: this.cleanNumber(cols[14]),
            servicesReceived: this.cleanNumber(cols[15]), servicesClosed: this.cleanNumber(cols[16]), servicesWaiting: this.cleanNumber(cols[17]) + this.cleanNumber(cols[18]), servicesOverWeek: this.cleanNumber(cols[18]), oldestServiceDays: this.cleanNumber(cols[19]),
            lastJobReceived: this.isIsoDay(cols[11]) ? cols[11].trim() : null
          })).filter(it => !this.isTotalOrEmpty(it.technician));
          break;

        case "TECHNICIAN_VISITS":
          DashboardData.technicianVisitsList = dataRows.map(cols => {
            const lat = parseFloat(cols[5]), lng = parseFloat(cols[6]);
            const inSriLanka = lat >= 5.5 && lat <= 10.2 && lng >= 79 && lng <= 82.3;
            return {
              technician: (cols[0] || "").trim(), department: (cols[1] || "").trim(), day: (cols[2] || "").trim(), jobType: (cols[3] || "").trim(), model: (cols[4] || "").trim(),
              latitude: inSriLanka ? lat : null, longitude: inSriLanka ? lng : null, callDate: (cols[7] || "").trim(), id: (cols[8] || "").trim()
            };
          }).filter(it => !this.isTotalOrEmpty(it.technician) && this.isIsoDay(it.day));
          break;

        case "DAILY_GENERATE_ESTIMATE_COPIER": {
          // Header: COORDINATOR, one column for each day of the month, then the total and the area.
          // Days after the last one with an estimate are left out: they have not been reported yet.
          let dayColumns = (rows[0] || [])
            .map((header, index) => ({ label: String(header).replace(/"/g, "").trim(), index }))
            .filter(col => col.index > 0 && this.isoDay(col.label));
          if (!dayColumns.length) break;
          DashboardData.sheetMonth = this.isoDay(dayColumns[0].label).slice(0, 7);
          const reported = dayColumns.filter(col => dataRows.some(cols => this.cleanNumber(cols[col.index]) > 0));
          dayColumns = dayColumns.slice(0, reported.length ? dayColumns.indexOf(reported[reported.length - 1]) + 1 : 1);

          DashboardData.dailyGenerateEstimateDates = dayColumns.map(col => col.label);
          DashboardData.dailyGenerateEstimateList = dataRows.map(cols => {
            const days = dayColumns.map(col => ({
              date: col.label,
              count: parseInt(this.cleanNumber(cols[col.index]), 10) || 0
            }));
            const counts = days.map(d => d.count);
            const last = counts.length - 1;
            return {
              coordinator: (cols[0] || "").replace(/"/g, "").trim().toUpperCase(),
              days,
              todayCount: counts[last] || 0,
              yesterdayCount: last > 0 ? counts[last - 1] : 0,
              weekCount: counts.slice(-7).reduce((a, b) => a + b, 0),
              monthToDateCount: counts.reduce((a, b) => a + b, 0)
            };
          }).filter(it => !this.isTotalOrEmpty(it.coordinator));
          break;
        }
      }
    });

    // Update Telemetry Sync Status
    const status = successCount >= 8 ? "GREEN" : (successCount > 0 ? "ORANGE" : "RED");
    DashboardData.sheetsSyncState = {
      status,
      lastSuccessTimestamp: successCount > 0 ? Date.now() : (DashboardData.sheetsSyncState && DashboardData.sheetsSyncState.lastSuccessTimestamp) || null,
      successCount,
      totalGids,
      errorMessage: successCount === 0 ? "Google Sheets could not be reached." : null,
      detailedDiagnostics: `Synchronized ${successCount} of ${totalGids} Google Sheets online.\nSpreadsheet ID: ${sheetId}\nCSBM Divisions: ${(DashboardData.csbmProjectionList || []).length}\nTechnicians Active: ${(DashboardData.copierTechniciansList || []).length}`
    };

    return { successCount, totalGids };
  }
};

