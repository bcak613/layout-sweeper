import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(HERE, "../../data");

const ARCH_DATA = JSON.parse(readFileSync(resolve(DATA_DIR, "archetypes.json"), "utf8"));
const TEMPLATE_DATA = JSON.parse(readFileSync(resolve(DATA_DIR, "templates.json"), "utf8"));

const VALID_WHEN_KEYS = new Set([
  "always",
  "purpose",
  "notPurpose",
  "dataSource",
  "volumeCadence",
  "devicePosture",
  "writeRisk",
]);

const COMPILED_HINTS = ARCH_DATA.routeHints.map((hint) => ({
  ...hint,
  matcher: new RegExp(hint.regex, "i"),
}));

const CODE_TO_SLUG = new Map(
  Object.values(ARCH_DATA.archetypes).map((arch) => [arch.code.toLowerCase(), arch.id]),
);

export function listArchetypes() {
  return Object.values(ARCH_DATA.archetypes);
}

export function listTemplates() {
  return Object.values(TEMPLATE_DATA.templates);
}

export function listCopySlopRules() {
  return ARCH_DATA.copySlopRules;
}

export function getPreserveExceptions() {
  return ARCH_DATA.preserveExceptions;
}

export function normalizePurpose(raw) {
  const key = String(raw ?? "").trim().toLowerCase();
  if (!key) {
    throw new Error("Missing purpose value.");
  }
  if (ARCH_DATA.archetypes[key]) {
    return key;
  }
  const byCode = CODE_TO_SLUG.get(key);
  if (byCode) {
    return byCode;
  }
  const choices = Object.values(ARCH_DATA.archetypes)
    .map((a) => `${a.id} (${a.code})`)
    .join(", ");
  throw new Error(`Unknown purpose "${raw}". Valid purposes: ${choices}`);
}

export function validateSignal(axis, raw) {
  const def = ARCH_DATA.signals[axis];
  if (!def) {
    throw new Error(`Unknown signal axis "${axis}".`);
  }
  const needle = String(raw ?? "").trim().toLowerCase();
  const match = def.values.find((v) => v.toLowerCase() === needle);
  if (!match) {
    throw new Error(`Invalid ${axis} "${raw}". Valid values: ${def.values.join(", ")}`);
  }
  return match;
}

export function normalizeTemplate(raw) {
  const key = String(raw ?? "").trim().toUpperCase();
  if (!TEMPLATE_DATA.templates[key]) {
    throw new Error(
      `Unknown template "${raw}". Valid templates: ${Object.keys(TEMPLATE_DATA.templates).join(", ")}`,
    );
  }
  return key;
}

export function normalizeRoute(rawRoute) {
  let clean = String(rawRoute ?? "").trim().split(/[?#]/, 1)[0].replaceAll("\\", "/");
  if (!clean) return "/";
  clean = clean.replace(/\/{2,}/g, "/");
  if (!clean.startsWith("/")) clean = `/${clean}`;
  if (clean.length > 1) clean = clean.replace(/\/+$/, "") || "/";
  return clean;
}

export function inferFromRoute(rawRoute) {
  const route = normalizeRoute(rawRoute);
  for (const hint of COMPILED_HINTS) {
    if (hint.matcher.test(route)) {
      const isDetail = /\/(?:\[[^\]]+\]|:[^/]+|\d+)$/.test(route);
      return {
        route,
        purpose: hint.purpose,
        suggestedTemplate: isDetail && ARCH_DATA.archetypes[hint.purpose].compatibleTemplates.includes("P04")
          ? "P04"
          : null,
        confidence: "pattern",
        reason: `Matched route pattern ${hint.regex}`,
      };
    }
  }
  if (/\/(?:\[[^\]]+\]|:[^/]+)$/.test(route)) {
    return {
      route,
      purpose: "record-settings",
      suggestedTemplate: "P04",
      confidence: "fallback-detail",
      reason: "Dynamic ID segment detected -> Record Detail (P04)",
    };
  }
  return {
    route,
    purpose: "record-settings",
    suggestedTemplate: "P02",
    confidence: "fallback",
    reason: "Default directory / lookup fallback",
  };
}

function matchesMicroRule(when, purposeId, signals) {
  for (const key of Object.keys(when)) {
    if (!VALID_WHEN_KEYS.has(key)) {
      throw new Error(`Invalid microRule.when key "${key}"`);
    }
  }
  if (when.always) return true;
  if (Object.keys(when).length === 0) return false;
  if (when.purpose && !when.purpose.includes(purposeId)) return false;
  if (when.notPurpose && when.notPurpose.includes(purposeId)) return false;
  for (const axis of ["dataSource", "volumeCadence", "devicePosture", "writeRisk"]) {
    if (when[axis] && !when[axis].includes(signals[axis])) return false;
  }
  return true;
}

export function resolveContract(options = {}) {
  const { purpose: rawPurpose, route: rawRoute, template: rawTemplate } = options;
  if (!rawPurpose && !rawRoute) {
    throw new Error("resolveContract requires at least `purpose` or `route`.");
  }

  const routeInfo = rawRoute ? inferFromRoute(rawRoute) : null;
  const purposeId = rawPurpose ? normalizePurpose(rawPurpose) : routeInfo.purpose;
  const arch = ARCH_DATA.archetypes[purposeId];

  const signals = {
    purpose: arch.id,
    dataSource: options.dataSource
      ? validateSignal("dataSource", options.dataSource)
      : arch.defaultSignals.dataSource,
    volumeCadence: options.volumeCadence
      ? validateSignal("volumeCadence", options.volumeCadence)
      : arch.defaultSignals.volumeCadence,
    devicePosture: options.devicePosture
      ? validateSignal("devicePosture", options.devicePosture)
      : arch.defaultSignals.devicePosture,
    writeRisk: options.writeRisk
      ? validateSignal("writeRisk", options.writeRisk)
      : arch.defaultSignals.writeRisk,
  };

  let templateId = arch.defaultTemplate;
  if (rawTemplate) {
    templateId = normalizeTemplate(rawTemplate);
  } else if (routeInfo?.suggestedTemplate && arch.compatibleTemplates.includes(routeInfo.suggestedTemplate)) {
    templateId = routeInfo.suggestedTemplate;
  }

  const template = TEMPLATE_DATA.templates[templateId];
  const activeMicroRules = ARCH_DATA.microRules.filter((rule) =>
    matchesMicroRule(rule.when, arch.id, signals),
  );

  const gateLine = `${template.id} × ${arch.id} (${arch.code}) × ${signals.devicePosture} × ${signals.dataSource} × ${signals.writeRisk}`;

  return {
    gateLine,
    contract: {
      route: routeInfo?.route ?? null,
      routeConfidence: routeInfo?.confidence ?? null,
      templateId: template.id,
      templateName: template.name,
      archetypeId: arch.id,
      archetypeCode: arch.code,
      archetypeName: arch.name,
      question2s: arch.question2s,
      signals,
      surfaceMix: arch.surfaceMix,
      densityTier: arch.densityTier,
      desktopLayout: arch.desktopLayout,
      mobileLayout: arch.mobileLayout,
      ctaBudget: arch.ctaBudget,
      clickBudget: arch.clickBudget,
      antiPatterns: arch.antiPatterns,
    },
    template,
    activeMicroRules: activeMicroRules.map(({ id, group, title, rule, criticCheck }) => ({
      id,
      group,
      title,
      rule,
      criticCheck,
    })),
    overlayLadder: ARCH_DATA.overlayLadder,
    iaBudgets: TEMPLATE_DATA.iaBudgets,
    copySlopRules: ARCH_DATA.copySlopRules,
    preserveExceptions: ARCH_DATA.preserveExceptions,
  };
}

export function formatGateLine(result) {
  return result.gateLine;
}

export function formatContractMarkdown(result) {
  const { contract, template, activeMicroRules, iaBudgets } = result;
  const lines = [
    `# UI Contract: ${contract.archetypeName} (\`${contract.archetypeId}\`)`,
    "",
    `**Gate:** \`${result.gateLine}\``,
    contract.route ? `**Route:** \`${contract.route}\` (${contract.routeConfidence})` : null,
    `**Core User Question (2s):** ${contract.question2s}`,
    `**Surface Mix / Density:** ${contract.surfaceMix} · ${contract.densityTier}`,
    `**CTA Budget:** ${contract.ctaBudget}`,
    `**Click Budget:** ${contract.clickBudget}`,
    "",
    `## Structure (${template.id} — ${template.name})`,
    `- **Required order:** ${template.contentOrder.join(" -> ")}`,
    `- **Optional (only if data requires):** ${template.optionalOnlyWhenNeeded.join("; ")}`,
    `- **Never add:** ${template.neverAdd.join("; ")}`,
    `- **Desktop (>=1024px):** ${contract.desktopLayout}`,
    `- **Mobile (<=430px):** ${contract.mobileLayout}`,
    "",
    "## Archetype Anti-Patterns",
    ...contract.antiPatterns.map((p) => `- Avoid: ${p}`),
    "",
    `## Active Micro-Rules (${activeMicroRules.length})`,
    ...activeMicroRules.map((r) => `- **${r.id} (${r.title}):** ${r.rule}`),
    "",
    "## Hard IA Budgets",
    ...iaBudgets.map((b) => `- **${b.id}:** ${b.rule}`),
    "",
    "## Pre-Ship Checklist",
    ...activeMicroRules.map((r) => `- [ ] [${r.id}] ${r.criticCheck}`),
  ].filter((l) => l !== null);

  return lines.join("\n");
}
