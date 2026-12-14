import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { promisify } from "node:util";
import { runLitmusPage, runSweepInBrowser } from "../src/index.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

const execFileAsync = promisify(execFile);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = resolve(ROOT, "bin/cli.mjs");
const LITMUS_HTML = resolve(ROOT, "fixtures/litmus.html");

test("headless browser executes all 22 DOM litmus rules and hidden-tab guard with PASS", async () => {
  const res = await runLitmusPage(LITMUS_HTML, { serveRoot: ROOT, timeoutMs: 25000 });
  assert.equal(res.status, "PASS", `Litmus report:\n${res.report}`);
  assert.doesNotMatch(res.report, /\bFAIL\b/);
  assert.match(res.report, /PASS coverage: 22\/22 rules covered/);
});

test("CLI sweep passes clean route and catches multiple slop bugs on sloppy route via CDP", async () => {
  const cleanHtml = `<!doctype html>
    <html lang="en"><head><meta charset="utf-8"><style>
      *{box-sizing:border-box} html,body{margin:0;font:16px/24px sans-serif}
      header{padding:12px 16px;border-bottom:1px solid #cbd5e1}
      main{padding:16px}
      .card{border:1px solid #cbd5e1;border-radius:12px;padding:16px}
    </style></head><body>
      <header><h1 style="margin:0;font-size:20px">Weekly Sales</h1></header>
      <main><div class="card"><table><thead><tr><th>SKU</th><th>Region</th><th>Units</th></tr></thead><tbody><tr><td>APL-1</td><td>West</td><td>420</td></tr></tbody></table></div></main>
    </body></html>`;

  const sloppyHtml = `<!doctype html>
    <html lang="en"><head><meta charset="utf-8"><style>
      *{box-sizing:border-box} html,body{margin:0;font:16px/24px sans-serif}
      header{padding:12px 16px;border-bottom:1px solid #cbd5e1}
      main{padding:16px}
      .card{border:1px solid #cbd5e1;border-radius:12px;padding:16px;background:#fff}
    </style></head><body>
      <header><h1 style="margin:0;font-size:20px">Sloppy View</h1></header>
      <main>
        <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px">
          <div class="card" style="border-left:4px solid #ef4444">A</div>
          <div class="card" style="border-left:4px solid #3b82f6">B</div>
          <div class="card" style="border-left:4px solid #10b981">C</div>
        </div>
        <div class="card" style="width:600px;margin-top:12px">
          <div style="display:flex;gap:12px">
            <div class="card" style="width:200px;height:80px">Nested 1</div>
            <div class="card" style="width:200px;height:80px">Nested 2</div>
          </div>
        </div>
        <div style="width:90px;overflow:hidden;white-space:nowrap;margin-top:12px">Clipped customer label text</div>
        <div style="width:2000px;height:20px"></div>
      </main>
    </body></html>`;

  const server = createServer((req, res) => {
    const path = (req.url || "/").split("?")[0];
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(path === "/sloppy" ? sloppyHtml : cleanHtml);
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    // 1. Clean route must exit 0 with 0 errors across 390 + 1280 at 1x and 1.15x
    const { stdout: cleanStdout } = await execFileAsync(process.execPath, [
      CLI,
      "sweep",
      `http://127.0.0.1:${port}`,
      "--routes",
      "/clean",
      "--widths",
      "390,1280",
      "--scales",
      "1,1.15",
      "--json",
    ]);
    const cleanParsed = JSON.parse(cleanStdout);
    assert.equal(cleanParsed.checked, 1);
    assert.deepEqual(cleanParsed.errors, []);

    // 2. Sloppy route must exit 1 and catch rainbow-border-cards, card-in-card, text-cut, h-scroll
    let exitCode = 0;
    let sloppyParsed = null;
    try {
      await execFileAsync(process.execPath, [
        CLI,
        "sweep",
        `http://127.0.0.1:${port}`,
        "--routes",
        "/sloppy",
        "--widths",
        "1280",
        "--scales",
        "1",
        "--json",
      ]);
    } catch (err) {
      exitCode = err.code;
      sloppyParsed = JSON.parse(err.stdout);
    }

    assert.equal(exitCode, 1);
    const rulesHit = new Set(sloppyParsed.errors.map((e) => e.rule));
    for (const expected of ["rainbow-border-cards", "card-in-card", "text-cut", "h-scroll"]) {
      assert.ok(rulesHit.has(expected), `Expected ${expected} in [${[...rulesHit].join(", ")}]`);
    }
  } finally {
    server.close();
  }
});

test("interactive playground passes dogfood DOM sweep across 6 widths x 2 scales with 0 errors", async () => {
  execFileSync(process.execPath, [resolve(ROOT, "scripts/build-site.mjs")], { cwd: ROOT });
  const distDir = resolve(ROOT, "dist-site");
  const server = createServer((req, res) => {
    const clean = (req.url || "/").split("?")[0];
    const rel = clean === "/" ? "index.html" : clean.replace(/^\/+/, "");
    const target = resolve(distDir, rel);
    if (!target.startsWith(distDir) || !existsSync(target)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[extname(target).toLowerCase()] ?? "application/octet-stream" });
    res.end(readFileSync(target));
  });

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const res = await runSweepInBrowser({
      baseUrl: `http://127.0.0.1:${port}`,
      routes: ["/index.html"],
      widths: [390, 768, 1024, 1280, 1440, 1920],
      scales: [1, 1.15],
      settleMs: 500,
    });
    assert.equal(res.checked, 1);
    assert.deepEqual(res.errors, []);
  } finally {
    server.close();
  }
});
