import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { watch } from "node:fs";

// Start before deployment, then signal only after Actions successfully deploys.
// All records belong to this isolated synthetic browser profile.
const url = "https://starlight00-debug.github.io/mylife/";
const signal = "docs/removal-deploy-ready.local";
await fs.mkdir("docs/removal-screenshots", { recursive: true });
await fs.rm(signal, { force: true });
const result = {
  url,
  startedAt: new Date().toISOString(),
  checks: [],
  errors: [],
};
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
let page = await context.newPage();
const attach = (p) => p.on("pageerror", (e) => result.errors.push(e.message));
attach(page);
const check = (name) => {
  result.checks.push(name);
  console.log("PASS", name);
};
try {
  await page.goto(url);
  await page.getByRole("navigation").waitFor();
  assert.equal(
    await page.getByRole("navigation").getByRole("button").count(),
    4,
  );
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  result.before = await page.evaluate(async () => {
    const open = indexedDB.open("mylife");
    const db = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const base = () => {
      const now = new Date().toISOString();
      return {
        id: crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
    };
    const exercise = {
      ...base(),
      name: "업데이트 검증 운동",
      bodyPart: "하체",
      kind: "strength",
      restSec: 90,
    };
    const session = {
      ...base(),
      date: "2026-12-21",
      startedAt: new Date().toISOString(),
      endedAt: "",
      memo: "업데이트 보존 예시",
    };
    const piece = {
      ...base(),
      title: "업데이트 검증 곡",
      composer: "예시",
      status: "연습 중",
      targetBpm: 80,
    };
    const problem = {
      ...base(),
      title: "업데이트 검증 문제",
      category: "아이언",
      symptom: "예시",
      status: "open",
      openedAt: "2026-12-21",
      solvedAt: null,
    };
    const solution = {
      ...base(),
      problemId: problem.id,
      content: "업데이트 검증 해결책",
      source: "예시",
      effect: "good",
    };
    const practice = {
      ...base(),
      date: "2026-12-21",
      place: "연습장",
      minutes: 25,
      balls: [],
      memo: "업데이트 보존 예시",
    };
    const fixtures = {
      exercises: [exercise],
      gymSessions: [session],
      gymSets: [
        {
          ...base(),
          sessionId: session.id,
          exerciseId: exercise.id,
          order: 0,
          weightKg: 60,
          reps: 10,
          done: true,
          durationMin: 0,
          distanceKm: 0,
        },
      ],
      pianoPieces: [piece],
      pianoPractices: [
        {
          ...base(),
          date: "2026-12-21",
          pieceIds: [piece.id],
          minutes: 20,
          bpm: 80,
          focus: "예시",
          rating: 4,
          memo: "보존",
        },
      ],
      golfProblems: [problem],
      golfSolutions: [solution],
      golfPractices: [practice],
      golfPracticeItems: [
        {
          ...base(),
          practiceId: practice.id,
          problemId: problem.id,
          solutionId: solution.id,
          result: "better",
          memo: "보존",
        },
      ],
    };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(Object.keys(fixtures), "readwrite");
      for (const [name, rows] of Object.entries(fixtures))
        for (const row of rows) tx.objectStore(name).put(row);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    const tables = {};
    await new Promise((resolve, reject) => {
      const tx = db.transaction([...db.objectStoreNames], "readonly");
      for (const name of db.objectStoreNames) {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => {
          tables[name] = req.result;
        };
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    const version = db.version;
    db.close();
    const cacheEntries = {};
    for (const key of await caches.keys())
      cacheEntries[key] = (await (await caches.open(key)).keys()).map(
        (r) => r.url,
      );
    return {
      version,
      tables,
      cacheEntries,
      script: document.querySelector('script[type="module"]').src,
      sw: navigator.serviceWorker.controller.scriptURL,
    };
  });
  assert.equal(result.before.version, 20);
  assert.ok(result.before.tables.deviceButtons.length);
  await page.reload();
  await page.getByRole("navigation").waitFor();
  await page.screenshot({
    path: "docs/removal-screenshots/upgrade-before-four-tabs.png",
  });
  check(
    "Existing live v2/four-tab PWA loaded with synthetic gym, piano, golf and device data",
  );
  await fs.writeFile(
    "docs/removal-upgrade-prepared.local",
    JSON.stringify({
      prepared: true,
      at: new Date().toISOString(),
      oldScript: result.before.script,
    }) + "\n",
  );
  console.log("WAITING for successful deployment signal");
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
        const value = JSON.parse(await fs.readFile(signal, "utf8"));
        if (value.deployed) {
          clearTimeout(timeout);
          watcher.close();
          resolve(value);
        }
      } catch {
        /* Signal has not been written yet. */
      }
    };
    const watcher = watch("docs", () => {
      void read();
    });
    void read();
  });
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration("/mylife/");
    await reg.update();
  });
  await page.waitForFunction(
    async () =>
      !!(await navigator.serviceWorker.getRegistration("/mylife/"))?.waiting,
    {},
    { timeout: 90000 },
  );
  assert.equal(
    await page.getByRole("navigation").getByRole("button").count(),
    4,
  );
  check(
    "Updated SW waits while the existing page stays open; no forced loss of unsaved input",
  );
  await page.close();
  await new Promise((resolve) => setTimeout(resolve, 1000));
  page = await context.newPage();
  attach(page);
  await page.goto(url);
  await page.waitForFunction(
    () => document.querySelectorAll("nav button").length === 3,
  );
  result.after = await page.evaluate(async () => {
    const open = indexedDB.open("mylife");
    const db = await new Promise((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tables = {};
    await new Promise((resolve, reject) => {
      const tx = db.transaction([...db.objectStoreNames], "readonly");
      for (const name of db.objectStoreNames) {
        const req = tx.objectStore(name).getAll();
        req.onsuccess = () => {
          tables[name] = req.result;
        };
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    const version = db.version;
    db.close();
    const cacheEntries = {};
    for (const key of await caches.keys())
      cacheEntries[key] = (await (await caches.open(key)).keys()).map(
        (r) => r.url,
      );
    return {
      version,
      tables,
      cacheEntries,
      script: document.querySelector('script[type="module"]').src,
      sw: navigator.serviceWorker.controller?.scriptURL,
    };
  });
  assert.equal(result.after.version, 30);
  assert.ok(!("deviceButtons" in result.after.tables));
  const expected = structuredClone(result.before.tables);
  delete expected.deviceButtons;
  expected.settings = expected.settings.filter(
    (s) => s.key !== "favoriteDeviceIds",
  );
  assert.deepEqual(result.after.tables, expected);
  assert.notEqual(result.after.script, result.before.script);
  const cached = Object.values(result.after.cacheEntries).flat();
  assert.ok(!cached.includes(result.before.script));
  assert.ok(cached.includes(result.after.script));
  check(
    "After closing the old client, three-tab v3 activates and removes old JS from precache",
  );
  check(
    "All gym, piano, golf, timestamps, IDs and other preferences survive; only obsolete data is removed",
  );
  await page.screenshot({
    path: "docs/removal-screenshots/upgrade-after-three-tabs.png",
  });
  await context.setOffline(true);
  await page.close();
  page = await context.newPage();
  attach(page);
  await page.goto(url);
  await page.waitForFunction(
    () => document.querySelectorAll("nav button").length === 3,
  );
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "운동", exact: true })
    .click();
  await page.getByText("기록 편집 →", { exact: true }).waitFor();
  await page.getByRole("button", { name: "＋ 헬스 기록", exact: true }).click();
  await page.getByRole("button", { name: "＋ 러닝", exact: true }).click();
  await page
    .getByLabel("러닝 1 시간", { exact: true })
    .filter({ visible: true })
    .fill("12");
  await page
    .getByLabel("러닝 1 거리", { exact: true })
    .filter({ visible: true })
    .fill("1");
  await page
    .getByLabel("러닝 1 완료", { exact: true })
    .filter({ visible: true })
    .check();
  await page.getByRole("button", { name: "운동 저장", exact: true }).click();
  await page.getByText("운동을 기록했어요.", { exact: true }).waitFor();
  await page.reload();
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "운동", exact: true })
    .click();
  await page.getByText("기록 편집 →", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("기록 편집 →", { exact: true }).count(), 2);
  await page.screenshot({
    path: "docs/removal-screenshots/upgrade-offline-saved.png",
  });
  check(
    "Updated installed profile reopens offline and preserves both migrated and newly saved records after reload",
  );
  assert.deepEqual(result.errors, []);
} catch (e) {
  result.failure = e.stack;
  await page.screenshot({
    path: "docs/removal-screenshots/upgrade-failure.png",
    fullPage: true,
  });
  throw e;
} finally {
  await fs.writeFile(
    "docs/removal-upgrade-results.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  await browser.close();
}
