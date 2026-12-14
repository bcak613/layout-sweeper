# Changelog

## 0.3.0 - 2026-12-14

- **Framework Presets (`layout-sweeper preset` & `layout-sweeper/presets`):** Auto-detect Next.js App Router (`src/app`, `app`) and Vite React/SPA projects (`src/pages`, `src/routes`), discover static and dynamic routes, map each route to its UI archetype, and integrate `--preset nextjs|vite|auto` into `scan` and `sweep` (#1).

## 0.2.0 - 2026-12-14

- **Interactive Browser Playground (GitHub Pages):** Live zero-dependency demo for the 22-rule DOM sweeper, 5-axis archetype selector, and static UI slop scanner (`docs/`), verified across 6 viewports × 2 font scales via dogfood CDP sweep.
- **SARIF 2.1.0 Output (`scan --sarif`):** Emit GitHub Code Scanning SARIF reports directly from the zero-dependency static scanner (#2).
- **Vue & Svelte SFC Support:** Strip HTML `<!-- ... -->` comments and support `:class` / `class:truncate` bindings in `.vue` and `.svelte` templates (#3).
- **Playwright Helper (`layout-sweeper/playwright`):** Added `sweepPlaywrightPage(page, route, options)` to cycle viewports and 115% font scaling directly inside existing Playwright suites without launching a separate browser (#4).

## 0.1.0 - 2026-12-14

Initial release:
- Deterministic 13-archetype UI contract selector (`resolve`) with 5-axis signal matching, 17 micro-rules (`MR-01`..`MR-17`), 5-tier overlay ladder (`OV-01`..`OV-05`), IA budgets, and 17 copy/chrome anti-slop rules (`U1`..`U16`, `U20`).
- Zero-dependency static UI slop & hazard scanner (`scan`) for TSX/JSX/HTML/Vue/Svelte/CSS/JS.
- Zero-dependency 22-rule DOM layout sweeper (`browser-sweep.js`) across 6 viewports (`390`, `768`, `1024`, `1280`, `1440`, `1920`) and 2 root font scales (`100%`, `115%`).
- Zero-dependency Node 22 WebSocket CDP headless Chrome/Edge runner (`sweep`).
- AI coding agent skill and rule generator (`init-skill`).
- Full litmus fixture verification suite (`fixtures/litmus.html`).
