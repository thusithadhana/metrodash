/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - DASHBOARD WEB APPLICATION
 * Google Sheets Live Synchronisation Engine & Telemetry Parser
 */

const GoogleSheetsAPI = {
  spreadsheetUrl: "https://docs.google.com/spreadsheets/d/1zsZWpR_7K3-IseWDD1x3BRiF8R4Nwv3oD5fnHVN8JWM/edit?gid=1091775348#gid=1091775348",

  GIDS: {
    AMC_PENDING: "1091775348",
    FOLLOW_UP_CALLS: "1761910131",
    ESTIMATE_PENDING: "1542869218",
    COPIER_COORDINATORS: "2069222420",
    COPIER_TEAM_LEADERS: "928585394",
    PRINTER_CONSUMABLES: "2055931031",
    TONER_SALES: "366246877",
    CSBM_PROJECTION: "1936999907",
    CSBM_DEBTORS: "826965271",
    COPIER_TECHNICIANS: "0",
    DAILY_COPIER_INVOICED: "385963385",
    DAILY_AMC_INVOICED: "1103409338",
    DAILY_ESTIMATE_INVOICED: "1252741704",
    DAILY_GENERATE_ESTIMATE_COPIER: "1559892037"
  },

  extractSpreadsheetId(url) {
    if (!url) return "1zsZWpR_7K3-IseWDD1x3BRiF8R4Nwv3oD5fnHVN8JWM";
    const match = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) return match[1];
    if (url.indexOf('/') === -1 && url.trim().length > 10) return url.trim();
    return "1zsZWpR_7K3-IseWDD1x3BRiF8R4Nwv3oD5fnHVN8JWM";
  },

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
    const sheetId = this.extractSpreadsheetId(this.spreadsheetUrl);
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

        case "DAILY_GENERATE_ESTIMATE_COPIER": {
          // Header: COORDINATOR, <date>, <date>, ..., <blank total column>
          // Every named column after the first is a day; the unnamed trailing
          // column (and any "Total" column) is the sheet's own row total.
          const dayColumns = (rows[0] || [])
            .map((header, index) => ({ label: String(header).replace(/"/g, "").trim(), index }))
            .filter(col => col.index > 0 && col.label && !/total/i.test(col.label));
          if (!dayColumns.length) break;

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

