import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BROWSER_SWEEP_PATH = resolve(HERE, "browser-sweep.js");
const REPO_ROOT = resolve(HERE, "../..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

export function findBrowserBinary(preferredPath) {
  const candidates = [];
  if (preferredPath) candidates.push(preferredPath);
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);
  if (process.env.BROWSER_BIN) candidates.push(process.env.BROWSER_BIN);

  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? "";
    candidates.push(
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      join(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    );
  } else if (process.platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/snap/bin/chromium",
      "/usr/bin/microsoft-edge",
    );
  }

  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  throw new Error(
    "No Chrome/Chromium/Edge binary found. Pass --browser <path> or set CHROME_BIN.",
  );
}

function createCdpClient(wsUrl) {
  if (typeof globalThis.WebSocket !== "function") {
    throw new Error("Headless CDP runner requires Node.js >= 22 (native global WebSocket).");
  }
  const ws = new globalThis.WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();

  const ready = new Promise((resolveReady, rejectReady) => {
    const onOpen = () => {
      cleanup();
      resolveReady();
    };
    const onErr = (ev) => {
      cleanup();
      rejectReady(new Error(`CDP WebSocket connection failed: ${ev?.message ?? "unknown error"}`));
    };
    const cleanup = () => {
      ws.removeEventListener("open", onOpen);
      ws.removeEventListener("error", onErr);
    };
    ws.addEventListener("open", onOpen);
    ws.addEventListener("error", onErr);
  });

  ws.addEventListener("message", (ev) => {
    const raw = typeof ev.data === "string" ? ev.data : ev.data.toString();
    const msg = JSON.parse(raw);
    if (msg.id && pending.has(msg.id)) {
      const { resolve: res, reject: rej, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      if (msg.error) {
        rej(new Error(`CDP ${msg.error.message ?? JSON.stringify(msg.error)}`));
      } else {
        res(msg.result);
      }
    }
  });

  ws.addEventListener("close", () => {
    for (const { reject: rej, timer } of pending.values()) {
      clearTimeout(timer);
      rej(new Error("CDP WebSocket closed unexpectedly."));
    }
    pending.clear();
  });

  const send = async (method, params = {}, sessionId = undefined, timeoutMs = 15000) => {
    await ready;
    const id = nextId++;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        rej(new Error(`CDP timeout after ${timeoutMs}ms for ${method}`));
      }, timeoutMs);
      pending.set(id, { resolve: res, reject: rej, timer });
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      ws.send(JSON.stringify(payload));
    });
  };

  const close = () => {
    try {
      ws.close();
    } catch {
      // Ignore close errors
    }
  };

  return { send, close };
}

async function launchBrowser(browserPath, timeoutMs = 12000) {
  const userDataDir = mkdtempSync(join(tmpdir(), "layout-sweeper-cdp-"));
  const args = [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    ...(process.platform === "linux" ? ["--no-sandbox"] : []),
    "about:blank",
  ];

  const proc = spawn(browserPath, args, { stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";

  const wsUrl = await new Promise((resolveWs, rejectWs) => {
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {
        // Ignore
      }
      rejectWs(new Error(`Browser failed to expose DevTools WS within ${timeoutMs}ms.\n${stderr}`));
    }, timeoutMs);

    proc.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolveWs(m[1]);
      }
    });

    proc.on("exit", (code) => {
      clearTimeout(timer);
      rejectWs(new Error(`Browser exited prematurely with code ${code}.\n${stderr}`));
    });
  });

  const shutdown = async (client) => {
    try {
      await client?.send("Browser.close").catch(() => {});
    } finally {
      client?.close();
      try {
        proc.kill();
      } catch {
        // Ignore
      }
      await new Promise((r) => setTimeout(r, 250));
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          rmSync(userDataDir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    }
  };

  return { wsUrl, shutdown };
}

async function evalExpr(client, sessionId, expression, awaitPromise = true, timeoutMs = 20000) {
  const res = await client.send(
    "Runtime.evaluate",
    { expression, returnByValue: true, awaitPromise },
    sessionId,
    timeoutMs,
  );
  if (res.exceptionDetails) {
    const desc =
      res.exceptionDetails.exception?.description ||
      res.exceptionDetails.text ||
      "Unknown page evaluation error";
    throw new Error(desc);
  }
  return res.result?.value;
}

export async function runSweepInBrowser(options = {}) {
  const widths = options.widths ?? [390, 768, 1024, 1280, 1440, 1920];
  const scales = options.scales ?? [1, 1.15];
  const timeoutMs = options.timeoutMs ?? 25000;
  const settleMs = options.settleMs ?? 300;
  const sweepSource = readFileSync(BROWSER_SWEEP_PATH, "utf8");

  let targets = [];
  if (Array.isArray(options.urls) && options.urls.length > 0) {
    targets = options.urls.map((u) => {
      const parsed = new URL(u);
      return { url: u, routeLabel: parsed.pathname + parsed.search };
    });
  } else if (options.baseUrl) {
    const base = new URL(options.baseUrl);
    const routes = options.routes?.length ? options.routes : [base.pathname + base.search || "/"];
    targets = routes.map((r) => {
      const full = new URL(r, base.origin).toString();
      const parsed = new URL(full);
      return { url: full, routeLabel: parsed.pathname + parsed.search };
    });
  } else {
    throw new Error("runSweepInBrowser requires `baseUrl` or `urls`.");
  }

  let browserHandle = null;
  let client = null;
  if (options.cdpUrl) {
    client = createCdpClient(options.cdpUrl);
  } else {
    const bin = findBrowserBinary(options.browserPath);
    browserHandle = await launchBrowser(bin, timeoutMs);
    client = createCdpClient(browserHandle.wsUrl);
  }

  const errors = [];
  let checked = 0;

  try {
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
    await client.send("Page.enable", {}, sessionId);
    await client.send("Runtime.enable", {}, sessionId);

    for (const target of targets) {
      await client.send("Emulation.setDeviceMetricsOverride", {
        width: widths[0],
        height: Math.max(900, widths[0] <= 430 ? 844 : 940),
        deviceScaleFactor: 1,
        mobile: widths[0] <= 430,
      }, sessionId);

      await client.send("Page.navigate", { url: target.url }, sessionId, timeoutMs);

      const loadedOk = await evalExpr(
        client,
        sessionId,
        `(async () => {
          const deadline = Date.now() + ${timeoutMs};
          while (document.readyState !== "complete" && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 50));
          }
          await new Promise((r) => setTimeout(r, ${settleMs}));
          return document.readyState === "complete";
        })()`,
        true,
        timeoutMs + 2000,
      );

      if (!loadedOk) {
        errors.push({
          route: target.routeLabel,
          width: null,
          scale: null,
          rule: "load",
          detail: `Timed out waiting for ${target.url} to reach readyState=complete`,
        });
        checked += 1;
        continue;
      }

      await evalExpr(client, sessionId, sweepSource, false);

      const measureOpts = {
        skipRules: options.skipRules ?? [],
        onlyRules: options.onlyRules ?? [],
        allowEmptyShell: Boolean(options.allowEmptyShell),
        canvasRoutes: (options.canvasRoutes ?? []).map((r) =>
          r instanceof RegExp ? { regex: r.source, flags: r.flags } : String(r),
        ),
      };

      for (const width of widths) {
        const height = width <= 430 ? 844 : 940;
        await client.send(
          "Emulation.setDeviceMetricsOverride",
          { width, height, deviceScaleFactor: 1, mobile: width <= 430 },
          sessionId,
        );

        for (const scale of scales) {
          const stepErrors = await evalExpr(
            client,
            sessionId,
            `(async () => {
              const root = document.documentElement;
              root.style.fontSize = "${scale * 100}%";
              root.setAttribute("data-type-scale", ${scale >= 1.1 ? '"lg"' : '"md"'});
              await window.layoutSweep.settleAnimations(window, 1500);
              await window.layoutSweep.layoutStable(window, 200, 2000);
              const res = window.layoutSweep.measure(window, ${JSON.stringify(target.routeLabel)}, {
                width: ${width},
                scale: ${scale},
                skipRules: ${JSON.stringify(measureOpts.skipRules)},
                onlyRules: ${JSON.stringify(measureOpts.onlyRules)},
                allowEmptyShell: ${measureOpts.allowEmptyShell},
                canvasRoutes: ${JSON.stringify(measureOpts.canvasRoutes)},
              });
              return res.errors;
            })()`,
            true,
            timeoutMs,
          );
          if (Array.isArray(stepErrors)) errors.push(...stepErrors);
        }
      }
      checked += 1;
    }

    await client.send("Target.closeTarget", { targetId }).catch(() => {});
  } finally {
    if (browserHandle) {
      await browserHandle.shutdown(client);
    } else {
      client?.close();
    }
  }

  return { widths, scales, checked, errors };
}

export async function runLitmusPage(htmlPath, options = {}) {
  const rootDir = options.serveRoot ?? REPO_ROOT;
  const rel = resolve(htmlPath).replaceAll("\\", "/").replace(rootDir.replaceAll("\\", "/") + "/", "");
  const timeoutMs = options.timeoutMs ?? 20000;

  const server = createServer((req, res) => {
    const cleanUrl = (req.url ?? "/").split("?")[0];
    const filePath = resolve(rootDir, cleanUrl.replace(/^\/+/, ""));
    if (!filePath.startsWith(rootDir) || !existsSync(filePath)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
    res.end(readFileSync(filePath));
  });

  await new Promise((res) => server.listen(0, "127.0.0.1", res));
  const addr = server.address();
  const targetUrl = `http://127.0.0.1:${addr.port}/${rel}`;

  let browserHandle = null;
  let client = null;
  try {
    const bin = findBrowserBinary(options.browserPath);
    browserHandle = await launchBrowser(bin, timeoutMs);
    client = createCdpClient(browserHandle.wsUrl);
    const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
    await client.send("Runtime.enable", {}, sessionId);
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    }, sessionId);
    await client.send("Page.navigate", { url: targetUrl }, sessionId, timeoutMs);

    const outcome = await evalExpr(
      client,
      sessionId,
      `(async () => {
        const deadline = Date.now() + ${timeoutMs};
        while (document.title !== "PASS" && document.title !== "FAIL" && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 100));
        }
        return {
          status: document.title,
          report: document.getElementById("verdict")?.textContent ?? "",
        };
      })()`,
      true,
      timeoutMs + 2000,
    );
    return outcome;
  } finally {
    if (browserHandle) await browserHandle.shutdown(client);
    server.close();
  }
}

export function formatSweepReport(result) {
  if (result.errors.length === 0) {
    return `OK: swept ${result.checked} route(s) across [${result.widths.join(", ")}]px x [${result.scales.join(", ")}] scale, 0 layout errors.`;
  }
  const lines = result.errors.map(
    (e) => `${e.route} @${e.width ?? "?"}px (x${e.scale ?? "?"}) [${e.rule}]: ${e.detail}`,
  );
  lines.push("", `Summary: ${result.checked} route(s) swept, ${result.errors.length} error(s).`);
  return lines.join("\n");
}
