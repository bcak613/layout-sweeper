import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Verify zero proprietary/internal references leaked into this OSS repository.
const FORBIDDEN_PATTERNS = [
  /\btonyfruit\b/i,
  /\bbravo\b/i,
  /\bSG0[04]\b/,
  /\bB[23]0[A-Z]\w+\b/,
  /\btf_dev\b/i,
  /\bportal-frame-1\b/i,
  /\bVietQR\b/i,
  /\bShopee\b/i,
  /\bKingKongMart\b/i,
  /\bGS25\b/,
  /\bAEON\b/,
];

function listAllRepoFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "dist-site") continue;
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) listAllRepoFiles(full, out);
    else if (statSync(full).isFile() && !/\.(?:png|jpe?g|gif|webp|ico)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

test("clean-room repository contains zero internal/proprietary identifiers", () => {
  const files = listAllRepoFiles(ROOT);
  const violations = [];
  for (const file of files) {
    const rel = relative(ROOT, file).replaceAll("\\", "/");
    if (rel === "test/clean-room.test.mjs") continue;
    const text = readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN_PATTERNS) {
      const m = text.match(pattern);
      if (m) {
        violations.push(`${rel}: matched ${pattern} ("${m[0]}")`);
      }
    }
  }
  assert.deepEqual(violations, []);
});
