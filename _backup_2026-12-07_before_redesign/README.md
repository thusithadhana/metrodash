# METROPOLITAN MANAGEMENT INTELLIGENCE (MI)
## Ultra-Modern Executive Glassmorphism Dashboard Web Application

**Deployment Directory:** `D:\dashboard website 13.11.2026`  
**Brand:** Metropolitan Technologies (Pvt) Ltd  
**Developer & Architect:** Thusitha Dhananjaya  
**Design Category:** Next-Generation Executive Translucent Glassmorphism (Default Light Theme)  
**Platform Support:** Any Device (Smartboard TVs, Boardroom 4K Displays, Desktops, Laptops, Tablets, and Mobile Phones)

---

## 🌟 Modern Executive Glassmorphic Architecture

This project is the complete, high-performance web application version of the **Metropolitan Management Intelligence Dashboard**, crafted into a sleek, ultra-modern SaaS executive cockpit (inspired by Linear, Stripe, Apple, and Vercel design systems):

1. **Executive Visual Identity & Canvas Design**:
   - **Default Light Theme**: Crisp, luminous `#F8FAFC` canvas with subtle ambient mesh glow orbs.
   - **Translucent Glass Cards**: Frosted `rgba(255, 255, 255, 0.88)` card surfaces with `backdrop-filter: blur(16px)`, soft `14px` rounded corners, and luminous 1px borders.
   - **Refined Typography**: Modern executive font stack featuring **Outfit** and **Plus Jakarta Sans** with clean letter-spacing and high-contrast callout metrics.
   - **Metropolitan Corporate Gradient Highlights**: Elegant top accents featuring Metropolitan Deep Blue (`#003882`), Electric Cyan (`#00B4D8`), Emerald Success (`#107C41`), and Royal Amethyst (`#744DA9`).

2. **Ultra-Modern Executive Glass Header**:
   - Metropolitan Corporate emblem + glowing live telemetry beacon (`LIVE DATA`).
   - Breadcrumb navigation with active page title highlight.
   - High-contrast digital synchronization clock capsule.
   - Action controls with spring micro-interactions: Manual Sync (`F5`), 10-Slide Matrix (`G`), Audio Haptics (`M`), Dark/Light Mode Toggle (`T`), Fullscreen Kiosk Mode (`F`), Diagnostics (`D`), Admin Settings (`A`), Shortcuts Legend (`?`), and About Developer.

3. **Modern Segmented Pill Slicers**:
   - **Period Slicer**: `MTD November 2026`, `Q3 FY 2026/27`, `YTD Full Year`.
   - **Division Slicer**: `All Metropolitan Divisions`, `CSBM Business Division`, `Copier Engineering`, `Toner & Consumables`.
   - **Region Slicer**: `Islandwide Sri Lanka`, `Western Province / Colombo`, `Central Province / Kandy`, `Southern Province / Galle`.
   - Real-time worksheet connection beacon (`14 Worksheets Connected`) and 60-second auto-cycle indicator.

4. **Executive Live Telemetry Ticker Marquee**:
   - 100% verified commercial operations feed (CSBM Run-Rate, Top Champion Chamara Sampath, AMC Contracts Pipeline, Consumables Toner Revenue, Debt Recovery, and Provincial Market Share).
   - All legacy field service / FSMS job mentions completely eliminated.

5. **Ultra-Modern Executive Floating Dock Navigation**:
   - Frosted glass floating pill dock at the bottom of the cockpit.
   - Smooth 60-second slide advance progress track (`#slideProgressFill`) with Metropolitan blue-cyan gradient fill.
   - Media controls: Previous (`◀`), Play / Pause (`⏸`), Next (`▶`).
   - Segmented page pills with active gradient fill, numeric badges, and smooth scroll into view.
   - Sub-panel navigation dots with spring scale and `PAUSED` status badge.

6. **100% Google Sheets Commercial Data (Zero FSMS / Zero Login Friction)**:
   - Anyone visiting the site instantly sees verified telemetry data with **no login prompts, no popups, and no credentials required**.
   - All FSMS breakdown/field jobs have been completely removed and replaced with verified Google Sheets commercial intelligence (AMC Renewal Pipeline, Field Estimates, Daily Invoicing Run-Rate).

---

## 📊 All 10 Master Dashboard Pages & 28 Sub-Panels Included

| # | Page Name | Panels | Visualizations & Features Included |
|---|---|:---:|---|
| **1** | **Executive Overview** | 3 | Performance Cockpit with Concentric Value Wheels, Invoiced & Toner breakdown, Strategic portfolio share donut, Consumables Sales Velocity, AMC & Estimate Velocity Gauge. |
| **2** | **Financial Performance** | 4 | CSBM Revenue vs. Projection cockpit, Target Velocity Wheel, Revenue Contribution Donut, Target Gap Analysis. |
| **3** | **Department Performance** | 3 | Division value ranking leaderboard, Target Achievement % Leaderboard, Revenue distribution donut. |
| **4** | **Sales & Revenue** | 4 | Printer Consumables Leaderboard, Toner Sales & Units Dispatched, Daily Copier Invoiced, Daily Estimate Invoiced. |
| **5** | **AMC & Estimate Pipeline** | 3 | AMC Pending Contracts by Coordinator, Field Estimates Commercial Pipeline & Recovery, Daily Estimate Generation Output & Weekly Velocity. |
| **6** | **Technician Performance** | 4 | Copier Engineering Turnover Leaderboard, Regional Share Ratio & Area Contribution, Individual Verified Turnover, Technician Estimate Invoiced vs Spare Parts Turnover. |
| **7** | **Coordinator & Team Leader** | 4 | Copier Coordinators Performance, Copier Team Leaders Performance, Follow-Up Calls Target Achievement %, Daily Estimate Generation Status & Weekly Champion. |
| **8** | **Debtors & Outstanding Work** | 3 | CSBM Over-90-Day Debt Exposure & Risk Wheel, AMC Pending Amounts & Recovery, Estimate Pending Exposure & Backlog Clearance. |
| **9** | **Employee Recognition** | 2 | Mobile App Champions (Monthly & Annual) with animated pulsing gold medallions, Turnover and Sales Champions. |
| **10** | **Management Insights** | 2 | Strategic executive alerts across Financial, Commercial Contracts, Risk, and Human Capital with priority levels. |

---

## 🚀 How to Run the Website

### Method 1: Instant Direct Launch (No Web Server Required)
Simply open:
```
D:\dashboard website 13.11.2026\index.html
```
Double-click `index.html` in Windows Explorer or open it in Google Chrome, Microsoft Edge, Safari, or any smart TV browser.

### Method 2: Dashboard server (needed for the Sales Activity page)
Open PowerShell in `D:\dashboard website 13.11.2026`:
```powershell
cd "D:\dashboard website 13.11.2026"
npm start
```
Then visit `http://localhost:3000` (or `http://<this-PC's-IP>:3000` from a TV on the same network).

`server.js` (Node 18+, no packages) serves the site and proxies the **Sales Activity Feed**. The feed's API key lives only in `.env` (see `.env.example`). It is added on the server and never sent to browsers. `.env` is never served and is in `.gitignore`. If the feed server's HTTPS certificate is issued by a private CA (for example a company firewall), save that CA as a PEM file and set `SALES_FEED_CA_FILE` in `.env`.

Opening `index.html` directly still works for every page except Sales Activity, which then shows a "run npm start" message.

---

## ⚡ Motion.dev Physics Animation Engine (https://motion.dev)

- **Official Engine Included**: `assets/js/motion.js` (Standalone, zero build-step bundle).
- **Controller Module**: `assets/js/motion-controller.js` manages:
  - Header, Slicer strip & Floating Dock entrance sequences
  - Staggered spring entrance for KPI Cards (`stiffness: 450, damping: 28`)
  - Leaderboard rows staggered glide (`stiffness: 500, damping: 30`)
  - Radial gauges and concentric wheel spring pop-ups
  - Micro-interactions on buttons, dock tabs, and modal dialogs
  - Smooth 60-second auto-cycle progress bar

---

## 🔒 Security & Data Integrity

- 100% public read-only Google Sheets JSON endpoints.
- No confidential credentials, API keys, or session tokens exposed in client code.
- Zero login requirement for viewers: any executive or viewer accesses the live dashboard seamlessly.
