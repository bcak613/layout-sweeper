import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const BROWSER_SWEEP_PATH = resolve(HERE, "browser-sweep.js");

const DEFAULT_WIDTHS = [390, 768, 1024, 1280, 1440, 1920];
const DEFAULT_SCALES = [1, 1.15];

export async function sweepPlaywrightPage(page, route, options = {}) {
  if (
    !page ||
    typeof page.evaluate !== "function" ||
    typeof page.setViewportSize !== "function" ||
    typeof page.addScriptTag !== "function"
  ) {
    throw new Error("sweepPlaywrightPage expects a Playwright Page instance.");
  }

  const resolvedRoute =
    route ??
    (() => {
      try {
        const u = new URL(page.url?.() || "/");
        return u.pathname + u.search;
      } catch {
        return "/";
      }
    })();

  const widths = options.widths ?? DEFAULT_WIDTHS;
  const scales = options.scales ?? DEFAULT_SCALES;
  const origViewport = typeof page.viewportSize === "function" ? page.viewportSize() : null;

  const hasSweeper = await page.evaluate(() => Boolean(window.layoutSweep));
  if (!hasSweeper) {
    await page.addScriptTag({ path: BROWSER_SWEEP_PATH });
  }

  const origRoot = await page.evaluate(() => ({
    fontSize: document.documentElement.style.fontSize,
    scaleAttr: document.documentElement.getAttribute("data-type-scale"),
  }));

  const canvasRoutes = (options.canvasRoutes ?? []).map((r) =>
    r instanceof RegExp ? { regex: r.source, flags: r.flags } : String(r),
  );

  const errors = [];
  try {
    for (const width of widths) {
      const height = width <= 430 ? 844 : 940;
      await page.setViewportSize({ width, height });

      for (const scale of scales) {
        const stepErrors = await page.evaluate(
          async ({ r, w, s, skipRules, onlyRules, allowEmptyShell, canvasRoutes: cr, maxChrome }) => {
            const root = document.documentElement;
            root.style.fontSize = `${s * 100}%`;
            root.setAttribute("data-type-scale", s >= 1.1 ? "lg" : "md");
            await window.layoutSweep.settleAnimations(window, 1500);
            await window.layoutSweep.layoutStable(window, 200, 2000);
            const res = window.layoutSweep.measure(window, r, {
              width: w,
              scale: s,
              skipRules,
              onlyRules,
              allowEmptyShell,
              canvasRoutes: cr,
              maxChromeAboveFold: maxChrome,
            });
            return res.errors;
          },
          {
            r: resolvedRoute,
            w: width,
            s: scale,
            skipRules: options.skipRules ?? [],
            onlyRules: options.onlyRules ?? [],
            allowEmptyShell: Boolean(options.allowEmptyShell),
            canvasRoutes,
            maxChrome: options.maxChromeAboveFold ?? 220,
          },
        );
        if (Array.isArray(stepErrors)) errors.push(...stepErrors);
      }
    }
  } finally {
    await page
      .evaluate((prev) => {
        const root = document.documentElement;
        root.style.fontSize = prev.fontSize;
        if (prev.scaleAttr === null) root.removeAttribute("data-type-scale");
        else root.setAttribute("data-type-scale", prev.scaleAttr);
      }, origRoot)
      .catch(() => {});
    if (origViewport) {
      await page.setViewportSize(origViewport).catch(() => {});
    }
  }

  return { widths, scales, checked: 1, errors };
}
