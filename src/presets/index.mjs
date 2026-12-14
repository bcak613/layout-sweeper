import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { inferFromRoute } from "../archetype/resolver.mjs";

const NEXT_PAGE_RE = /^page\.(?:tsx|jsx|ts|js|mdx)$/i;
const VITE_PAGE_RE = /\.(?:tsx|jsx|ts|js|vue|svelte)$/i;
const SKIP_DIRS = new Set(["node_modules", ".next", ".git", "dist", "build", "coverage", "__tests__"]);

export const PRESETS = {
  nextjs: {
    id: "nextjs",
    name: "Next.js App Router",
    defaultBaseUrl: "http://127.0.0.1:3000",
    candidateScanPaths: ["src", "app", "components"],
    appDirs: ["src/app", "app"],
  },
  vite: {
    id: "vite",
    name: "Vite React / SPA",
    defaultBaseUrl: "http://127.0.0.1:5173",
    candidateScanPaths: ["src"],
    pageDirs: ["src/pages", "src/routes"],
  },
};

export function listPresets() {
  return Object.values(PRESETS);
}

function readPackageDeps(cwd) {
  const pkgPath = resolve(cwd, "package.json");
  if (!existsSync(pkgPath)) return new Set();
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    return new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ]);
  } catch {
    return new Set();
  }
}

export function detectFramework(cwd = process.cwd()) {
  const root = resolve(cwd);
  const deps = readPackageDeps(root);

  if (
    deps.has("next") ||
    existsSync(resolve(root, "next.config.mjs")) ||
    existsSync(resolve(root, "next.config.ts")) ||
    existsSync(resolve(root, "next.config.js")) ||
    existsSync(resolve(root, "src/app/page.tsx")) ||
    existsSync(resolve(root, "app/page.tsx"))
  ) {
    return "nextjs";
  }

  if (
    deps.has("vite") ||
    existsSync(resolve(root, "vite.config.ts")) ||
    existsSync(resolve(root, "vite.config.mts")) ||
    existsSync(resolve(root, "vite.config.js")) ||
    existsSync(resolve(root, "vite.config.mjs"))
  ) {
    return "vite";
  }

  return null;
}

function isDynamicSegmentPath(routePath) {
  return /\[[^\]]+\]|\/:[^/]+/.test(routePath);
}

function walkFiles(dir, predicate, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith("_")) continue;
      walkFiles(resolve(dir, entry.name), predicate, out);
    } else if (entry.isFile() && !entry.name.startsWith("_") && predicate(entry.name)) {
      out.push(resolve(dir, entry.name));
    }
  }
}

export function discoverNextAppRoutes(cwd = process.cwd()) {
  const root = resolve(cwd);
  const appDir = PRESETS.nextjs.appDirs.map((d) => resolve(root, d)).find((d) => existsSync(d));
  if (!appDir) {
    return { appDir: null, routes: [], dynamicRoutes: [] };
  }

  const pageFiles = [];
  walkFiles(appDir, (name) => NEXT_PAGE_RE.test(name), pageFiles);

  const staticSet = new Set();
  const dynamicSet = new Set();

  for (const absFile of pageFiles) {
    const relDir = relative(appDir, dirname(absFile)).replaceAll("\\", "/");
    let route = relDir === "" || relDir === "." ? "/" : `/${relDir}`;
    route = route.replace(/\/\([^/]+\)/g, "") || "/";
    route = route.replace(/\/{2,}/g, "/");

    if (isDynamicSegmentPath(route)) {
      dynamicSet.add(route);
    } else {
      staticSet.add(route);
    }
  }

  return {
    appDir: relative(root, appDir).replaceAll("\\", "/") || ".",
    routes: [...staticSet].sort(),
    dynamicRoutes: [...dynamicSet].sort(),
  };
}

export function discoverViteRoutes(cwd = process.cwd()) {
  const root = resolve(cwd);
  const pageDir = PRESETS.vite.pageDirs.map((d) => resolve(root, d)).find((d) => existsSync(d));
  if (!pageDir) {
    return { pageDir: null, routes: ["/"], dynamicRoutes: [] };
  }

  const pageFiles = [];
  walkFiles(
    pageDir,
    (name) => VITE_PAGE_RE.test(name) && !/\.(?:test|spec|stories)\./i.test(name),
    pageFiles,
  );

  const staticSet = new Set();
  const dynamicSet = new Set();

  for (const absFile of pageFiles) {
    let rel = relative(pageDir, absFile).replaceAll("\\", "/");
    rel = rel.replace(VITE_PAGE_RE, "");
    if (rel === "index" || rel.endsWith("/index")) {
      rel = rel.replace(/\/?index$/, "");
    }
    const route = rel ? `/${rel}` : "/";
    if (isDynamicSegmentPath(route)) {
      dynamicSet.add(route);
    } else {
      staticSet.add(route);
    }
  }

  const routes = staticSet.size > 0 ? [...staticSet].sort() : ["/"];
  return {
    pageDir: relative(root, pageDir).replaceAll("\\", "/"),
    routes,
    dynamicRoutes: [...dynamicSet].sort(),
  };
}

export function resolvePresetConfig(presetName = "auto", options = {}) {
  const cwd = resolve(options.cwd ?? process.cwd());
  const raw = String(presetName ?? "auto").trim().toLowerCase();

  let id = raw;
  if (raw === "auto") {
    id = detectFramework(cwd);
    if (!id) {
      throw new Error(
        `Could not auto-detect Next.js or Vite project in "${cwd}". Pass "nextjs" or "vite" explicitly.`,
      );
    }
  }

  const preset = PRESETS[id];
  if (!preset) {
    throw new Error(
      `Unknown preset "${presetName}". Valid presets: ${Object.keys(PRESETS).join(", ")}, auto`,
    );
  }

  const existingScan = preset.candidateScanPaths.filter((p) => {
    const abs = resolve(cwd, p);
    return existsSync(abs) && statSync(abs).isDirectory();
  });
  const scanPaths = existingScan.length > 0 ? existingScan : ["."];

  const discovery = id === "nextjs" ? discoverNextAppRoutes(cwd) : discoverViteRoutes(cwd);
  const routes = discovery.routes.length > 0 ? discovery.routes : ["/"];
  const baseUrl = options.baseUrl ?? preset.defaultBaseUrl;

  const routeArchetypes = [...routes, ...discovery.dynamicRoutes].map((route) => {
    const info = inferFromRoute(route);
    return {
      route,
      purpose: info.purpose,
      suggestedTemplate: info.suggestedTemplate,
    };
  });

  const routeFlag = routes.join(",");
  return {
    preset: preset.id,
    name: preset.name,
    cwd,
    baseUrl,
    scanPaths,
    routes,
    dynamicRoutes: discovery.dynamicRoutes,
    routeArchetypes,
    recommendedCommands: {
      scan: `layout-sweeper scan ${scanPaths.join(" ")}`,
      sweep: `layout-sweeper sweep ${baseUrl} --routes ${routeFlag}`,
    },
  };
}
