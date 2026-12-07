# Metropolitan MI: Management Intelligence Dashboard

Live wall and desktop dashboard for Metropolitan Technologies (Pvt) Ltd.
Designed & developed by **Thusitha Dhananjaya**.

It combines two live sources and analyses them on its own:

- **Google Sheets** (14 tabs, public CSV export), refreshed every 60 s.
- **Sales Activity Feed** (the sales team's mobile app: visits, calls, attendance, photos), refreshed every 45 s through `server.js`.

---

## Run it

```powershell
cd "D:\dashboard website 13.11.2026"
npm start
```

Open `http://localhost:3000`, or `http://<this-PC's-IP>:3000` from a TV on the same network.
Node 18+ is required; there are no packages to install.

Useful URL options:

| Option | Effect |
|---|---|
| `#/field` (any page id) | Open on that page |
| `?pause` | Start with the slideshow paused |
| `?nosplash` | Skip the start-up splash |

Keyboard: `←` `→` change page, `Space` play/pause, `1`–`9` jump to a page, `T` theme, `F` fullscreen, `R` refresh now, `Esc` close menus.

Opening `index.html` directly still shows the Sheets pages, but the Field Sales page needs `npm start`.

---

## Pages

| # | Page | What it shows |
|---|---|---|
| 1 | Command Center | Month revenue vs projection, pace, forecast, field snapshot, debt, top alerts |
| 2 | Field Sales | Live rep cards with photos, visits and calls today, monthly visit targets, attendance, live activity |
| 3 | Revenue & Divisions | Division scorecard, pace status, contribution, gap to projection |
| 4 | Sales Teams | Printer consumables and toner leaderboards |
| 5 | Copier Service | Coordinators, team leaders, technicians, areas |
| 6 | Pipeline & Daily | Today's invoicing, AMC and estimate pending, estimates generated per day, follow-up calls |
| 7 | Debtors & Risk | Over-90-day exposure by department |
| 8 | Champions | Leaders picked from the live data |
| 9 | Insights | Findings ranked critical / warning / good / info |

All figures, rankings, champions and insights are recalculated from the live data on every refresh (`assets/js/analytics.js`). Nothing is typed in by hand.

---

## Files

| File | Role |
|---|---|
| `server.js` | Serves the site and proxies the sales feed and rep photos; keeps the API key server-side |
| `assets/js/sheets-api.js` | Reads the 14 Google Sheets tabs |
| `assets/js/sales-feed.js` | Polls the sales feed through the server |
| `assets/js/analytics.js` | Pace, forecast, rankings, champions, insights |
| `assets/js/views.js` | The nine pages |
| `assets/js/viz.js`, `ui.js` | Charts, counters, avatars, tooltips |
| `assets/js/app.js` | Navigation, slideshow, refresh loop, transitions |
| `assets/js/data.js` | Offline fallback numbers, shown only until the first sync succeeds |
| `assets/css/app.css` | All styling (dark and light themes) |

The previous design is kept in `_backup_2026-12-07_before_redesign/`.

---

## Settings and secrets (`.env`)

Copy `.env.example` to `.env`. `.env` is never served to browsers and is in `.gitignore`.

| Key | Meaning |
|---|---|
| `SALES_FEED_BASE_URL` | Sales feed server (https only) |
| `SALES_FEED_API_KEY` | Sales feed key. Never put it in browser code |
| `SALES_FEED_CONNECT_IP` | **Office only, approved by IT (7 Dec 2026).** The office FortiGate blocks the `sslip.io` name (category Dynamic DNS), so the server connects to the IP `129.121.113.128` instead. The vendor's real certificate is still fully verified for the hostname. Remove this line when hosting outside the office |
| `SALES_FEED_PIN_SHA256` | Optional, not used now: accept one exact certificate when a firewall re-signs the site |
| `SALES_FEED_CA_FILE` | Optional: a PEM file of a trusted private CA |
| `PORT` | Default 3000 |

If the Field Sales page says **"Blocked by the office firewall web filter"**, check that `SALES_FEED_CONNECT_IP` is set, or ask IT to allow `sales.129-121-113-128.sslip.io`. If the vendor's server ever moves to a new IP, update `SALES_FEED_CONNECT_IP`.

---

## Hosting online

Static hosting is not enough because the sales feed needs `server.js`. Use any Node host (a VPS, Render, Railway) and set the `.env` values there, without `SALES_FEED_CONNECT_IP`. The dashboard shows business figures, so add a login before making it public.
