import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const dir = "docs/numbers27-evidence",
  state = "node_modules/.tmp/numbers27-upgrade.local";
const mode = process.argv[2];
const expectedAsset = process.env.EXPECTED_ASSET;
const context = await chromium.launchPersistentContext(
  "node_modules/.tmp/numbers27-upgrade-profile",
  {
    headless: true,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
);
const page = context.pages()[0] ?? (await context.newPage());
page.on("dialog", (dialog) => dialog.accept());
const url = "https://starlight00-debug.github.io/mylife/";
const records = () =>
  page.evaluate(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
    });
    const tables = {};
    for (const n of db.objectStoreNames)
      tables[n] = await new Promise((resolve) => {
        const r = db.transaction(n).objectStore(n).getAll();
        r.onsuccess = () => resolve(r.result);
      });
    db.close();
    return tables;
  });
try {
  await page.goto(url);
  await page.getByRole("navigation").waitFor();
  if (mode === "prepare") {
    const fixture = JSON.parse(
      await fs.readFile("docs/removal-upgrade-results.json", "utf8"),
    ).after.tables;
    await page.evaluate(async (tables) => {
      const db = await new Promise((resolve) => {
        const r = indexedDB.open("mylife");
        r.onsuccess = () => resolve(r.result);
      });
      const tx = db.transaction(Object.keys(tables), "readwrite");
      for (const [n, rows] of Object.entries(tables)) {
        tx.objectStore(n).clear();
        for (const row of rows) tx.objectStore(n).put(row);
      }
      await new Promise((resolve) => (tx.oncomplete = resolve));
      db.close();
    }, fixture);
    await page.reload();
    await page.evaluate(async () => await navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await fs.writeFile(
      state,
      JSON.stringify({
        before: await records(),
        asset: await page.locator('script[type="module"]').getAttribute("src"),
        at: new Date().toISOString(),
      }),
    );
    console.log(
      "Prepared old live version and example records in isolated persistent Chromium profile.",
    );
  } else {
    const previous = JSON.parse(await fs.readFile(state, "utf8"));
    await page.evaluate(async () => {
      const r = await navigator.serviceWorker.ready;
      await r.update();
    });
    // Existing app's PWA update prompt may require its normal user-facing confirmation.
    for (let i = 0; i < 6; i++) {
      const update = page
        .getByRole("button", { name: /업데이트|새로고침/ })
        .filter({ visible: true });
      if (await update.count()) await update.first().click();
      try {
        await page.reload();
      } catch (error) {
        if (!error.message.includes("ERR_ABORTED")) throw error;
        await page.waitForLoadState("domcontentloaded");
      }
      if (
        expectedAsset
          ? (await page
              .locator('script[type="module"]')
              .getAttribute("src")) === expectedAsset
          : await page.locator(".metro-tempo input[placeholder]").count()
      )
        break;
      await page.waitForTimeout(1500);
    }
    await page
      .locator(".metro-tempo input[placeholder]")
      .waitFor({ state: "attached" });
    const asset = await page
      .locator('script[type="module"]')
      .getAttribute("src");
    assert.notEqual(asset, previous.asset);
    if (expectedAsset) assert.equal(asset, expectedAsset);
    assert.deepEqual(await records(), previous.before);
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await page.locator(".settings-credit").waitFor();
    await context.close();
    const reopened = await chromium.launchPersistentContext(
      "node_modules/.tmp/numbers27-upgrade-profile",
      { headless: true, viewport: { width: 390, height: 844 } },
    );
    await reopened.setOffline(true);
    const offline = reopened.pages()[0] ?? (await reopened.newPage());
    await offline.goto(url);
    await offline
      .locator(".metro-tempo input[placeholder]")
      .waitFor({ state: "attached" });
    const preserved = await offline.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const r = indexedDB.open("mylife");
        r.onsuccess = () => resolve(r.result);
      });
      const tables = {};
      for (const n of db.objectStoreNames)
        tables[n] = await new Promise((resolve) => {
          const r = db.transaction(n).objectStore(n).getAll();
          r.onsuccess = () => resolve(r.result);
        });
      db.close();
      return tables;
    });
    assert.deepEqual(preserved, previous.before);
    await fs.writeFile(
      `${dir}/deployed-upgrade.json`,
      JSON.stringify(
        {
          url,
          at: new Date().toISOString(),
          oldAsset: previous.asset,
          newAsset: asset,
          allRecordsByteEqual: true,
          tables: Object.fromEntries(
            Object.entries(preserved).map(([n, rows]) => [n, rows.length]),
          ),
          persistentBrowserRestartOffline: "passed",
        },
        null,
        2,
      ),
    );
    await reopened.close();
    console.log(
      "PASS deployed update, unchanged existing records/settings and offline browser-process restart.",
    );
  }
} finally {
  await context.close();
}
