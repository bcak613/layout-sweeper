#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = resolve(ROOT, "dist-site");
const ASSETS = resolve(OUT, "assets");

if (existsSync(OUT)) {
  rmSync(OUT, { recursive: true, force: true });
}
mkdirSync(ASSETS, { recursive: true });

cpSync(resolve(ROOT, "docs"), OUT, { recursive: true });
cpSync(resolve(ROOT, "data/archetypes.json"), resolve(ASSETS, "archetypes.json"));
cpSync(resolve(ROOT, "data/templates.json"), resolve(ASSETS, "templates.json"));
cpSync(resolve(ROOT, "data/static-rules.json"), resolve(ASSETS, "static-rules.json"));
cpSync(resolve(ROOT, "src/sweeper/browser-sweep.js"), resolve(ASSETS, "browser-sweep.js"));

console.log(`Built static playground into ${OUT}`);
