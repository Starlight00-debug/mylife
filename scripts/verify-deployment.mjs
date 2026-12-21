import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const url =
  process.env.DEPLOYMENT_URL ?? "https://starlight00-debug.github.io/mylife/";
const result = {
  url,
  runAt: new Date().toISOString(),
  deployedCommit: process.env.DEPLOYED_COMMIT ?? "",
  workflowRun: process.env.WORKFLOW_RUN_URL ?? "",
  checks: [],
  errors: [],
};
await fs.mkdir("docs/pages-screenshots", { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
});
let page = await context.newPage();
const listen = (p) => p.on("pageerror", (e) => result.errors.push(e.message));
listen(page);
const check = (name) => {
  result.checks.push(name);
  console.log("PASS", name);
};
try {
  const response = await page.goto(url, { waitUntil: "networkidle" });
  assert.equal(response.status(), 200);
  await page.getByRole("heading", { name: /나를 위한/ }).waitFor();
  assert.equal(
    await page.getByRole("navigation").getByRole("button").count(),
    3,
  );
  assert.equal(
    await page.getByRole("button", { name: "기기", exact: true }).count(),
    0,
  );
  assert.equal(
    await page.getByText("우리 집, 바로 연결", { exact: true }).count(),
    0,
  );
  check("Public HTTPS app loads with HTTP 200 at /mylife/ and only three tabs");
  for (const [index, tab] of ["홈", "운동", "피아노"].entries()) {
    await page
      .getByRole("navigation")
      .getByRole("button", { name: tab, exact: true })
      .click();
    await page.screenshot({
      path: `docs/pages-screenshots/${index + 1}-${["home", "workout", "piano"][index]}-390x844.png`,
    });
  }
  check("All three deployed tabs render at 390x844");
  await page.getByRole("button", { name: "설정", exact: true }).click();
  await page
    .getByText("구글 클라이언트 ID가 설정되지 않음", { exact: true })
    .waitFor();
  await page.screenshot({
    path: "docs/pages-screenshots/5-google-id-empty.png",
  });
  check("Deployed backup screen confirms empty Google client ID");
  const pwa = await page.evaluate(async () => {
    const manifestResponse = await fetch(
      new URL("manifest.webmanifest", location.href),
      { cache: "no-store" },
    );
    const manifest = await manifestResponse.json();
    await navigator.serviceWorker.ready;
    const registrations = await navigator.serviceWorker.getRegistrations();
    const swResponse = await fetch(new URL("sw.js", location.href), {
      cache: "no-store",
    });
    return {
      manifestStatus: manifestResponse.status,
      manifest,
      registrations: registrations.map((r) => ({
        scope: r.scope,
        active: r.active?.scriptURL,
      })),
      swStatus: swResponse.status,
      swContainsFallback: (await swResponse.text()).includes(
        "/mylife/index.html",
      ),
      secure: isSecureContext,
      icons: await Promise.all(
        manifest.icons.map(async (i) => {
          const response = await fetch(i.src);
          const bitmap = await createImageBitmap(await response.blob());
          return {
            src: i.src,
            status: response.status,
            width: bitmap.width,
            height: bitmap.height,
          };
        }),
      ),
    };
  });
  result.pwa = pwa;
  assert.equal(pwa.manifestStatus, 200);
  assert.equal(pwa.swStatus, 200);
  assert.ok(pwa.secure && pwa.swContainsFallback);
  assert.equal(pwa.manifest.scope, "/mylife/");
  assert.equal(pwa.manifest.start_url, "/mylife/");
  assert.equal(pwa.manifest.id, "/mylife/");
  assert.ok(
    pwa.registrations.some(
      (r) => r.scope === url && r.active === new URL("sw.js", url).href,
    ),
  );
  assert.ok(
    pwa.icons.every((i) => i.status === 200 && i.src.startsWith("/mylife/")),
  );
  assert.ok(pwa.icons.some((i) => i.width === 192));
  assert.ok(pwa.icons.some((i) => i.width === 512));
  check(
    "Live manifest, icons and active service worker are correctly scoped to /mylife/",
  );
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() =>
    navigator.serviceWorker.controller?.scriptURL.endsWith("/mylife/sw.js"),
  );
  await page.getByRole("heading", { name: /나를 위한/ }).waitFor();
  check("Online reload renders app under the registered service worker");
  const cdp = await context.newCDPSession(page);
  await cdp.send("Page.enable");
  result.installability = await cdp.send("Page.getInstallabilityErrors");
  assert.deepEqual(result.installability.installabilityErrors, []);
  check("Chromium reports zero live installability errors");
  await context.setOffline(true);
  await page.close();
  page = await context.newPage();
  listen(page);
  await page.goto(url);
  await page.getByRole("heading", { name: /나를 위한/ }).waitFor();
  await page.screenshot({
    path: "docs/pages-screenshots/6-offline-reopened.png",
  });
  check(
    "After closing the loaded page, a new page reopens the deployed app offline",
  );
  await page
    .getByRole("navigation")
    .getByRole("button", { name: "운동", exact: true })
    .click();
  await page.getByRole("button", { name: "＋ 헬스 기록", exact: true }).click();
  await page.getByRole("button", { name: "＋ 러닝", exact: true }).click();
  await page
    .getByLabel("러닝 1 시간", { exact: true })
    .filter({ visible: true })
    .fill("10");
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
  await page.getByText("기록 편집 →", { exact: true }).waitFor();
  assert.equal(await page.getByText("기록 편집 →", { exact: true }).count(), 1);
  await page.screenshot({
    path: "docs/pages-screenshots/7-offline-saved-record.png",
  });
  check("Offline record remains in IndexedDB after another reload");
  assert.deepEqual(result.errors, []);
} catch (e) {
  result.failure = e.stack;
  await page.screenshot({
    path: "docs/pages-screenshots/failure.png",
    fullPage: true,
  });
  throw e;
} finally {
  await fs.writeFile(
    "docs/pages-live-results.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  await browser.close();
}

const safari = await webkit.launch({ headless: true });
try {
  const c = await safari.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const p = await c.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByRole("heading", { name: /나를 위한/ }).waitFor();
  for (const tab of ["운동", "피아노", "홈"])
    await p
      .getByRole("navigation")
      .getByRole("button", { name: tab, exact: true })
      .click();
  assert.deepEqual(errors, []);
  await p.screenshot({ path: "docs/pages-screenshots/8-webkit-live.png" });
  check("Windows WebKit mobile smoke passes on the public URL");
  await fs.writeFile(
    "docs/pages-live-results.json",
    JSON.stringify(result, null, 2) + "\n",
  );
} finally {
  await safari.close();
}
await fs.rm("docs/pages-screenshots/failure.png", { force: true });
