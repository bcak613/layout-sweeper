export type DataSourceSignal = "realtime" | "transactional" | "etl_datamart" | "solver" | "static_config";
export type VolumeCadenceSignal = "high_freq_touch" | "bulk_sheet" | "standard" | "low_freq_config";
export type DevicePostureSignal = "responsive_single" | "dual_view_adaptive" | "pos_touch";
export type WriteRiskSignal = "read_only" | "reversible_draft" | "irreversible_commit";
export type TemplateId = "P01" | "P02" | "P03" | "P04" | "P05" | "P06" | "P07" | "P08" | "EX";

export interface ResolveOptions {
  purpose?: string;
  route?: string;
  dataSource?: DataSourceSignal;
  volumeCadence?: VolumeCadenceSignal;
  devicePosture?: DevicePostureSignal;
  writeRisk?: WriteRiskSignal;
  template?: TemplateId;
}

export interface MicroRule {
  id: string;
  group: string;
  title: string;
  rule: string;
  criticCheck: string;
}

export interface ResolvedContract {
  gateLine: string;
  contract: {
    route: string | null;
    routeConfidence: string | null;
    templateId: TemplateId;
    templateName: string;
    archetypeId: string;
    archetypeCode: string;
    archetypeName: string;
    question2s: string;
    signals: {
      purpose: string;
      dataSource: DataSourceSignal;
      volumeCadence: VolumeCadenceSignal;
      devicePosture: DevicePostureSignal;
      writeRisk: WriteRiskSignal;
    };
    surfaceMix: string;
    densityTier: string;
    desktopLayout: string;
    mobileLayout: string;
    ctaBudget: string;
    clickBudget: string;
    antiPatterns: string[];
  };
  template: {
    id: TemplateId;
    name: string;
    contentOrder: string[];
    optionalOnlyWhenNeeded: string[];
    neverAdd: string[];
    recommendedDensity: string;
    recommendedMaxWidth: string;
  };
  activeMicroRules: MicroRule[];
  overlayLadder: Array<{ id: string; tier: string; title: string; when: string; rule: string }>;
  iaBudgets: Array<{ id: string; rule: string }>;
  copySlopRules: Array<{ id: string; category: string; name: string; smell: string; fix: string }>;
  preserveExceptions: string[];
}

export interface StaticFinding {
  file: string;
  line: number;
  rule: string;
  severity: "error" | "warning";
  category: string;
  message: string;
  fix: string;
  snippet: string;
}

export interface ScanReport {
  scannedFiles: number;
  errors: number;
  warnings: number;
  findings: StaticFinding[];
}

export interface SweepError {
  route: string;
  width: number | null;
  scale: number | null;
  rule: string;
  detail: string;
}

export interface SweepResult {
  widths: number[];
  scales: number[];
  checked: number;
  errors: SweepError[];
}

export function listArchetypes(): Array<Record<string, unknown>>;
export function listTemplates(): Array<Record<string, unknown>>;
export function listCopySlopRules(): Array<{ id: string; category: string; name: string; smell: string; fix: string }>;
export function getPreserveExceptions(): string[];
export function normalizePurpose(raw: string): string;
export function validateSignal(axis: string, raw: string): string;
export function normalizeTemplate(raw: string): TemplateId;
export function normalizeRoute(rawRoute: string): string;
export function inferFromRoute(rawRoute: string): {
  route: string;
  purpose: string;
  suggestedTemplate: TemplateId | null;
  confidence: string;
  reason: string;
};
export function resolveContract(options?: ResolveOptions): ResolvedContract;
export function formatGateLine(result: ResolvedContract): string;
export function formatContractMarkdown(result: ResolvedContract): string;

export const STATIC_RULES: Array<{
  id: string;
  severity: "error" | "warning";
  category: string;
  message: string;
  fix: string;
}>;
export function scanSource(source: string, filePath?: string, options?: { ignoreRules?: string[] }): StaticFinding[];
export function scanPaths(
  targets: string[],
  options?: { cwd?: string; includeTests?: boolean; ignoreRules?: string[] },
): ScanReport;
export function formatScanReport(report: ScanReport): string;
export function formatScanSarif(report: ScanReport, version?: string): string;

export function findBrowserBinary(preferredPath?: string): string;
export function runSweepInBrowser(options: {
  baseUrl?: string;
  urls?: string[];
  routes?: string[];
  widths?: number[];
  scales?: number[];
  skipRules?: string[];
  onlyRules?: string[];
  allowEmptyShell?: boolean;
  canvasRoutes?: Array<string | RegExp>;
  browserPath?: string;
  cdpUrl?: string;
  timeoutMs?: number;
  settleMs?: number;
}): Promise<SweepResult>;
export function runLitmusPage(
  htmlPath: string,
  options?: { serveRoot?: string; browserPath?: string; timeoutMs?: number },
): Promise<{ status: string; report: string }>;
export function formatSweepReport(result: SweepResult): string;

export const BROWSER_SWEEP_PATH: string;
export function sweepPlaywrightPage(
  page: {
    addScriptTag: (opts: { path?: string; content?: string }) => Promise<unknown>;
    setViewportSize: (size: { width: number; height: number }) => Promise<void>;
    evaluate: <T, A = unknown>(fn: (arg: A) => T | Promise<T>, arg?: A) => Promise<T>;
    viewportSize?: () => { width: number; height: number } | null;
    url?: () => string;
  },
  route?: string,
  options?: {
    widths?: number[];
    scales?: number[];
    skipRules?: string[];
    onlyRules?: string[];
    allowEmptyShell?: boolean;
    canvasRoutes?: Array<string | RegExp>;
    maxChromeAboveFold?: number;
  },
): Promise<SweepResult>;

export function renderSkillMarkdown(): string;
export function renderAgentsSnippet(): string;

export interface PresetConfig {
  preset: "nextjs" | "vite";
  name: string;
  cwd: string;
  baseUrl: string;
  scanPaths: string[];
  routes: string[];
  dynamicRoutes: string[];
  routeArchetypes: Array<{
    route: string;
    purpose: string;
    suggestedTemplate: TemplateId | null;
  }>;
  recommendedCommands: {
    scan: string;
    sweep: string;
  };
}

export const PRESETS: Record<"nextjs" | "vite", Record<string, unknown>>;
export function listPresets(): Array<Record<string, unknown>>;
export function detectFramework(cwd?: string): "nextjs" | "vite" | null;
export function discoverNextAppRoutes(cwd?: string): {
  appDir: string | null;
  routes: string[];
  dynamicRoutes: string[];
};
export function discoverViteRoutes(cwd?: string): {
  pageDir: string | null;
  routes: string[];
  dynamicRoutes: string[];
};
export function resolvePresetConfig(
  presetName?: "nextjs" | "vite" | "auto",
  options?: { cwd?: string; baseUrl?: string },
): PresetConfig;
