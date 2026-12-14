import assert from "node:assert/strict";
import test from "node:test";
import { BROWSER_SWEEP_PATH, sweepPlaywrightPage } from "../src/index.mjs";

function createMockPage({ initialHasSweeper = false, throwAtStep = null } = {}) {
  const viewports = [];
  const addedScripts = [];
  const restored = [];
  let currentViewport = { width: 1440, height: 900 };
  let evalCount = 0;

  return {
    viewports,
    addedScripts,
    restored,
    url: () => "http://localhost:3000/reports/sales?month=12",
    viewportSize: () => currentViewport,
    async setViewportSize(vp) {
      currentViewport = vp;
      viewports.push(vp);
    },
    async addScriptTag(opts) {
      addedScripts.push(opts);
    },
    async evaluate(_fn, arg) {
      evalCount += 1;
      // 1st evaluate checks window.layoutSweep
      if (evalCount === 1) return initialHasSweeper;
      // 2nd evaluate reads original root styles
      if (evalCount === 2) return { fontSize: "100%", scaleAttr: "md" };
      // Subsequent calls without arg or with `prev` are restore in finally
      if (arg && "fontSize" in arg) {
        restored.push(arg);
        return undefined;
      }
      if (throwAtStep && arg?.w === throwAtStep) {
        throw new Error("Simulated evaluation error");
      }
      return arg?.w === 390 && arg?.s === 1.15
        ? [{ route: arg.r, width: 390, scale: 1.15, rule: "text-cut", detail: "Clipped label" }]
        : [];
    },
  };
}

test("sweepPlaywrightPage injects browser-sweep.js, cycles widths x scales, and restores viewport", async () => {
  const page = createMockPage();
  const res = await sweepPlaywrightPage(page, undefined, {
    widths: [390, 1280],
    scales: [1, 1.15],
  });

  assert.equal(page.addedScripts.length, 1);
  assert.equal(page.addedScripts[0].path, BROWSER_SWEEP_PATH);
  assert.deepEqual(
    page.viewports,
    [
      { width: 390, height: 844 },
      { width: 1280, height: 940 },
      { width: 1440, height: 900 },
    ],
  );
  assert.equal(res.checked, 1);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0].route, "/reports/sales?month=12");
  assert.equal(res.errors[0].rule, "text-cut");
  assert.deepEqual(page.restored, [{ fontSize: "100%", scaleAttr: "md" }]);
});

test("sweepPlaywrightPage restores root styles and viewport even when evaluate throws", async () => {
  const page = createMockPage({ initialHasSweeper: true, throwAtStep: 390 });
  await assert.rejects(
    () => sweepPlaywrightPage(page, "/orders", { widths: [390], scales: [1] }),
    /Simulated evaluation error/,
  );
  assert.equal(page.addedScripts.length, 0);
  assert.deepEqual(page.restored, [{ fontSize: "100%", scaleAttr: "md" }]);
  assert.deepEqual(page.viewports[page.viewports.length - 1], { width: 1440, height: 900 });
});

test("sweepPlaywrightPage rejects non-Playwright objects clearly", async () => {
  await assert.rejects(() => sweepPlaywrightPage({}), /Playwright Page/);
});
