# layout-sweeper

[![CI](https://github.com/bcak613/layout-sweeper/actions/workflows/ci.yml/badge.svg)](https://github.com/bcak613/layout-sweeper/actions/workflows/ci.yml)

Zero-dependency **UI archetype selector**, **static slop scanner**, and **multi-viewport DOM layout sweeper** for web applications and AI coding agents.

AI coding assistants routinely generate visually bloated "UI slop": nested bordered cards, rainbow-bordered KPI strips, three stacked tab rows, overflowing phone toolbars, silently clipped names, fake instructional prose, and hardcoded viewport math that shatters at 115% text scaling. `layout-sweeper` turns layout discipline into deterministic CLI and DOM gates.

**[Try the Live Interactive Playground →](https://bcak613.github.io/layout-sweeper/)**

![layout-sweeper interactive playground catching 7 DOM slop errors](docs/preview.png)

| Module | What it does | Entrypoint |
|---|---|---|
| **Archetype Selector** (`resolve`) | Maps a route or user job onto 13 UI archetypes, 9 structural templates (`P01`–`P08`, `EX`), 17 signal-driven micro-rules, IA budgets, and an overlay ladder. | `layout-sweeper resolve` |
| **Static Slop Scanner** (`scan`) | Zero-dependency linter catching 10 source-level motion, typography, viewport, rainbow-KPI, and botsplaining hazards across TSX/JSX/HTML/Vue/Svelte/CSS. | `layout-sweeper scan` |
| **DOM Layout Sweeper** (`sweep`) | Injects a standalone browser script across 6 viewports (`390`–`1920px`) × 2 font scales (`100%`, `115%`) via native Node 22 Chrome/Edge CDP and enforces 22 geometric & IA rules. | `layout-sweeper sweep` |
| **Agent Skill Generator** (`init-skill`) | Exports `SKILL.md` or `AGENTS.md` instructions for Codex CLI, Claude Code, Cursor, and Antigravity. | `layout-sweeper init-skill` |
| **Framework Presets** (`preset`) | Auto-detects Next.js App Router and Vite React routes and configures `scan --preset` / `sweep --preset`. | `layout-sweeper preset` |

---

## Requirements

- **Node.js >= 20** for `resolve`, `scan`, `archetypes`, `rules`, and `init-skill`.
- **Node.js >= 22** (native `WebSocket`) + Chrome, Chromium, or Edge for headless CDP `sweep` (or run `src/sweeper/browser-sweep.js` directly in any browser console / Playwright page).
- **Zero runtime or dev dependencies.**

---

## Quickstart

```bash
# 1. Lock an anti-slop UI contract before coding a screen
npx github:bcak613/layout-sweeper resolve --route /reports/revenue

# 2. Scan frontend source files for static slop & typography hazards
npx github:bcak613/layout-sweeper scan src/

# 3. Sweep live rendered routes across 6 widths x 2 font scales in headless Chrome/Edge
npx github:bcak613/layout-sweeper sweep http://127.0.0.1:3000 --routes /,/reports/revenue,/settings

# 4. Generate AI agent workflow rules
npx github:bcak613/layout-sweeper init-skill --format agents --out AGENTS.md

# 5. Auto-detect Next.js App Router or Vite routes and run preset scan/sweep
npx github:bcak613/layout-sweeper preset auto
npx github:bcak613/layout-sweeper scan --preset nextjs
```

---

## 1. Archetype Selector (`resolve`)

Every screen is classified along **5 orthogonal signals**:

1. `purpose` — 13 UI archetypes (accepts slug or short code):
   - `pos-touch` (`A1a`) → `P06` High-Frequency Touch / Counter Workspace
   - `form-wizard` (`A1b`) → `P05` Transactional Form & Wizard
   - `bulk-sheet` (`A2`) → `P02` Bulk Data-Entry Grid / Spreadsheet
   - `role-hub` (`A3a`) → `P01` Role Home / Shift Entry Hub
   - `live-ops` (`A3b`) → `P01` Live Operations & Dispatch Board
   - `periodic-report` (`A4`) → `P07` Periodic Financial / Ledger Report
   - `deep-analytics` (`A5`) → `P07` Exploratory Analytics & Slice Drill-Down
   - `scenario-planner` (`A6`) → `P06` Forecasting & Solver Scenario Planner
   - `record-settings` (`A7`) → `P03` Record Lookup & Configuration
   - `diff-approval` (`A8`) → `P03` Reconciliation & Exception Approval
   - `canvas-map` (`EX-Map`) → `EX` Full-Bleed Map & Spatial Canvas
   - `ai-chat` (`EX-AI`) → `EX` Conversational AI & Cited Knowledge Thread
   - `kiosk-print` (`EX-Display`) → `EX` TV / Kiosk / Exact-Paper Print Studio
2. `dataSource`: `realtime` | `transactional` | `etl_datamart` | `solver` | `static_config`
3. `volumeCadence`: `high_freq_touch` | `bulk_sheet` | `standard` | `low_freq_config`
4. `devicePosture`: `responsive_single` | `dual_view_adaptive` | `pos_touch`
5. `writeRisk`: `read_only` | `reversible_draft` | `irreversible_commit`

```bash
npx github:bcak613/layout-sweeper resolve --purpose live-ops --data-source realtime --risk reversible_draft
npx github:bcak613/layout-sweeper resolve --purpose A4 --json
```

Resolving emits:
- **Template Structure (`P01`–`P08`, `EX`)**: required section sequence, desktop vs mobile behavior, CTA budget, and click budget.
- **Active Micro-Rules (`MR-01`–`MR-17`)**: e.g., `MR-02` forbids manual Refresh buttons on batch ETL reports; `MR-05` requires horizontal grids with mousewheel lock on number inputs; `MR-09` requires double-submit locking and persistent inline 4xx errors.
- **Overlay Ladder (`OV-01`–`OV-05`)**: `L0 Inline` → `L1 Modal / BottomSheet` → `L2 Side Drawer` → `L3 Master-Detail` → `L4 Route` (forbidding stacked modal-on-modal).
- **Copy & Chrome Anti-Slop Checklist (`U1`–`U16`, `U20`)**.

---

## 2. Static UI Slop Scanner (`scan`)

Scans `.tsx`, `.jsx`, `.ts`, `.js`, `.mjs`, `.vue`, `.svelte`, `.html`, `.css` with line-accurate reporting, SARIF 2.1.0 export (`--sarif` / `--format sarif` for GitHub Code Scanning), and inline suppression (`// layout-sweeper-ignore-next-line [rule-id]` or `<!-- layout-sweeper-ignore-next-line -->` in HTML/Vue/Svelte):

| Rule ID | Severity | Catches |
|---|---|---|
| `motion-transition-all` | error | `transition-all` or CSS `transition: all` |
| `motion-slop-effect` | warning | `hover:scale-*` and `animate-bounce` on interactive chrome |
| `motion-static-pulse` | warning | `animate-ping` or tiny pulsing status dots (`w-2 ... animate-pulse`) |
| `text-cut-hazard` | error | Silent truncation (`truncate`, `line-clamp-*`) in class attributes |
| `typography-leading-none` | warning | `leading-none` clipping descenders and accented glyphs |
| `typography-tiny-font` | warning | Sub-12px micro-text (`text-[8..11px]`, `text-[0.625rem]`) |
| `viewport-stale-calc` | error | `calc(100dvh - 56px)` breaking under 115%+ user font scale |
| `rainbow-border-cluster` | error | `>= 3` distinct colored `border-l-*` utilities in a file |
| `copy-botsplaining` | warning | Filler UI copy (`Oops!`, `Click here to...`, `Manage your ... effortlessly`) |
| `copy-ui-emoji` | warning | Decorative emojis embedded in markup (`🎉`, `🚀`, `📊`, etc.) |

---

## 3. Multi-Viewport DOM Sweeper (`sweep` & `browser-sweep.js`)

Sweeps `[390, 768, 1024, 1280, 1440, 1920]`px across `[1, 1.15]` root font scales and checks **22 deterministic geometry & IA rules**:

- **Overflow & Clipping**: `h-scroll`, `text-cut`, `broken-word`, `select-text-cut`, `input-placeholder-cut`, `header-overflow`
- **Mobile Density (<=500px / <=430px)**: `squeezed-text`, `pill-multiline`, `orphan-grid-slot`, `phone-toolbar-orphan-wrap`, `phone-card-action-crowding`, `phone-floating-right-row`
- **Desktop IA & Tables (>=768px / >=1024px)**: `title-twice`, `table-cell-squeezed`, `chrome-above-fold`, `stacked-tab-tiers`, `rainbow-border-cards`, `card-in-card`, `kpi-row-misaligned`, `kpi-orphan-wrap`
- **Data Integrity & Shell Spacing**: `empty-shell`, `top-gap`

### Anti-False-Green Guarantees

1. **Foreground `rAF` probe (`hidden-tab`)**: refuses to report pass if the browser tab is backgrounded or `requestAnimationFrame` stalls.
2. **Real `window.matchMedia(...)` breakpoints**: evaluates rules using the viewport's CSS media matcher rather than rounded `innerWidth`.
3. **No `empty-shell` bypasses**: fails by default when sweeping loading skeletons, error banners, or 0-row placeholder shells (`--allow-empty-shell` opts out when specifically testing empty states).
4. **Accurate `<input>` content-box measurement**: computes width from `getBoundingClientRect()` minus border and padding to avoid the Chrome 158+ `input.clientWidth` padding double-subtraction bug.
5. **115% accessibility font scaling**: sweeps every width at both `100%` and `115%` root font size.

### Browser Console / Playwright Usage

Paste `src/sweeper/browser-sweep.js` into DevTools Console or use the zero-dependency `layout-sweeper/playwright` helper:

```js
// DevTools console on an open page:
await window.layoutSweep({
  routes: ["/", "/reports/revenue"],
  widths: [390, 768, 1024, 1280, 1440, 1920],
  scales: [1, 1.15],
});

// Playwright test helper (cycles 6 viewports x 2 font scales automatically):
import { sweepPlaywrightPage } from "layout-sweeper/playwright";
const { errors } = await sweepPlaywrightPage(page, "/reports/revenue");
expect(errors).toEqual([]);
```

---

## Programmatic API

Install directly from GitHub:

```bash
npm install github:bcak613/layout-sweeper
```

```js
import {
  resolveContract,
  resolvePresetConfig,
  scanPaths,
  runSweepInBrowser,
} from "layout-sweeper";

const preset = resolvePresetConfig("nextjs");
const contract = resolveContract({ route: "/analytics/cohorts" });
const scan = scanPaths(preset.scanPaths);
const sweep = await runSweepInBrowser({
  baseUrl: preset.baseUrl,
  routes: preset.routes,
});
```

---

## Verification & Litmus Suite

Every one of the 22 DOM rules has an isolated failing fixture and skip-rule litmus proof in [fixtures/litmus.html](fixtures/litmus.html):

```bash
# Unit, CLI, scanner, and clean-room IP tests (Node >= 20)
npm test

# Headless Chrome/Edge litmus verification + live HTTP CDP sweep test (Node >= 22)
npm run test:browser

# Full suite + static self-scan
npm run test:all && npm run scan:self
```

---

## License

MIT © 2026 Bao-Cuong Diep
