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
assert.ok(sw.includes("SKIP_WAITING"));
assert.ok(!sw.includes("local update regression revision"));
const html = await fs.readFile("dist/index.html", "utf8");
assert.ok(html.includes("/mylife/assets/"));
assert.ok(html.includes("/mylife/manifest.webmanifest"));
const jsFiles = (await fs.readdir("dist/assets")).filter((name) =>
  name.endsWith(".js"),
);
for (const name of jsFiles) {
  const js = await fs.readFile(`dist/assets/${name}`, "utf8");
  for (const removed of [
    "shortcuts://",
    "단축어 설정 방법",
    "우리 집, 바로 연결",
  ])
    assert.ok(!js.includes(removed), `Obsolete feature remains in ${name}`);
}
console.log(
  "PASS Pages base, manifest id/scope/start URL, icon paths, SW registration and offline navigation fallback",
);
