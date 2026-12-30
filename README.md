# Metropolitan MI: Management Intelligence Dashboard

Live wall and desktop dashboard for Metropolitan Technologies (Pvt) Ltd.
Designed & developed by **Thusitha Dhananjaya**.

It combines two live sources and analyses them on its own:

- **Google Sheets** ("Dashboard App Data", 21 tabs, the same sheet as the smartboard app), refreshed every 60 s. An optional `Photos` tab (columns `Name`, `Photo`), filled by the MetroDash Staff Photos program, puts staff photos beside names.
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

Keyboard: `â†` `â†’` change page, `Space` play/pause, `1`â€“`9` jump to a page, `T` theme, `F` fullscreen, `R` refresh now, `Esc` close menus.

Opening `public/index.html` directly still shows the Sheets pages, but the Field Sales page needs `npm start`.

---

## Pages

| # | Page | What it shows |
|---|---|---|
| 1 | Command Center | Month revenue vs projection, pace, forecast, field snapshot, debt, top alerts |
| 2 | Field Sales | Visit map (each visit pinned where it happened; hover or tap a pin for customer, purpose, product, notes, place and photo), rep cards, visits and calls today, monthly visit targets, attendance, live activity with customer names |
| 3 | Revenue & Divisions | Division scorecard, pace status, contribution, gap to projection |
| 4 | Sales Teams | Printer consumables and toner leaderboards |
| 5 | Copier Service | Coordinators, team leaders, technicians, areas |
| 6 | Service Engineers | Map and job list of each engineer's last working day, breakdowns open over a week, service jobs open over a month |
| 7 | Pipeline & Daily | Last day invoiced, AMC and estimate pending, estimates generated per day, follow-up calls |
| 8 | Debtors & Risk | Over-90-day exposure by department |
| 9 | Champions | Leaders picked from the live data |
| 10 | Insights | Findings ranked critical / warning / good / info |

All figures, rankings, champions and insights are recalculated from the live data on every refresh (`public/assets/js/analytics.js`). Nothing is typed in by hand.

---

## Files

| File | Role |
|---|---|
| `server.js` | Serves the site and proxies the sales feed and rep photos; keeps the API key server-side |
| `src/worker.js`, `src/sales-*.js` | The same proxy on Cloudflare (key stored as a Cloudflare secret) |
| `wrangler.jsonc` | Cloudflare Worker deployment config |
| `public/` | The website: `index.html` and `assets/` |
| `public/assets/js/sheets-api.js` | Reads the 21 Google Sheets tabs |
| `public/assets/js/sales-feed.js` | Polls the sales feed through the server; loads each rep's visit logs this month (only when the rep logged something new, else every 10 min) |
| `public/assets/js/field-map.js` | The Field Sales visit map: Leaflet + OpenStreetMap, animated pins, visit detail cards, full-size photo viewer |
| `public/assets/js/engineer-map.js` | The Service Engineers map: one engineer after another, with the jobs closed on their last working day |
| `public/assets/js/analytics.js` | Pace, forecast, rankings, champions, insights |
| `public/assets/js/views.js` | The pages (ten slides + About) |
| `public/assets/js/viz.js`, `ui.js` | Charts, counters, avatars, tooltips |
| `public/assets/js/app.js` | Navigation, slideshow, refresh loop, transitions |
| `public/assets/js/data.js` | The empty data store. It holds no figures: cards say "Waiting for data" until their sheet tab has been read |
| `public/assets/css/app.css` | All styling (dark and light themes) |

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

### Cloudflare Worker (current)

GitHub holds the code; Cloudflare Workers Builds deploys it with `npx wrangler deploy` on every commit.

- `public/` is the website (served as static assets).
- `src/worker.js` handles `/api/sales/feed`, `/api/sales/avatar`, `/api/sales/visits` and `/api/sales/visit-photo`, calling the sales system with the secret key, so the key never reaches browsers. It does on Cloudflare what `server.js` does on a PC.
- `wrangler.jsonc` is the deployment config. Its `"name"` must match the Worker's name in the Cloudflare dashboard.

Setup:

1. Make sure **`.env` is not in the GitHub repository.** Files uploaded through GitHub's website ignore `.gitignore`. If `.env` was ever uploaded, delete it and ask the sales system's developer for a new key.
2. In Cloudflare: **Workers & Pages â†’ the Worker â†’ Settings â†’ Variables and Secrets â†’ Add**
   - `SALES_FEED_API_KEY`, type **Secret**, value = the `msf_â€¦` key
   - `SALES_FEED_BASE_URL` is optional (defaults to `https://sales.129-121-113-128.sslip.io`)
   - Do **not** set `SALES_FEED_CONNECT_IP` here; that is only for the office PC.
3. Commit to GitHub (or **Deployments â†’ Retry**). Check `https://<your-site>/api/sales/feed` shows JSON, then open the dashboard: the chip reads "Sales app live".

The dashboard shows company figures and staff names. Protect the site with **Cloudflare Access** (Zero Trust â†’ Access â†’ Applications â†’ add the site, allow only company email addresses). It's free for small teams.

### Any Node host

On a VPS, Render or Railway, run `npm start` and set the `.env` values there, without `SALES_FEED_CONNECT_IP`. The dashboard shows business figures, so add a login before making it public.
