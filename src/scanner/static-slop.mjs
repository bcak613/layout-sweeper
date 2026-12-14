import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const STATIC_RULES = JSON.parse(
  readFileSync(resolve(HERE, "../../data/static-rules.json"), "utf8"),
);

const DEFAULT_EXTENSIONS = new Set([
  ".tsx",
  ".jsx",
  ".ts",
  ".js",
  ".mjs",
  ".vue",
  ".svelte",
  ".html",
  ".css",
]);

const MARKUP_EXTENSIONS = new Set([".tsx", ".jsx", ".vue", ".svelte", ".html"]);

const IGNORE_DIRS = new Set([
  "node_modules",
  ".next",
  ".nuxt",
  ".svelte-kit",
  "dist",
  "build",
  "coverage",
  ".git",
]);

const TEST_FILE_RE = /\.(?:test|spec|stories)\.[^.]+$/i;
const IGNORE_DIRECTIVE_RE = /layout-sweeper-ignore-next-line(?:\s+([a-z0-9_,-]+))?/i;

const RE_TRANSITION_ALL = /(?<![.\w-])transition-all(?![\w-])|transition\s*:\s*all(?![\w-])/;
const RE_SLOP_EFFECT = /(?<![.\w-])(?:hover:scale-[\w.-]+|animate-bounce)(?![\w-])/;
const RE_PING_OR_DOT_PULSE = /(?:(?<![.\w-])animate-ping(?![\w-])|(?:\bw-(?:1\.5|2|2\.5)\b|\bsize-(?:1\.5|2|2\.5)\b)[^\n>]*(?<![.\w-])animate-pulse(?![\w-]))/;
const RE_LINE_CLAMP = /(?<![.\w-])line-clamp-\d+(?![\w-])/;
const RE_TRUNCATE_IN_CLASS =
  /(?:(?:className|class|class:list|ngClass|cn|clsx|twMerge|cva|classList\.add)\s*[:=(][^\n;]*\btruncate\b|\bclass:truncate(?![\w-])|["'`][^"'`\n]*\b(?:flex|inline-flex|grid|block|inline-block|text-|font-|w-|max-w-|min-w-|px-|py-|p-|m-|gap-|items-|justify-)[^"'`\n]*\btruncate\b|["'`]truncate["'`])/;
const RE_LEADING_NONE = /(?<![.\w-])leading-none(?![\w-])/;
const RE_TINY_FONT = /(?<![.\w-])text-\[(?:8|9|10|11)px\]|(?<![.\w-])text-\[0\.625rem\]/;
const RE_STALE_CALC = /calc\(\s*100d?vh\s*-\s*(?:48|56|64|72|80|96)px\s*\)/;
const RE_BORDER_L_ACCENT =
  /(?<![.\w-])border-l-(primary|secondary|tertiary|success|warning|error|info|emerald|blue|amber|purple|rose|indigo|teal|cyan|orange|sky|fuchsia|red|green|yellow|violet|pink)(?:-\d{2,3})?(?![\w-])/g;
const RE_BOTSPLAINING =
  /(?:\bOops!|\b(?:Click here to|Tap to select|Hover to view|Manage your [a-z]{2,24} effortlessly|Below is a list of|Powered by AI)\b)/i;
const RE_UI_EMOJI = /[\u{1F389}\u{1F680}\u{2728}\u{1F4CA}\u{1F4B0}\u{1F525}\u{1F4A1}\u{2705}\u{274C}]/u;

function stripCommentsPreserveLines(src, ext) {
  let out = src;
  if (ext === ".html" || ext === ".vue" || ext === ".svelte") {
    out = out.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
  }
  return out.replace(/\/\*[\s\S]*?\*\/|(^|[\s{;,])\/\/.*$/gm, (match, prefix = "") => {
    if (match.startsWith("/*")) {
      return match.replace(/[^\n]/g, " ");
    }
    return prefix + " ".repeat(match.length - prefix.length);
  });
}

function parseLineSuppressions(rawLines) {
  const suppressedByLine = new Map();
  for (let i = 0; i < rawLines.length; i += 1) {
    const m = rawLines[i].match(IGNORE_DIRECTIVE_RE);
    if (!m) continue;
    const targetLine = i + 2;
    if (!m[1]) {
      suppressedByLine.set(targetLine, "*");
    } else {
      suppressedByLine.set(
        targetLine,
        new Set(m[1].split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),
      );
    }
  }
  return suppressedByLine;
}

function isRuleSuppressed(suppressedByLine, lineNumber, ruleId) {
  const entry = suppressedByLine.get(lineNumber);
  if (!entry) return false;
  if (entry === "*") return true;
  return entry.has(ruleId.toLowerCase());
}

function makeSnippet(rawLine, maxLen = 110) {
  const trimmed = rawLine.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

export function scanSource(source, filePath = "input.tsx", options = {}) {
  const ignoredRules = new Set((options.ignoreRules ?? []).map((r) => r.toLowerCase()));
  const ext = extname(filePath).toLowerCase();
  const isMarkup = MARKUP_EXTENSIONS.has(ext);
  const rawLines = source.split(/\r?\n/);
  const suppressedByLine = parseLineSuppressions(rawLines);
  const stripped = stripCommentsPreserveLines(source, ext);
  const cleanLines = stripped.split(/\r?\n/);

  const ruleMap = new Map(STATIC_RULES.map((r) => [r.id, r]));
  const findings = [];
  const accentColors = new Map();

  const pushFinding = (ruleId, lineNumber, snippetLine) => {
    if (ignoredRules.has(ruleId) || isRuleSuppressed(suppressedByLine, lineNumber, ruleId)) return;
    const meta = ruleMap.get(ruleId);
    findings.push({
      file: filePath,
      line: lineNumber,
      rule: ruleId,
      severity: meta.severity,
      category: meta.category,
      message: meta.message,
      fix: meta.fix,
      snippet: makeSnippet(snippetLine),
    });
  };

  let inRegexDef = false;
  for (let i = 0; i < cleanLines.length; i += 1) {
    const lineNum = i + 1;
    const line = cleanLines[i];
    if (!line.trim()) {
      inRegexDef = false;
      continue;
    }
    const rawLine = rawLines[i] ?? line;

    // Mask RegExp definitions in JS/TS source so scanner patterns don't self-flag.
    if (!isMarkup && /^\s*(?:const|let|var)\s+RE_[A-Z0-9_]+\s*=/.test(line)) {
      inRegexDef = !/;\s*$/.test(line);
      continue;
    }
    if (inRegexDef) {
      if (/;\s*$/.test(line)) inRegexDef = false;
      continue;
    }

    if (RE_TRANSITION_ALL.test(line)) pushFinding("motion-transition-all", lineNum, rawLine);
    if (RE_SLOP_EFFECT.test(line)) pushFinding("motion-slop-effect", lineNum, rawLine);
    if (RE_PING_OR_DOT_PULSE.test(line)) pushFinding("motion-static-pulse", lineNum, rawLine);
    if (RE_LINE_CLAMP.test(line) || RE_TRUNCATE_IN_CLASS.test(line)) {
      pushFinding("text-cut-hazard", lineNum, rawLine);
    }
    if (RE_LEADING_NONE.test(line)) pushFinding("typography-leading-none", lineNum, rawLine);
    if (RE_TINY_FONT.test(line)) pushFinding("typography-tiny-font", lineNum, rawLine);
    if (RE_STALE_CALC.test(line)) pushFinding("viewport-stale-calc", lineNum, rawLine);

    for (const m of line.matchAll(RE_BORDER_L_ACCENT)) {
      const color = m[1];
      if (!accentColors.has(color)) accentColors.set(color, lineNum);
    }

    if (isMarkup) {
      if (RE_BOTSPLAINING.test(line)) pushFinding("copy-botsplaining", lineNum, rawLine);
      if (RE_UI_EMOJI.test(line)) pushFinding("copy-ui-emoji", lineNum, rawLine);
    }
  }

  if (accentColors.size >= 3) {
    const firstLine = Math.min(...accentColors.values());
    const colorsList = [...accentColors.keys()].join(", ");
    const meta = ruleMap.get("rainbow-border-cluster");
    if (
      !ignoredRules.has("rainbow-border-cluster") &&
      !isRuleSuppressed(suppressedByLine, firstLine, "rainbow-border-cluster")
    ) {
      findings.push({
        file: filePath,
        line: firstLine,
        rule: "rainbow-border-cluster",
        severity: meta.severity,
        category: meta.category,
        message: `${meta.message} Found: ${colorsList}.`,
        fix: meta.fix,
        snippet: makeSnippet(rawLines[firstLine - 1] ?? ""),
      });
    }
  }

  return findings;
}

function walkFiles(targetPath, options, out) {
  const st = statSync(targetPath);
  if (st.isFile()) {
    const ext = extname(targetPath).toLowerCase();
    if (!DEFAULT_EXTENSIONS.has(ext)) return;
    if (!options.includeTests && TEST_FILE_RE.test(targetPath)) return;
    out.push(targetPath);
    return;
  }
  if (!st.isDirectory()) return;

  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      if (!options.includeTests && entry.name === "__tests__") continue;
      walkFiles(resolve(targetPath, entry.name), options, out);
    } else if (entry.isFile()) {
      const full = resolve(targetPath, entry.name);
      const ext = extname(entry.name).toLowerCase();
      if (!DEFAULT_EXTENSIONS.has(ext)) continue;
      if (!options.includeTests && TEST_FILE_RE.test(entry.name)) continue;
      out.push(full);
    }
  }
}

export function scanPaths(targets, options = {}) {
  const cwd = options.cwd ?? process.cwd();
  const files = [];
  for (const t of targets) {
    walkFiles(resolve(cwd, t), options, files);
  }
  files.sort();

  const findings = [];
  for (const absPath of files) {
    const relPath = relative(cwd, absPath).replaceAll("\\", "/");
    const content = readFileSync(absPath, "utf8");
    findings.push(...scanSource(content, relPath, options));
  }

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;

  return {
    scannedFiles: files.length,
    errors,
    warnings,
    findings,
  };
}

export function formatScanReport(report) {
  if (report.findings.length === 0) {
    return `OK: scanned ${report.scannedFiles} file(s), 0 UI slop findings.`;
  }
  const lines = report.findings.map(
    (f) => `${f.file}:${f.line} [${f.severity}] ${f.rule}: ${f.message}\n  -> ${f.snippet}`,
  );
  lines.push(
    "",
    `Summary: ${report.scannedFiles} file(s) scanned, ${report.errors} error(s), ${report.warnings} warning(s).`,
  );
  return lines.join("\n");
}

export function formatScanSarif(report, version = "0.2.0") {
  const sarif = {
    $schema: "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/main/sarif-2.1/schema/sarif-schema-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "layout-sweeper",
            informationUri: "https://github.com/bcak613/layout-sweeper",
            version,
            rules: STATIC_RULES.map((r) => ({
              id: r.id,
              shortDescription: { text: r.message },
              help: { text: r.fix },
              defaultConfiguration: { level: r.severity === "error" ? "error" : "warning" },
              properties: { category: r.category },
            })),
          },
        },
        results: report.findings.map((f) => ({
          ruleId: f.rule,
          level: f.severity === "error" ? "error" : "warning",
          message: { text: `${f.message} Fix: ${f.fix}` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file.replaceAll("\\", "/") },
                region: { startLine: f.line },
              },
            },
          ],
        })),
      },
    ],
  };
  return JSON.stringify(sarif, null, 2);
}
