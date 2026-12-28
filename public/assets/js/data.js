/**
 * METROPOLITAN MANAGEMENT INTELLIGENCE - data store
 * Starts empty and holds no figures of its own. sheets-api.js adds each list once
 * its Google Sheets tab has been read; until then the cards say "Waiting for data".
 */

const DashboardData = {
  salesActivity: { state: 'loading', feed: null, error: null, receivedAt: null },
  sheetsSyncState: { status: 'CONNECTING', lastSuccessTimestamp: null, errorMessage: null }
};

if (typeof window !== 'undefined') window.DashboardData = DashboardData;
if (typeof module !== 'undefined' && module.exports) module.exports = DashboardData;
