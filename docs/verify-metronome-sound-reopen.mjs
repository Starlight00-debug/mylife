import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const browser = await chromium.launch(),
  context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
const app = "https://starlight00-debug.github.io/mylife/",
  result = {
    app,
    deployedCommit: "ac8ec7a99cc75c0332b2c486d08a3ec161bfeea2",
    at: new Date().toISOString(),
    errors: [],
  };
let page = await context.newPage();
const piano = () =>
  page.getByRole("navigation").getByRole("button").nth(2).click();
const tables = async (seed) =>
  page.evaluate(async (seed) => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
    });
    if (seed)
      await new Promise((resolve) => {
        const tx = db.transaction(Object.keys(seed), "readwrite");
        for (const [n, rows] of Object.entries(seed)) {
          const t = tx.objectStore(n);
          t.clear();
          rows.forEach((r) => t.put(r));
        }
        tx.oncomplete = resolve;
      });
    const out = {};
    for (const n of db.objectStoreNames)
      out[n] = await new Promise((resolve) => {
        const r = db.transaction(n).objectStore(n).getAll();
        r.onsuccess = () => resolve(r.result);
      });
    db.close();
    return out;
  }, seed);
try {
  page.on("pageerror", (e) => result.errors.push(e.message));
  await page.goto(app);
  await piano();
  await page.waitForFunction(
    () => document.querySelector(".metro-controls")?.disabled === false,
  );
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const fixture = JSON.parse(
    await fs.readFile("docs/removal-upgrade-results.json", "utf8"),
  ).after.tables;
  await tables(fixture);
  await page.reload();
  await piano();
  await page.waitForFunction(
    () => document.querySelector(".metro-controls")?.disabled === false,
  );
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.getByLabel("메트로놈 음량", { exact: true }).fill("0");
  await page.getByRole("button", { name: "종소리", exact: true }).click();
  const bpm = page.getByLabel("템포 (BPM)", { exact: true });
  await bpm.fill("137");
  await bpm.press("Enter");
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
    });
    const rows = await new Promise((resolve) => {
      const r = db.transaction("settings").objectStore("settings").getAll();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    const v = JSON.parse(
      rows.find((r) => r.key === "metronome")?.value ?? "{}",
    );
    return v.sound === "bell" && v.bpm === 137 && v.volume === 0;
  });
  result.commitConfirmed = true;
  await context.setOffline(true);
  await page.close();
  page = await context.newPage();
  await page.goto(app);
  await piano();
  await page.waitForFunction(
    () => document.querySelector(".metro-controls")?.disabled === false,
  );
  assert.equal(
    await page
      .getByRole("button", { name: "종소리", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  assert.equal(
    await page.getByLabel("템포 (BPM)", { exact: true }).inputValue(),
    "137",
  );
  const after = await tables();
  after.settings = after.settings.filter((r) => r.key !== "metronome");
  assert.deepEqual(after, fixture);
  result.recordsPreserved = 14;
  result.offlineSound = "bell";
  result.offlineBpm = 137;
  await page
    .getByRole("button", { name: "종소리", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "docs/metronome-sound-final-screenshots/offline-reopen-verified.png",
  });
  assert.deepEqual(result.errors, []);
  console.log(
    "PASS confirmed DB commit, offline bell/BPM reopening and 14 preserved records",
  );
} catch (e) {
  result.failure = String(e.message);
  throw e;
} finally {
  await fs.writeFile(
    "docs/metronome-sound-reopen.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  await context.close();
  await browser.close();
}
