import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = resolve(ROOT, "bin/cli.mjs");

function runCli(args, cwd = ROOT) {
  return execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: "utf8" });
}

test("CLI archetypes and rules output valid JSON", () => {
  const arches = JSON.parse(runCli(["archetypes", "--json"]));
  assert.equal(arches.length, 13);

  const rules = JSON.parse(runCli(["rules", "--json"]));
  assert.equal(rules.dom.length, 22);
  assert.equal(rules.static.length, 10);
  assert.equal(rules.copy.length, 17);
});

test("CLI resolve supports --route and --purpose with JSON output", () => {
  const out = JSON.parse(runCli(["resolve", "--route", "/reports/revenue", "--json"]));
  assert.equal(out.contract.archetypeId, "periodic-report");
  assert.equal(out.contract.templateId, "P07");
});

test("CLI scan returns exit code 0 on clean files and 1 on sloppy files", () => {
  const dir = mkdtempSync(join(tmpdir(), "ls-cli-test-"));
  try {
    const cleanFile = join(dir, "Clean.tsx");
    writeFileSync(cleanFile, '<div className="transition-colors leading-snug">Clean</div>', "utf8");
    const cleanOut = JSON.parse(runCli(["scan", cleanFile, "--json"], dir));
    assert.equal(cleanOut.findings.length, 0);

    const badFile = join(dir, "Bad.tsx");
    writeFileSync(badFile, '<div className="transition-all">Oops! 🚀</div>', "utf8");
    let exitCode = 0;
    try {
      runCli(["scan", badFile, "--json"], dir);
    } catch (err) {
      exitCode = err.status;
      const parsed = JSON.parse(err.stdout);
      assert.equal(parsed.errors, 1);
      assert.equal(parsed.warnings, 2);
    }
    assert.equal(exitCode, 1);

    let sarifOut = "";
    try {
      runCli(["scan", badFile, "--sarif"], dir);
    } catch (err) {
      sarifOut = err.stdout;
    }
    const sarif = JSON.parse(sarifOut);
    assert.equal(sarif.version, "2.1.0");
    assert.equal(sarif.runs[0].results.length, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI init-skill prints SKILL.md and AGENTS.md snippet", () => {
  const skill = runCli(["init-skill", "--format", "skill"]);
  assert.match(skill, /name: anti-slop-ui/);
  const agents = runCli(["init-skill", "--format", "agents"]);
  assert.match(agents, /Anti-Slop UI Gate/);
});

test("CLI preset and --preset flags discover framework routes cleanly", () => {
  const dir = mkdtempSync(join(tmpdir(), "ls-cli-preset-"));
  try {
    mkdirSync(join(dir, "src/app/reports/sales"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { next: "16.0.0" } }));
    writeFileSync(join(dir, "src/app/page.tsx"), "export default function Home() { return null; }");
    writeFileSync(
      join(dir, "src/app/reports/sales/page.tsx"),
      "export default function Sales() { return <section>Clean</section>; }",
    );

    const presetOut = JSON.parse(runCli(["preset", "nextjs", "--dir", dir, "--json"]));
    assert.equal(presetOut.preset, "nextjs");
    assert.deepEqual(presetOut.routes, ["/", "/reports/sales"]);

    const scanOut = JSON.parse(runCli(["scan", "--preset", "nextjs", "--dir", dir, "--json"]));
    assert.equal(scanOut.scannedFiles, 2);
    assert.equal(scanOut.findings.length, 0);

    let badStatus = 0;
    try {
      runCli(["scan", "--preset", "unknown-fw", "--dir", dir]);
    } catch (err) {
      badStatus = err.status;
    }
    assert.equal(badStatus, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("CLI exits with code 2 on unknown command or missing sweep URL", () => {
  for (const args of [["nonexistent-cmd"], ["sweep"]]) {
    let status = 0;
    try {
      runCli(args);
    } catch (err) {
      status = err.status;
    }
    assert.equal(status, 2);
  }
});
