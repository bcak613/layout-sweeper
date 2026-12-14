#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  formatContractMarkdown,
  listArchetypes,
  listCopySlopRules,
  resolveContract,
} from "../src/archetype/resolver.mjs";
import {
  formatScanReport,
  formatScanSarif,
  scanPaths,
  STATIC_RULES,
} from "../src/scanner/static-slop.mjs";
import { renderAgentsSnippet, renderSkillMarkdown } from "../src/skill/templates.mjs";
import { formatSweepReport, runSweepInBrowser } from "../src/sweeper/cdp-runner.mjs";
import { resolvePresetConfig } from "../src/presets/index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = JSON.parse(readFileSync(resolve(HERE, "../package.json"), "utf8"));
const BROWSER_SWEEP_PATH = resolve(HERE, "../src/sweeper/browser-sweep.js");

function printHelp() {
  console.log(`layout-sweeper v${PKG.version} — Anti-slop UI archetype selector, static scanner & DOM sweeper

Usage:
  layout-sweeper <command> [options]

Commands:
  resolve        Resolve archetype contract, template & micro-rules for a route or job
  archetypes     List all 13 UI archetypes and default templates
  rules          List DOM sweeper, static scan, and copy anti-slop rules
  scan <paths>   Scan TSX/JSX/HTML/Vue/Svelte/CSS/JS files for UI slop & layout hazards
  sweep <url>    Run multi-viewport x text-scale DOM sweep in headless Chrome/Edge via CDP
  preset [name]  Detect Next.js App Router or Vite React routes and print scan/sweep presets
  init-skill     Generate SKILL.md or AGENTS.md anti-slop instructions for AI coding agents

Options (resolve):
  --purpose <slug|code>     e.g. live-ops, periodic-report, A3b, EX-Map
  --route <path>            Infer archetype from URL path (e.g. /reports/revenue)
  --data-source <val>       realtime | transactional | etl_datamart | solver | static_config
  --cadence <val>           high_freq_touch | bulk_sheet | standard | low_freq_config
  --posture <val>           responsive_single | dual_view_adaptive | pos_touch
  --risk <val>              read_only | reversible_draft | irreversible_commit
  --template <id>           P01..P08 | EX
  --json                    Output JSON instead of Markdown

Options (scan):
  --preset <name>           nextjs | vite | auto (uses preset scan paths when omitted)
  --dir <path>              Target project directory for --preset (default: cwd)
  --fail-on <level>         error | warning | none (default: warning)
  --format <fmt>            text | json | sarif (default: text)
  --sarif                   Shorthand for --format sarif
  --include-tests           Include *.test.* / *.spec.* / *.stories.* files
  --ignore <r1,r2>          Comma-separated rule IDs to ignore
  --json                    Shorthand for --format json

Options (sweep):
  --preset <name>           nextjs | vite | auto (populates default URL & discovered routes)
  --dir <path>              Target project directory for --preset (default: cwd)
  --routes <r1,r2>          Comma-separated routes relative to <url>
  --widths <w1,w2,...>      Default: 390,768,1024,1280,1440,1920
  --scales <s1,s2>          Default: 1,1.15
  --skip <r1,r2>            Comma-separated DOM rules to skip
  --only <r1,r2>            Comma-separated DOM rules to run exclusively
  --canvas-routes <p1,p2>   Routes exempted from top-gap and chrome-above-fold
  --allow-empty-shell       Allow sweeping empty/loading/0-row states
  --browser <path>          Path to Chrome/Chromium/Edge binary
  --cdp <ws-url>            Attach to existing CDP WebSocket endpoint
  --timeout <ms>            Per-page timeout in ms (default: 25000)
  --json                    Output JSON report

Options (preset):
  [nextjs|vite|auto]        Framework preset (default: auto)
  --dir <path>              Target project directory (default: cwd)
  --url <base-url>          Override default dev server base URL
  --json                    Output JSON configuration

Options (init-skill):
  --format <skill|agents>   Output SKILL.md (default) or AGENTS.md snippet
  --out <file>              Write to file instead of stdout

Global:
  -h, --help                Show help
  -v, --version             Show version`);
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      flags.help = true;
    } else if (arg === "-v" || arg === "--version") {
      flags.version = true;
    } else if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("-")) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function splitCsv(val) {
  if (!val || val === true) return [];
  return String(val)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function readSweeperRules() {
  const src = readFileSync(BROWSER_SWEEP_PATH, "utf8");
  const m = src.match(/const RULES = \[([\s\S]*?)\];/);
  if (!m) return [];
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  if (flags.version) {
    console.log(PKG.version);
    return;
  }
  if (flags.help || positionals.length === 0) {
    printHelp();
    process.exitCode = flags.help || positionals.length === 0 ? 0 : 0;
    return;
  }

  const [cmd, ...rest] = positionals;

  if (cmd === "archetypes") {
    const list = listArchetypes();
    if (flags.json) {
      console.log(JSON.stringify(list, null, 2));
      return;
    }
    console.log("ID                 | Code       | Template | Surface Mix               | Name");
    console.log("-".repeat(92));
    for (const a of list) {
      console.log(
        `${a.id.padEnd(18)} | ${a.code.padEnd(10)} | ${a.defaultTemplate.padEnd(8)} | ${a.surfaceMix.padEnd(25)} | ${a.name}`,
      );
    }
    return;
  }

  if (cmd === "rules") {
    const category = String(flags.category || "all").toLowerCase();
    const domRules = readSweeperRules();
    const staticRules = STATIC_RULES;
    const copyRules = listCopySlopRules();
    const payload = {
      ...(category === "all" || category === "dom" ? { dom: domRules } : {}),
      ...(category === "all" || category === "static" ? { static: staticRules } : {}),
      ...(category === "all" || category === "copy" ? { copy: copyRules } : {}),
    };
    if (flags.json) {
      console.log(JSON.stringify(payload, null, 2));
      return;
    }
    if (payload.dom) {
      console.log(`DOM Sweeper Rules (${payload.dom.length}):`);
      console.log(`  ${payload.dom.join(", ")}\n`);
    }
    if (payload.static) {
      console.log(`Static Scanner Rules (${payload.static.length}):`);
      for (const r of payload.static) console.log(`  [${r.severity}] ${r.id}: ${r.message}`);
      console.log("");
    }
    if (payload.copy) {
      console.log(`Copy & Chrome Anti-Slop Rules (${payload.copy.length}):`);
      for (const r of payload.copy) console.log(`  ${r.id} (${r.category}): ${r.name} — ${r.smell}`);
    }
    return;
  }

  if (cmd === "resolve") {
    const result = resolveContract({
      purpose: flags.purpose === true ? undefined : flags.purpose,
      route: flags.route === true ? rest[0] : flags.route ?? rest[0],
      dataSource: flags["data-source"] === true ? undefined : flags["data-source"],
      volumeCadence: (flags.cadence ?? flags["volume-cadence"]) === true ? undefined : flags.cadence ?? flags["volume-cadence"],
      devicePosture: (flags.posture ?? flags["device-posture"]) === true ? undefined : flags.posture ?? flags["device-posture"],
      writeRisk: (flags.risk ?? flags["write-risk"]) === true ? undefined : flags.risk ?? flags["write-risk"],
      template: flags.template === true ? undefined : flags.template,
    });
    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatContractMarkdown(result));
    }
    return;
  }

  if (cmd === "preset") {
    const presetArg = rest[0] || (flags.preset === true ? "auto" : flags.preset) || "auto";
    const config = resolvePresetConfig(presetArg, {
      cwd: flags.dir && flags.dir !== true ? resolve(process.cwd(), String(flags.dir)) : process.cwd(),
      baseUrl: flags.url && flags.url !== true ? String(flags.url) : undefined,
    });
    if (flags.json) {
      console.log(JSON.stringify(config, null, 2));
      return;
    }
    console.log(`Preset: ${config.name} (${config.preset})`);
    console.log(`Base URL: ${config.baseUrl}`);
    console.log(`Scan paths: ${config.scanPaths.join(", ")}`);
    console.log(`Static routes (${config.routes.length}): ${config.routes.join(", ")}`);
    if (config.dynamicRoutes.length > 0) {
      console.log(`Dynamic routes (${config.dynamicRoutes.length}): ${config.dynamicRoutes.join(", ")}`);
    }
    console.log("");
    console.log("Recommended commands:");
    console.log(`  ${config.recommendedCommands.scan}`);
    console.log(`  ${config.recommendedCommands.sweep}`);
    return;
  }

  if (cmd === "scan") {
    const cwd = flags.dir && flags.dir !== true ? resolve(process.cwd(), String(flags.dir)) : process.cwd();
    let targets = rest;
    if (flags.preset) {
      const presetCfg = resolvePresetConfig(flags.preset === true ? "auto" : flags.preset, { cwd });
      if (targets.length === 0) targets = presetCfg.scanPaths;
    } else if (targets.length === 0) {
      targets = ["."];
    }
    const failOn = String(flags["fail-on"] || "warning").toLowerCase();
    if (!["error", "warning", "none"].includes(failOn)) {
      console.error(`Invalid --fail-on "${failOn}". Expected error | warning | none.`);
      process.exitCode = 2;
      return;
    }
    const format = flags.sarif
      ? "sarif"
      : flags.json
        ? "json"
        : String(flags.format || "text").toLowerCase();
    if (!["text", "json", "sarif"].includes(format)) {
      console.error(`Invalid --format "${format}". Expected text | json | sarif.`);
      process.exitCode = 2;
      return;
    }
    const report = scanPaths(targets, {
      cwd,
      includeTests: Boolean(flags["include-tests"]),
      ignoreRules: splitCsv(flags.ignore),
    });
    if (format === "sarif") {
      console.log(formatScanSarif(report, PKG.version));
    } else if (format === "json") {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatScanReport(report));
    }
    const shouldFail =
      (failOn === "warning" && report.findings.length > 0) ||
      (failOn === "error" && report.errors > 0);
    if (shouldFail) process.exitCode = 1;
    return;
  }

  if (cmd === "sweep") {
    const cwd = flags.dir && flags.dir !== true ? resolve(process.cwd(), String(flags.dir)) : process.cwd();
    const presetCfg = flags.preset
      ? resolvePresetConfig(flags.preset === true ? "auto" : flags.preset, { cwd })
      : null;
    const url = rest[0] || (flags.url && flags.url !== true ? flags.url : null) || presetCfg?.baseUrl;
    if (!url || url === true) {
      console.error("Missing target URL. Example: layout-sweeper sweep http://localhost:3000 --routes /,/reports");
      process.exitCode = 2;
      return;
    }
    const widths = flags.widths ? splitCsv(flags.widths).map(Number) : undefined;
    const scales = flags.scales ? splitCsv(flags.scales).map(Number) : undefined;
    if (widths?.some((w) => !Number.isFinite(w) || w <= 0)) {
      console.error("Invalid --widths values.");
      process.exitCode = 2;
      return;
    }
    if (scales?.some((s) => !Number.isFinite(s) || s <= 0)) {
      console.error("Invalid --scales values.");
      process.exitCode = 2;
      return;
    }
    const routes = flags.routes ? splitCsv(flags.routes) : presetCfg?.routes;
    const result = await runSweepInBrowser({
      baseUrl: url,
      routes,
      widths,
      scales,
      skipRules: splitCsv(flags.skip),
      onlyRules: splitCsv(flags.only),
      canvasRoutes: splitCsv(flags["canvas-routes"]),
      allowEmptyShell: Boolean(flags["allow-empty-shell"]),
      browserPath: flags.browser === true ? undefined : flags.browser,
      cdpUrl: flags.cdp === true ? undefined : flags.cdp,
      timeoutMs: flags.timeout ? Number(flags.timeout) : undefined,
    });
    if (flags.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(formatSweepReport(result));
    }
    if (result.errors.length > 0) process.exitCode = 1;
    return;
  }

  if (cmd === "init-skill") {
    const fmt = String(flags.format || "skill").toLowerCase();
    if (fmt !== "skill" && fmt !== "agents") {
      console.error(`Unknown --format "${fmt}". Expected skill | agents.`);
      process.exitCode = 2;
      return;
    }
    const output = fmt === "agents" ? renderAgentsSnippet() : renderSkillMarkdown();
    if (flags.out && flags.out !== true) {
      const target = resolve(process.cwd(), String(flags.out));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, output, "utf8");
      console.log(`Wrote ${fmt} instructions to ${target}`);
    } else {
      console.log(output);
    }
    return;
  }

  console.error(`Unknown command "${cmd}". Run "layout-sweeper --help" for usage.`);
  process.exitCode = 2;
}

main().catch((err) => {
  console.error(err?.message ?? String(err));
  process.exitCode = /Invalid|Unknown|Missing|requires/i.test(err?.message ?? "") ? 2 : 1;
});
