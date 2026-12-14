import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  detectFramework,
  discoverNextAppRoutes,
  discoverViteRoutes,
  listPresets,
  resolvePresetConfig,
} from "../src/index.mjs";

test("listPresets exposes nextjs and vite presets", () => {
  const ids = listPresets().map((p) => p.id);
  assert.deepEqual(ids, ["nextjs", "vite"]);
});

test("detectFramework & discoverNextAppRoutes discover App Router static and dynamic routes", () => {
  const dir = mkdtempSync(join(tmpdir(), "ls-next-preset-"));
  try {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { next: "16.0.0" } }));
    mkdirSync(join(dir, "src/app/(portal)/reports/revenue"), { recursive: true });
    mkdirSync(join(dir, "src/app/customers/[id]"), { recursive: true });
    mkdirSync(join(dir, "src/app/_internal"), { recursive: true });

    writeFileSync(join(dir, "src/app/page.tsx"), "export default function Home() { return null; }");
    writeFileSync(
      join(dir, "src/app/(portal)/reports/revenue/page.tsx"),
      "export default function Revenue() { return null; }",
    );
    writeFileSync(
      join(dir, "src/app/customers/[id]/page.tsx"),
      "export default function Customer() { return null; }",
    );
    writeFileSync(
      join(dir, "src/app/_internal/page.tsx"),
      "export default function Ignored() { return null; }",
    );

    assert.equal(detectFramework(dir), "nextjs");

    const discovered = discoverNextAppRoutes(dir);
    assert.deepEqual(discovered.routes, ["/", "/reports/revenue"]);
    assert.deepEqual(discovered.dynamicRoutes, ["/customers/[id]"]);

    const cfg = resolvePresetConfig("auto", { cwd: dir });
    assert.equal(cfg.preset, "nextjs");
    assert.equal(cfg.baseUrl, "http://127.0.0.1:3000");
    assert.deepEqual(cfg.scanPaths, ["src"]);
    assert.deepEqual(cfg.routes, ["/", "/reports/revenue"]);
    const revArch = cfg.routeArchetypes.find((r) => r.route === "/reports/revenue");
    assert.equal(revArch?.purpose, "periodic-report");
    const custArch = cfg.routeArchetypes.find((r) => r.route === "/customers/[id]");
    assert.equal(custArch?.suggestedTemplate, "P04");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("detectFramework & discoverViteRoutes support file-based and SPA Vite projects", () => {
  const dir = mkdtempSync(join(tmpdir(), "ls-vite-preset-"));
  try {
    writeFileSync(join(dir, "package.json"), JSON.stringify({ devDependencies: { vite: "^6.0.0" } }));
    writeFileSync(join(dir, "vite.config.ts"), "export default {};");
    mkdirSync(join(dir, "src/pages/users"), { recursive: true });
    writeFileSync(join(dir, "src/pages/index.tsx"), "export default function Index() { return null; }");
    writeFileSync(join(dir, "src/pages/settings.tsx"), "export default function Settings() { return null; }");
    writeFileSync(join(dir, "src/pages/users/[id].tsx"), "export default function User() { return null; }");

    assert.equal(detectFramework(dir), "vite");
    const cfg = resolvePresetConfig("auto", { cwd: dir });
    assert.equal(cfg.preset, "vite");
    assert.equal(cfg.baseUrl, "http://127.0.0.1:5173");
    assert.deepEqual(cfg.routes, ["/", "/settings"]);
    assert.deepEqual(cfg.dynamicRoutes, ["/users/[id]"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const spaDir = mkdtempSync(join(tmpdir(), "ls-vite-spa-"));
  try {
    writeFileSync(join(spaDir, "vite.config.mjs"), "export default {};");
    mkdirSync(join(spaDir, "src"), { recursive: true });
    const spaDiscovery = discoverViteRoutes(spaDir);
    assert.deepEqual(spaDiscovery.routes, ["/"]);
    assert.deepEqual(spaDiscovery.dynamicRoutes, []);
  } finally {
    rmSync(spaDir, { recursive: true, force: true });
  }
});

test("resolvePresetConfig throws clear errors on unknown preset or undetectable project", () => {
  const emptyDir = mkdtempSync(join(tmpdir(), "ls-empty-preset-"));
  try {
    assert.throws(() => resolvePresetConfig("auto", { cwd: emptyDir }), /Could not auto-detect/);
    assert.throws(() => resolvePresetConfig("angular", { cwd: emptyDir }), /Unknown preset/);
  } finally {
    rmSync(emptyDir, { recursive: true, force: true });
  }
});
