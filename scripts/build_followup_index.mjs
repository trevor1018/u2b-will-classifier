#!/usr/bin/env node
// Build frontend/public/data/followups/index.json from the per-case
// follow-up files (frontend/public/data/followups/<videoId>.json).
//
// The index is a small summary the map needs up front (marker highlight,
// the 「有後續進展」 filter, and knowing which cases have been researched
// without fetching every file). It is derived data: the frontend's
// `predev` / `prebuild` npm hooks regenerate it, so it is gitignored and
// never goes stale when new research batches land.
//
// Usage (from the repo root):  node scripts/build_followup_index.mjs
// No dependencies beyond Node itself.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(repoRoot, "frontend", "public", "data", "followups");
const outFile = join(dir, "index.json");

/** @type {Record<string, {afterVideo: number, latestAfterVideo?: string, noFollowupFound: boolean, statusAsOf?: string}>} */
const cases = {};
const problems = [];

const files = existsSync(dir)
  ? readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "index.json").sort()
  : [];

for (const file of files) {
  const id = file.slice(0, -".json".length);
  let data;
  try {
    data = JSON.parse(readFileSync(join(dir, file), "utf8"));
  } catch (err) {
    problems.push(`${file}: invalid JSON (${err.message})`);
    continue;
  }
  if (!data || typeof data !== "object" || data.id !== id) {
    problems.push(`${file}: "id" does not match the file name`);
    continue;
  }
  const events = Array.isArray(data.events) ? data.events : [];
  const after = events.filter((e) => e && e.afterVideo === true && typeof e.date === "string");
  const latestAfterVideo = after.map((e) => e.date).sort().at(-1);
  cases[id] = {
    afterVideo: after.length,
    ...(latestAfterVideo ? { latestAfterVideo } : {}),
    noFollowupFound: data.noFollowupFound === true,
    ...(typeof data.statusAsOf === "string" ? { statusAsOf: data.statusAsOf } : {}),
  };
}

// Always write, even with no research yet: an empty index correctly tells
// the UI that no case has a follow-up file.
mkdirSync(dir, { recursive: true });
writeFileSync(outFile, JSON.stringify({ cases }) + "\n");

const withAfter = Object.values(cases).filter((c) => c.afterVideo > 0).length;
console.log(
  `followup index: ${Object.keys(cases).length} researched, ${withAfter} with post-video developments`,
);
for (const p of problems) console.warn(`followup index: skipped ${p}`);
