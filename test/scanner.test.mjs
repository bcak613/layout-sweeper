import assert from "node:assert/strict";
import test from "node:test";
import { scanSource, STATIC_RULES } from "../src/index.mjs";

test("STATIC_RULES defines 10 non-empty rules", () => {
  assert.equal(STATIC_RULES.length, 10);
});

test("catches each static slop rule with exact line numbers", () => {
  const badTsx = [
    '<div className="transition-all hover:scale-105">', // line 1: motion-transition-all + motion-slop-effect
    '  <span className="w-2 h-2 animate-pulse rounded-full" />', // line 2: motion-static-pulse
    '  <p className="text-[10px] leading-none truncate">Title</p>', // line 3: tiny-font + leading-none + text-cut-hazard
    '  <div className="h-[calc(100dvh-56px)]">Body</div>', // line 4: viewport-stale-calc
    '  <div className="border-l-red-500 border-l-blue-500 border-l-green-500" />', // line 5: rainbow-border-cluster
    '  <p>Oops! Click here to view details 🎉</p>', // line 6: copy-botsplaining + copy-ui-emoji
    "</div>",
  ].join("\n");

  const findings = scanSource(badTsx, "BadCard.tsx");
  const byRule = new Map(findings.map((f) => [f.rule, f]));

  assert.equal(byRule.get("motion-transition-all")?.line, 1);
  assert.equal(byRule.get("motion-slop-effect")?.line, 1);
  assert.equal(byRule.get("motion-static-pulse")?.line, 2);
  assert.equal(byRule.get("typography-tiny-font")?.line, 3);
  assert.equal(byRule.get("typography-leading-none")?.line, 3);
  assert.equal(byRule.get("text-cut-hazard")?.line, 3);
  assert.equal(byRule.get("viewport-stale-calc")?.line, 4);
  assert.equal(byRule.get("rainbow-border-cluster")?.line, 5);
  assert.equal(byRule.get("copy-botsplaining")?.line, 6);
  assert.equal(byRule.get("copy-ui-emoji")?.line, 6);
});

test("clean JSX/TS code produces zero false positives", () => {
  const cleanTsx = `
    // Do not truncate customer labels in prose comments
    export function truncateLabel(s: string) { return s; }
    export function OrderSummary({ title }: { title: string }) {
      const msg = "Never truncate order totals";
      return (
        <section className="flex flex-col gap-3 min-h-0 flex-1 transition-colors">
          <h1 className="text-lg leading-snug [overflow-wrap:anywhere]">{title}</h1>
          <p className="text-xs text-slate-600">{msg}</p>
        </section>
      );
    }
  `;
  assert.deepEqual(scanSource(cleanTsx, "OrderSummary.tsx"), []);
});

test("supports layout-sweeper-ignore-next-line suppression comments", () => {
  const suppressed = [
    "// layout-sweeper-ignore-next-line motion-transition-all",
    '<button className="transition-all">OK</button>',
  ].join("\n");
  assert.deepEqual(scanSource(suppressed, "Button.tsx"), []);
});
