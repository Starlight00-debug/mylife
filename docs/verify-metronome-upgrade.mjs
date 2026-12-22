import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import { watch } from "node:fs";
import assert from "node:assert/strict";
const app = "https://starlight00-debug.github.io/mylife/";
const prefix = process.env.VERIFICATION_PREFIX ?? "metronome";
const soundUpgrade = process.env.SOUND_UPGRADE === "1";
const existingSound = process.env.SOUND_EXISTING === "1";
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const result = {
  app,
  startedAt: new Date().toISOString(),
  checks: [],
  errors: [],
};
let page = await context.newPage();
const snapshot = async (tables = null) =>
  page.evaluate(async (tables) => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    if (tables)
      await new Promise((resolve, reject) => {
        const tx = db.transaction(Object.keys(tables), "readwrite");
        for (const [name, rows] of Object.entries(tables)) {
          const store = tx.objectStore(name);
          store.clear();
          rows.forEach((r) => store.put(r));
        }
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    const out = {};
    for (const n of db.objectStoreNames)
      out[n] = await new Promise((resolve) => {
        const r = db.transaction(n).objectStore(n).getAll();
        r.onsuccess = () => resolve(r.result);
      });
    db.close();
    return out;
  }, tables);
const piano = () =>
  page
    .getByRole("navigation")
    .getByRole("button", { name: "피아노", exact: true })
    .click();
try {
  page.on("pageerror", (e) => result.errors.push(e.message));
  await page.goto(app);
  await piano();
  await page.getByLabel("템포 (BPM)", { exact: true }).waitFor();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const fixtures = JSON.parse(
    await fs.readFile("docs/removal-upgrade-results.json", "utf8"),
  ).after.tables;
  if (soundUpgrade)
    fixtures.settings.push({
      ...fixtures.settings[0],
      id: crypto.randomUUID(),
      key: "metronome",
      value: JSON.stringify({
        bpm: 95,
        meter: "6/8",
        rhythm: "dotted",
        volume: 0,
        custom: [],
        ...(existingSound ? { sound: "bell" } : {}),
      }),
    });
  const before = await snapshot(fixtures);
  if (existingSound) {
    await page.reload();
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
  }
  result.recordCounts = Object.fromEntries(
    Object.entries(before).map(([n, rows]) => [n, rows.length]),
  );
  await fs.writeFile(
    `docs/${prefix}-profile-ready.local`,
    JSON.stringify({ ready: true }) + "\n",
  );
  console.log(
    "WAITING: old deployed SW and synthetic records/settings prepared",
  );
  result.deployment = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => {
        watcher.close();
        reject(new Error("Deployment signal timed out"));
      },
      40 * 60 * 1000,
    );
    const read = async () => {
      try {
        const value = JSON.parse(
          await fs.readFile(`docs/${prefix}-deploy-ready.local`, "utf8"),
        );
        if (value.deployed) {
          clearTimeout(timeout);
          watcher.close();
          resolve(value);
        }
      } catch {
        /* Waiting. */
      }
    };
    const watcher = watch("docs", () => void read());
    void read();
  });
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration("/mylife/")).update();
  });
  const update = page.getByRole("button", { name: "앱 업데이트", exact: true });
  await update.waitFor({ timeout: 90000 });
  page.once("dialog", (d) => d.accept());
  await Promise.all([page.waitForEvent("load"), update.click()]);
  await piano();
  await page.waitForFunction(
    () => document.querySelector(".metro-controls")?.disabled === false,
  );
  assert.deepEqual(await snapshot(), before);
  if (soundUpgrade)
    assert.equal(
      await page
        .getByRole("button", {
          name: existingSound ? "종소리" : "우드블록",
          exact: true,
        })
        .getAttribute("aria-pressed"),
      "true",
    );
  result.checks.push(
    "User-approved PWA update from prior live version preserves every existing record exactly",
  );
  await context.setOffline(true);
  await page.close();
  page = await context.newPage();
  page.on("pageerror", (e) => result.errors.push(e.message));
  await page.goto(app);
  await piano();
  await page.waitForFunction(
    () => document.querySelector(".metro-controls")?.disabled === false,
  );
  const bpm = page.getByLabel("템포 (BPM)", { exact: true });
  if (soundUpgrade)
    await page.getByRole("button", { name: "종소리", exact: true }).click();
  await bpm.fill("137");
  await bpm.press("Tab");
  await bpm.press("Enter");
  await page.waitForFunction(async (soundUpgrade) => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
    });
    const rows = await new Promise((resolve) => {
      const r = db.transaction("settings").objectStore("settings").getAll();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    const value = JSON.parse(
      rows.find((s) => s.key === "metronome")?.value ?? "{}",
    );
    return value.bpm === 137 && (!soundUpgrade || value.sound === "bell");
  }, soundUpgrade);
  await page.close();
  page = await context.newPage();
  await page.goto(app);
  await piano();
  await page.waitForFunction(
    () => document.querySelector(".metro-controls")?.disabled === false,
  );
  assert.equal(
    await page.getByLabel("템포 (BPM)", { exact: true }).inputValue(),
    "137",
  );
  const after = await snapshot();
  after.settings = after.settings.filter((s) => s.key !== "metronome");
  const stableBefore = {
    ...before,
    settings: before.settings.filter((s) => s.key !== "metronome"),
  };
  assert.deepEqual(after, stableBefore);
  if (soundUpgrade) {
    assert.equal(
      await page
        .getByRole("button", { name: "종소리", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    result.checks.push(
      existingSound
        ? "Existing bell preference survives SW update and offline cold reopening"
        : "Old settings without sound open as woodblock; new bell selection persists through offline cold reopening",
    );
  }
  result.checks.push(
    "Offline cold reopening runs new metronome UI, persists new BPM and preserves all prior records",
  );
  await page.screenshot({
    path: `docs/${prefix}-screenshots/deployed-upgrade-offline-390x844.png`,
  });
  assert.deepEqual(result.errors, []);
} catch (e) {
  result.failure = String(e.message);
  throw e;
} finally {
  await fs.writeFile(
    `docs/${prefix}-upgrade.json`,
    JSON.stringify(result, null, 2) + "\n",
  );
  await context.close();
  await browser.close();
}
