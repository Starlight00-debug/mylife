import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { watch } from "node:fs";

const app = "https://starlight00-debug.github.io/mylife/";
const scope = "https://www.googleapis.com/auth/drive.appdata";
const expected = process.env.VITE_GOOGLE_CLIENT_ID?.trim();
assert.ok(
  expected,
  "Provide the approved repository variable in the environment; value is not logged.",
);
const signal = "docs/drive-client-deploy-ready.local";
const output = "docs/drive-client-browser.json";
const popupOnly = process.argv.includes("--popup-only");
const configuredBaseline = process.argv.includes("--configured-baseline");
await fs.mkdir("docs/drive-client-screenshots", { recursive: true });
if (!popupOnly) await fs.rm(signal, { force: true });
let result = {
  app,
  startedAt: new Date().toISOString(),
  checks: [],
  errors: [],
  authorizationCompleted: false,
  accountSelectionPerformed: false,
  consentPerformed: false,
  driveBackupRestorePerformed: false,
};
if (popupOnly) {
  const previous = JSON.parse(await fs.readFile(output, "utf8"));
  result = {
    ...previous,
    popupRetestedAt: new Date().toISOString(),
    popupVerificationDeployment: {
      publicCommit:
        process.env.DEPLOYED_COMMIT ?? previous.deployment?.publicCommit,
      workflowRun:
        process.env.WORKFLOW_RUN_URL ?? previous.deployment?.workflowRun,
    },
    initialProbeIssue:
      "The type=email selector did not match the visible Google identifier form; corrected without entering any value.",
    errors: [],
  };
  delete result.failure;
  delete result.popup;
  delete result.oauthRequests;
  result.checks = result.checks.filter(
    (name) =>
      !name.startsWith("Real Google") && !name.startsWith("Actual OAuth"),
  );
}
const browser = await chromium.launch({ headless: true });
const viewport = { width: 390, height: 844 };
const check = (name) => {
  result.checks.push(name);
  console.log("PASS", name);
};
const snapshot = (page, fixtures = null) =>
  page.evaluate(async (fixtures) => {
    const req = indexedDB.open("mylife");
    const db = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const names = [...db.objectStoreNames];
    if (fixtures)
      await new Promise((resolve, reject) => {
        const tx = db.transaction(names, "readwrite");
        for (const name of names) {
          const store = tx.objectStore(name);
          store.clear();
          for (const row of fixtures[name]) store.put(row);
        }
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    const tables = {};
    await new Promise((resolve, reject) => {
      const tx = db.transaction(names, "readonly");
      for (const name of names) {
        const r = tx.objectStore(name).getAll();
        r.onsuccess = () => {
          tables[name] = r.result;
        };
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    const version = db.version;
    db.close();
    return { version, tables };
  }, fixtures);
const counts = (value) =>
  Object.fromEntries(
    Object.entries(value.tables).map(([name, rows]) => [name, rows.length]),
  );
try {
  if (!popupOnly) {
    const stateContext = await browser.newContext({
      viewport,
      isMobile: true,
      hasTouch: true,
    });
    let page = await stateContext.newPage();
    page.on("pageerror", (e) => result.errors.push(e.message));
    await page.goto(app);
    await page.getByRole("navigation").waitFor();
    assert.equal(
      await page.getByRole("navigation").getByRole("button").count(),
      3,
    );
    await page.getByRole("button", { name: "설정", exact: true }).click();
    if (configuredBaseline) {
      await page
        .getByRole("button", { name: "Google 연결", exact: true })
        .waitFor();
    } else {
      await page
        .getByText("구글 클라이언트 ID가 설정되지 않음", { exact: true })
        .waitFor();
    }
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    // These are generated fixtures from the prior isolated migration test, never user data.
    const fixtures = JSON.parse(
      await fs.readFile("docs/removal-upgrade-results.json", "utf8"),
    ).after.tables;
    await snapshot(page, fixtures);
    await page.reload();
    await page.getByRole("navigation").waitFor();
    const before = await snapshot(page);
    assert.equal(before.version, 30);
    result.before = { version: before.version, recordCounts: counts(before) };
    check(
      "Prepared separate pre-deployment v3 profile with synthetic gym, golf and piano records",
    );
    await fs.writeFile(
      "docs/drive-client-profile-ready.local",
      JSON.stringify({ ready: true, at: new Date().toISOString() }) + "\n",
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
          /* Not signaled yet. */
        }
      };
      const watcher = watch("docs", () => {
        void read();
      });
      void read();
    });
    await page.evaluate(async () => {
      await (
        await navigator.serviceWorker.getRegistration("/mylife/")
      ).update();
    });
    if (configuredBaseline) {
      // Audit-only releases may leave the app bundle and active SW unchanged.
      await page.reload();
      await page.getByRole("navigation").waitFor();
    } else {
      await page
        .getByRole("button", { name: "앱 업데이트", exact: true })
        .waitFor({ timeout: 90000 });
      page.once("dialog", (dialog) => dialog.accept());
      await Promise.all([
        page.waitForEvent("load"),
        page.getByRole("button", { name: "앱 업데이트", exact: true }).click(),
      ]);
    }
    await page.getByRole("button", { name: "설정", exact: true }).click();
    await page
      .getByRole("button", { name: "Google 연결", exact: true })
      .waitFor();
    assert.equal(
      await page
        .getByText("구글 클라이언트 ID가 설정되지 않음", { exact: true })
        .count(),
      0,
    );
    const after = await snapshot(page);
    assert.deepEqual(after, before);
    result.after = {
      version: after.version,
      recordCounts: counts(after),
      allRecordsExactlyPreserved: true,
    };
    await page.screenshot({
      path: "docs/drive-client-screenshots/1-configured-settings.png",
    });
    check(
      configuredBaseline
        ? "Audit-only deployment retains configured Google connection and every existing record"
        : "User-approved PWA update enables Google connection and preserves every existing record",
    );
    const manifest = await page.evaluate(
      async () => await (await fetch("/mylife/manifest.webmanifest")).json(),
    );
    assert.equal(manifest.scope, "/mylife/");
    assert.equal(manifest.start_url, "/mylife/");
    await stateContext.setOffline(true);
    await page.close();
    page = await stateContext.newPage();
    page.on("pageerror", (e) => result.errors.push(e.message));
    await page.goto(app);
    await page.getByRole("navigation").waitFor();
    assert.equal(
      await page.getByRole("navigation").getByRole("button").count(),
      3,
    );
    assert.deepEqual(await snapshot(page), before);
    await page.screenshot({
      path: "docs/drive-client-screenshots/2-offline-records-preserved.png",
    });
    check(
      "Three tabs, /mylife/ manifest/SW and offline reopening retain all records",
    );
    await stateContext.close();
  }

  // A new context guarantees no account cookies or previously signed-in session.
  const context = await browser.newContext({
    viewport,
    locale: "en-US",
    isMobile: true,
    hasTouch: true,
  });
  result.oauthContext = {
    fresh: true,
    googleCookiesBefore: (await context.cookies("https://accounts.google.com"))
      .length,
  };
  assert.equal(result.oauthContext.googleCookiesBefore, 0);
  const requests = [];
  context.on("request", (request) => {
    try {
      const u = new URL(request.url());
      if (
        u.hostname !== "accounts.google.com" ||
        !u.pathname.includes("/o/oauth2/") ||
        !u.searchParams.has("scope")
      )
        return;
      const scopes = (u.searchParams.get("scope") ?? "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      const safe = new URL(u.origin + u.pathname);
      for (const key of [
        "response_type",
        "scope",
        "prompt",
        "include_granted_scopes",
        "origin",
      ])
        if (u.searchParams.has(key))
          safe.searchParams.set(key, u.searchParams.get(key));
      safe.searchParams.set("client_id", "[APPROVED_ID_REDACTED]");
      requests.push({
        sanitizedUrl: safe.href,
        scopes,
        clientIdMatchesApproved: u.searchParams.get("client_id") === expected,
      });
    } catch {
      /* Non-URL browser internals are irrelevant. */
    }
  });
  const main = await context.newPage();
  main.on("pageerror", (e) => result.errors.push(e.message));
  await main.goto(app);
  await main.getByRole("button", { name: "설정", exact: true }).click();
  await main
    .getByRole("button", { name: "Google 연결", exact: true })
    .waitFor();
  await main.waitForFunction(
    () => !!window.google?.accounts?.oauth2?.initTokenClient,
  );
  const [popup] = await Promise.all([
    main.waitForEvent("popup"),
    main.getByRole("button", { name: "Google 연결", exact: true }).click(),
  ]);
  await popup.waitForLoadState("domcontentloaded");
  await popup.waitForFunction(
    () => document.body?.innerText.trim().length > 30,
  );
  await popup
    .locator(
      'input[name="identifier"], input[autocomplete="username"], input[type="email"], #identifierId',
    )
    .filter({ visible: true })
    .first()
    .waitFor({ state: "visible", timeout: 15000 })
    .catch(() => {});
  const text = await popup.locator("body").innerText();
  const popupUrl = new URL(popup.url());
  const codes = [
    "origin_mismatch",
    "invalid_client",
    "redirect_uri_mismatch",
    "invalid_request",
    "access_denied",
    "disallowed_useragent",
  ].filter((code) => (text + " " + popupUrl.href).includes(code));
  let nested = popupUrl,
    windowScopes = [];
  for (let depth = 0; depth < 5; depth++) {
    if (nested.searchParams.has("scope")) {
      windowScopes = (nested.searchParams.get("scope") ?? "")
        .split(/\s+/)
        .filter(Boolean);
      break;
    }
    const next =
      nested.searchParams.get("continue") ??
      nested.searchParams.get("redirect_uri");
    if (!next) break;
    try {
      nested = new URL(next);
    } catch {
      break;
    }
  }
  result.oauthRequests = requests;
  assert.ok(requests.length > 0, "No actual OAuth request observed");
  for (const request of requests) {
    assert.ok(
      request.clientIdMatchesApproved,
      "Client ID mismatch; values withheld",
    );
    assert.deepEqual(request.scopes, [scope]);
    assert.equal(
      new URL(request.sanitizedUrl).searchParams.get("include_granted_scopes"),
      "false",
    );
  }
  const email = popup
    .locator(
      'input[name="identifier"], input[autocomplete="username"], input[type="email"], #identifierId',
    )
    .filter({ visible: true })
    .first();
  result.popup = {
    opened: true,
    origin: popupUrl.origin,
    path: popupUrl.pathname,
    detectedErrorCodes: codes,
    signInTextVisible: /Sign in|Choose an account|로그인/i.test(text),
    emailFieldVisible: await email.isVisible(),
    identifierInputType: (await email.isVisible())
      ? await email.getAttribute("type")
      : null,
    emailFieldEmpty: (await email.isVisible())
      ? (await email.inputValue()) === ""
      : null,
    nestedUrlScopes: windowScopes,
    nestedIncludeGrantedScopes: nested.searchParams.get(
      "include_granted_scopes",
    ),
    permissionConsentScreenVerified: false,
  };
  if (
    !text.includes(expected) &&
    !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(text)
  )
    await popup.screenshot({
      path: "docs/drive-client-screenshots/3-google-sign-in-popup.png",
    });
  else
    result.popup.screenshotOmitted = "Potential ID or email text; not copied";
  assert.ok(
    !codes.includes("origin_mismatch") && !codes.includes("invalid_client"),
    "Google configuration error detected; sensitive details withheld",
  );
  assert.ok(
    result.popup.signInTextVisible && result.popup.emailFieldVisible,
    "A normal unsigned-in login form was not observable",
  );
  assert.equal(result.popup.nestedIncludeGrantedScopes, "false");
  check(
    "Real Google sign-in popup opens in a fresh unsigned-in context without origin_mismatch or invalid_client",
  );
  check(
    "Actual OAuth request and popup URL disable cumulative grants and use only drive.appdata; no account or consent action performed",
  );
  await popup.close();
  await context.close();
  assert.deepEqual(result.errors, []);
  result.unverified = [
    "Actual login, account selection, consent, returned token scopes, and Drive backup/restore were deliberately not performed.",
    "The permission list after authentication was not visible because the test stopped at the unsigned-in login form.",
  ];
} catch (error) {
  result.failure = String(error?.message ?? error).replaceAll(
    expected,
    "[APPROVED_ID_REDACTED]",
  );
  throw new Error(result.failure);
} finally {
  await fs.writeFile(
    output,
    JSON.stringify(result, null, 2).replaceAll(
      expected,
      "[APPROVED_ID_REDACTED]",
    ) + "\n",
  );
  await browser.close();
}
