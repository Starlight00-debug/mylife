import assert from "node:assert/strict";
import fs from "node:fs/promises";
const manifest = JSON.parse(
  await fs.readFile("dist/manifest.webmanifest", "utf8"),
);
assert.equal(manifest.start_url, "/mylife/");
assert.equal(manifest.scope, "/mylife/");
assert.equal(manifest.id, "/mylife/");
assert.ok(manifest.icons.every((i) => i.src.startsWith("/mylife/")));
const registration = await fs.readFile("dist/registerSW.js", "utf8");
assert.ok(registration.includes("/mylife/sw.js"));
assert.ok(registration.includes("/mylife/"));
const sw = await fs.readFile("dist/sw.js", "utf8");
assert.ok(sw.includes("/mylife/index.html"));
const html = await fs.readFile("dist/index.html", "utf8");
assert.ok(html.includes("/mylife/assets/"));
assert.ok(html.includes("/mylife/manifest.webmanifest"));
console.log(
  "PASS Pages base, manifest id/scope/start URL, icon paths, SW registration and offline navigation fallback",
);
