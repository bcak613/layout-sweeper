import assert from "node:assert/strict";
import test from "node:test";
import {
  formatContractMarkdown,
  formatGateLine,
  inferFromRoute,
  listArchetypes,
  listCopySlopRules,
  listTemplates,
  normalizePurpose,
  resolveContract,
} from "../src/index.mjs";

test("catalog exposes 13 archetypes, 9 templates, and 17 copy-slop rules", () => {
  assert.equal(listArchetypes().length, 13);
  assert.equal(listTemplates().length, 9);
  assert.equal(listCopySlopRules().length, 17);
});

test("normalizePurpose resolves slugs and short codes case-insensitively", () => {
  assert.equal(normalizePurpose("live-ops"), "live-ops");
  assert.equal(normalizePurpose("A3b"), "live-ops");
  assert.equal(normalizePurpose("ex-map"), "canvas-map");
  assert.throws(() => normalizePurpose("unknown-archetype"), /Unknown purpose/);
});

test("resolveContract enforces ETL discipline (MR-02 on, MR-01 off) for periodic reports", () => {
  const res = resolveContract({ purpose: "periodic-report" });
  const ids = res.activeMicroRules.map((r) => r.id);
  assert.equal(res.contract.templateId, "P07");
  assert.ok(ids.includes("MR-02"));
  assert.ok(ids.includes("MR-11"));
  assert.ok(ids.includes("MR-16"));
  assert.ok(!ids.includes("MR-01"));
  assert.ok(!ids.includes("MR-09"));
});

test("resolveContract activates MR-09 & MR-10 for irreversible commits and MR-05 for bulk sheets", () => {
  const res = resolveContract({ purpose: "bulk-sheet" });
  const ids = res.activeMicroRules.map((r) => r.id);
  assert.equal(res.contract.templateId, "P02");
  assert.ok(ids.includes("MR-05"));
  assert.ok(ids.includes("MR-09"));
  assert.ok(ids.includes("MR-10"));
  assert.ok(ids.includes("MR-17"));
});

test("inferFromRoute detects dynamic detail route and common operational routes", () => {
  assert.equal(inferFromRoute("/reports/revenue").purpose, "periodic-report");
  assert.equal(inferFromRoute("/operations/dispatch").purpose, "live-ops");
  const detail = inferFromRoute("/customers/[id]");
  assert.equal(detail.purpose, "record-settings");
  assert.equal(detail.suggestedTemplate, "P04");

  const contract = resolveContract({ route: "/customers/[id]" });
  assert.equal(contract.contract.templateId, "P04");
});

test("formatGateLine and formatContractMarkdown produce non-empty structured output", () => {
  const res = resolveContract({ purpose: "A8", route: "/approvals" });
  const gate = formatGateLine(res);
  assert.match(gate, /^P03 × diff-approval \(A8\)/);
  const md = formatContractMarkdown(res);
  assert.match(md, /# UI Contract: Reconciliation & Exception Approval/);
  assert.match(md, /## Hard IA Budgets/);
  assert.match(md, /MR-13/);
});

test("resolveContract throws clear error on missing inputs or invalid signal values", () => {
  assert.throws(() => resolveContract({}), /requires at least/);
  assert.throws(() => resolveContract({ purpose: "live-ops", dataSource: "fake_source" }), /Invalid dataSource/);
});
