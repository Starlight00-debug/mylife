import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const SUPPORTED_BROWSERS = new Set([
  "chromium",
  "webkit",
  "chrome",
  "msedge",
  "all",
]);

class BrowserLaunchError extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = "BrowserLaunchError";
  }
}

function isTruthyEnv(value) {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized !== "" && normalized !== "0" && normalized !== "false";
}

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return undefined;
}

function formatErrorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function firstErrorLine(error) {
  const message = formatErrorMessage(error);
  return (
    message
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? message
  );
}

function isMissingExecutableError(error) {
  const message = formatErrorMessage(error);
  return (
    /Executable doesn't exist at\b/i.test(message) ||
    /Chromium distribution ['"].+?['"] is not found\b/i.test(message)
  );
}

function warnBanner(title, lines) {
  const bar = "=".repeat(72);
  console.warn(`\n${bar}`);
  console.warn(`[WARNING] ${title}`);
  for (const line of lines) {
    console.warn(`  ${line}`);
  }
  console.warn(`${bar}\n`);
}

function reportLaunchFailure(browserName, policy, error) {
  const bar = "=".repeat(72);
  console.error(`\n${bar}`);
  console.error(`[ERROR] Failed to launch ${browserName}`);
  console.error(`  Policy: ${policy}`);
  console.error(`  Cause : ${formatErrorMessage(error)}`);
  console.error(`${bar}\n`);
}

function parseCliArgs(argv) {
  const parsed = {
    browser: undefined,
    channel: undefined,
    executablePath: undefined,
    chromiumExecutablePath: undefined,
    webkitExecutablePath: undefined,
    includeWebkit: false,
  };
  const readValue = (flag, inlineValue, index) => {
    const value = inlineValue !== undefined ? inlineValue : argv[index + 1];
    if (!value || value.startsWith("-")) {
      throw new Error(`Missing value for CLI option "${flag}".`);
    }
    return { value: value.trim(), consumedNext: inlineValue === undefined };
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--include-webkit" || arg === "--webkit") {
      parsed.includeWebkit = true;
      continue;
    }
    const eqIndex = arg.indexOf("=");
    const flag = eqIndex >= 0 ? arg.slice(0, eqIndex) : arg;
    const inlineValue = eqIndex >= 0 ? arg.slice(eqIndex + 1) : undefined;

    if (flag === "--browser") {
      const { value, consumedNext } = readValue(flag, inlineValue, i);
      parsed.browser = value;
      if (consumedNext) i += 1;
    } else if (flag === "--channel") {
      const { value, consumedNext } = readValue(flag, inlineValue, i);
      parsed.channel = value;
      if (consumedNext) i += 1;
    } else if (flag === "--executable-path") {
      const { value, consumedNext } = readValue(flag, inlineValue, i);
      parsed.executablePath = value;
      if (consumedNext) i += 1;
    } else if (flag === "--chromium-executable-path") {
      const { value, consumedNext } = readValue(flag, inlineValue, i);
      parsed.chromiumExecutablePath = value;
      if (consumedNext) i += 1;
    } else if (flag === "--webkit-executable-path") {
      const { value, consumedNext } = readValue(flag, inlineValue, i);
      parsed.webkitExecutablePath = value;
      if (consumedNext) i += 1;
    } else if (!arg.startsWith("-") && !parsed.browser) {
      parsed.browser = arg.trim();
    } else {
      throw new Error(
        `Unknown CLI argument "${arg}". Supported options: --browser, --channel, --executable-path, --chromium-executable-path, --webkit-executable-path, --include-webkit.`,
      );
    }
  }
  return parsed;
}

function parseBrowserConfig(argv, env) {
  const cli = parseCliArgs(argv);
  const isCI = isTruthyEnv(env.CI);
  const rawBrowser = firstNonEmpty(
    cli.browser,
    env.PLAYWRIGHT_BROWSER,
    env.BROWSER,
  );
  const explicitBrowser = rawBrowser?.toLowerCase();
  if (explicitBrowser && !SUPPORTED_BROWSERS.has(explicitBrowser)) {
    throw new Error(
      `Unsupported browser "${rawBrowser}". Expected one of: ${[...SUPPORTED_BROWSERS].join(", ")}.`,
    );
  }

  const explicitChannel = firstNonEmpty(
    cli.channel,
    env.PLAYWRIGHT_CHANNEL,
    env.BROWSER_CHANNEL,
    env.CHROMIUM_CHANNEL,
  );
  const genericExecutablePath = firstNonEmpty(
    cli.executablePath,
    env.PLAYWRIGHT_EXECUTABLE_PATH,
    env.BROWSER_EXECUTABLE_PATH,
  );
  const chromiumExecutablePath = firstNonEmpty(
    cli.chromiumExecutablePath,
    env.CHROMIUM_EXECUTABLE_PATH,
    explicitBrowser === "webkit" ? undefined : genericExecutablePath,
  );
  const webkitExecutablePath = firstNonEmpty(
    cli.webkitExecutablePath,
    env.WEBKIT_EXECUTABLE_PATH,
    explicitBrowser === "webkit" ? genericExecutablePath : undefined,
  );
  const includeWebkit = cli.includeWebkit || isTruthyEnv(env.INCLUDE_WEBKIT);

  const strictReasons = [];
  if (isCI) strictReasons.push(`CI=${env.CI}`);
  if (explicitBrowser) strictReasons.push(`browser=${explicitBrowser}`);
  if (explicitChannel) strictReasons.push(`channel=${explicitChannel}`);
  if (chromiumExecutablePath) {
    strictReasons.push(`chromiumExecutablePath=${chromiumExecutablePath}`);
  }
  if (webkitExecutablePath) {
    strictReasons.push(`webkitExecutablePath=${webkitExecutablePath}`);
  }
  if (includeWebkit) strictReasons.push("INCLUDE_WEBKIT");

  const chromiumChannel =
    explicitChannel ??
    (explicitBrowser === "chrome" || explicitBrowser === "msedge"
      ? explicitBrowser
      : undefined);

  const runChromium = explicitBrowser !== "webkit";
  const runWebkit =
    !explicitBrowser ||
    explicitBrowser === "all" ||
    explicitBrowser === "webkit" ||
    includeWebkit ||
    Boolean(webkitExecutablePath);

  const strictMode = strictReasons.length > 0;

  return {
    isCI,
    strictMode,
    strictReasons,
    allowChromiumFallback: !strictMode,
    allowWebkitSkip: !strictMode,
    chromiumChannel,
    chromiumExecutablePath,
    webkitExecutablePath,
    runChromium,
    runWebkit,
  };
}

const results = {
  runAt: new Date().toISOString(),
  url: baseURL,
  viewport: { width: 390, height: 844 },
  checks: [],
  warnings: [],
  errors: [],
};
const contextOptions = {
  viewport: results.viewport,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
  acceptDownloads: true,
};

async function launchChromiumTarget({ channel, executablePath }) {
  if (channel) {
    // Use a temporary persistent profile for installed Chromium channels
    // so PWA installability checks do not report "in-incognito".
    const userDataDir = await fs.mkdtemp(
      path.join(os.tmpdir(), "mylife-browser-"),
    );
    let context;
    try {
      context = await chromium.launchPersistentContext(userDataDir, {
        headless: true,
        channel,
        ...(executablePath ? { executablePath } : {}),
        ...contextOptions,
      });
    } catch (error) {
      await fs.rm(userDataDir, { recursive: true, force: true });
      throw error;
    }
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      return {
        context,
        page,
        cleanup: async () => {
          await context.close();
          await fs.rm(userDataDir, { recursive: true, force: true });
        },
      };
    } catch (error) {
      await context.close().catch(() => {});
      await fs.rm(userDataDir, { recursive: true, force: true });
      throw error;
    }
  }

  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    return {
      context,
      page,
      cleanup: () => browser.close(),
    };
  } catch (error) {
    await browser.close().catch(() => {});
    throw error;
  }
}

async function launchChromiumContext(config) {
  const primaryLabel = config.chromiumChannel
    ? `Chromium channel "${config.chromiumChannel}"`
    : config.chromiumExecutablePath
      ? `Chromium (${config.chromiumExecutablePath})`
      : "Playwright bundled Chromium";

  try {
    return await launchChromiumTarget({
      channel: config.chromiumChannel,
      executablePath: config.chromiumExecutablePath,
    });
  } catch (primaryError) {
    if (!config.allowChromiumFallback) {
      const policy = `Strict mode (${config.strictReasons.join(", ")}): browser fallback is disabled.`;
      reportLaunchFailure(primaryLabel, policy, primaryError);
      throw new BrowserLaunchError(
        `Failed to launch ${primaryLabel}.`,
        primaryError,
      );
    }

    if (!isMissingExecutableError(primaryError)) {
      const policy =
        "Local non-missing-executable launch error: fallback is only allowed when the browser executable is missing.";
      reportLaunchFailure(primaryLabel, policy, primaryError);
      throw new BrowserLaunchError(
        `Failed to launch ${primaryLabel}.`,
        primaryError,
      );
    }

    const skippedChannels = [];
    for (const channel of ["chrome", "msedge"]) {
      try {
        const launched = await launchChromiumTarget({ channel });
        const summary = `Playwright bundled Chromium was missing (${firstErrorLine(primaryError)}); fell back to Chromium channel "${channel}".`;
        results.warnings.push(summary);
        warnBanner(
          `BROWSER FALLBACK: Playwright Chromium -> channel "${channel}"`,
          [
            "Failed browser : Playwright bundled Chromium",
            `Failure reason : ${firstErrorLine(primaryError)}`,
            ...skippedChannels.map((entry) => `Skipped channel: ${entry}`),
            `Fallback target: Chromium channel "${channel}" (temporary persistent profile)`,
            "Note           : Local-only fallback because no browser was explicitly specified (disabled in CI).",
          ],
        );
        return launched;
      } catch (fallbackError) {
        if (!isMissingExecutableError(fallbackError)) {
          const policy =
            "Local non-missing-executable launch error: will not fall back to another browser.";
          reportLaunchFailure(
            `Chromium fallback channel "${channel}"`,
            policy,
            fallbackError,
          );
          throw new BrowserLaunchError(
            `Failed to launch Chromium fallback channel "${channel}".`,
            fallbackError,
          );
        }
        const reason = firstErrorLine(fallbackError);
        skippedChannels.push(`channel "${channel}" (${reason})`);
        console.warn(
          `[WARNING] Fallback Chromium channel "${channel}" executable is also missing: ${reason}`,
        );
      }
    }

    const policy =
      "Playwright bundled Chromium and all local fallback channels (chrome, msedge) are missing executables.";
    const combinedError = new Error(
      [
        `Playwright bundled Chromium: ${firstErrorLine(primaryError)}`,
        ...skippedChannels,
      ].join("\n"),
    );
    reportLaunchFailure("Chromium (all candidates)", policy, combinedError);
    throw new BrowserLaunchError(
      "No Chromium browser executable found.",
      combinedError,
    );
  }
}

async function launchWebkitBrowser(config) {
  const targetLabel = config.webkitExecutablePath
    ? `WebKit (${config.webkitExecutablePath})`
    : "Playwright bundled WebKit";
  try {
    return await webkit.launch({
      headless: true,
      ...(config.webkitExecutablePath
        ? { executablePath: config.webkitExecutablePath }
        : {}),
    });
  } catch (error) {
    if (config.allowWebkitSkip && isMissingExecutableError(error)) {
      const reason = firstErrorLine(error);
      const summary = `Skipped WebKit mobile smoke test because ${targetLabel} executable is missing (${reason}).`;
      results.warnings.push(summary);
      warnBanner("WEBKIT SKIPPED: WebKit mobile smoke test was NOT executed", [
        `Failed browser : ${targetLabel}`,
        `Failure reason : ${reason}`,
        "Note           : Local-only skip because no browser was explicitly specified (disabled in CI).",
        '                 Install WebKit with "npx playwright install webkit" or run with CI=true / INCLUDE_WEBKIT=1 to enforce.',
      ]);
      return null;
    }

    const policy = config.allowWebkitSkip
      ? "Local non-missing-executable launch error: skipping WebKit is only allowed when the WebKit executable is missing."
      : `Strict mode (${config.strictReasons.join(", ")}): skipping WebKit is disabled.`;
    reportLaunchFailure(targetLabel, policy, error);
    throw new BrowserLaunchError(`Failed to launch ${targetLabel}.`, error);
  }
}

async function main() {
  const config = parseBrowserConfig(process.argv.slice(2), process.env);
  await fs.mkdir("docs/screenshots", { recursive: true });

  if (config.runChromium) {
    const {
      context,
      page,
      cleanup: closeBrowser,
    } = await launchChromiumContext(config);
    page.on("pageerror", (e) => results.errors.push(e.message));
    const check = (name) => {
      results.checks.push(name);
      console.log("PASS", name);
    };
    const label = (name) =>
      page.getByLabel(name, { exact: true }).filter({ visible: true });
    const nav = async (name) =>
      page
        .getByRole("navigation", { name: "주 메뉴" })
        .getByRole("button", { name, exact: true })
        .click();
    try {
      await page.goto(baseURL);
      await page.getByRole("navigation").waitFor();
      assert.equal(
        await page.getByRole("navigation").getByRole("button").count(),
        5,
      );
      assert.equal(
        await page
          .getByRole("navigation")
          .getByRole("button", { name: "식단", exact: true })
          .count(),
        1,
      );
      assert.equal(
        await page.getByRole("button", { name: "기기", exact: true }).count(),
        0,
      );
      await page
        .getByRole("button", { name: "헬스 기록", exact: false })
        .first()
        .click();
      await page
        .getByRole("button", { name: "＋ 벤치프레스", exact: true })
        .click();
      await label("벤치프레스 1 무게").fill("60");
      await label("벤치프레스 1 횟수").fill("10");
      await label("벤치프레스 1 완료").check();
      await page
        .getByRole("button", { name: "휴식 시작", exact: true })
        .click();
      await nav("홈");
      await nav("운동");
      assert.equal(await label("벤치프레스 1 무게").inputValue(), "60");
      await page
        .getByRole("button", { name: "운동 저장", exact: true })
        .click();
      await page.getByText("600 kg · 총 볼륨", { exact: true }).waitFor();
      check(
        "Gym: create session, sets, done checkbox, rest countdown and volume",
      );
      await page
        .getByRole("button", { name: "＋ 헬스 기록", exact: true })
        .click();
      await page
        .getByRole("button", { name: "＋ 벤치프레스", exact: true })
        .click();
      await page
        .getByRole("button", { name: "이전 기록 불러오기", exact: true })
        .click();
      assert.equal(await label("벤치프레스 1 무게").inputValue(), "60");
      assert.equal(await label("벤치프레스 1 횟수").inputValue(), "10");
      await label("벤치프레스 1 완료").check();
      await page
        .getByRole("button", { name: "운동 저장", exact: true })
        .click();
      await label("종목 선택").selectOption({ label: "벤치프레스" });
      await page.getByRole("img", { name: "날짜별 추정 1RM 추이" }).waitFor();
      check("Gym: copy previous sets and display progression chart");
      await nav("홈");
      await page
        .getByRole("button", { name: "헬스 기록", exact: false })
        .first()
        .click();
      assert.equal(await label("벤치프레스 1 무게").count(), 0);
      page.once("dialog", (d) => d.accept());
      await page.getByRole("button", { name: "취소", exact: true }).click();
      check(
        "Drafts: keep unsaved entries across tabs; fresh quick-start has no previous session sets",
      );
      await page.screenshot({
        path: "docs/screenshots/02-workout-390x844.png",
        fullPage: false,
      });

      await nav("피아노");
      await page
        .getByRole("button", { name: "＋ 곡 추가", exact: true })
        .click();
      await label("곡명").fill("달빛 · Clair de lune");
      await label("작곡가").fill("Claude Debussy");
      await page.getByRole("button", { name: "곡 저장", exact: true }).click();
      await page.getByRole("button", { name: "시작", exact: true }).click();
      await page.waitForTimeout(1100);
      await page.getByRole("button", { name: "일시정지", exact: true }).click();
      await page
        .getByRole("button", { name: "끝내고 기록하기", exact: true })
        .click();
      await label("연습 시간 (분)").fill("20");
      await page
        .getByRole("checkbox", { name: "달빛 · Clair de lune", exact: true })
        .check();
      await label("집중한 부분").fill("12–20마디 왼손");
      await page
        .getByRole("button", { name: "연습 저장", exact: true })
        .click();
      await page
        .getByRole("button", { name: "메트로놈 시작", exact: true })
        .click();
      await page.waitForTimeout(300);
      await label("템포 (BPM)").fill("100");
      await label("박자").selectOption("6/8");
      await page.waitForTimeout(300);
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .click();
      check(
        "Piano: piece, timer start/pause/finish, practice and Web Audio metronome controls",
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: "docs/screenshots/03-piano-390x844.png",
        fullPage: false,
      });

      await nav("운동");
      await page.getByRole("button", { name: "골프", exact: true }).click();
      await page
        .getByRole("button", { name: "문제점 관리", exact: true })
        .click();
      await page
        .getByRole("button", { name: "＋ 문제점 추가", exact: true })
        .click();
      await label("문제점 제목").fill("드라이버 슬라이스");
      await label("증상 설명").fill("볼이 오른쪽으로 휘어짐");
      await page
        .getByRole("button", { name: "문제점 저장", exact: true })
        .click();
      await page
        .getByRole("button", { name: "＋ 해결책", exact: true })
        .click();
      await label("해결책 내용").fill("그립과 오른팔꿈치 확인");
      await label("출처 (레슨·영상·스스로 등)").fill("레슨");
      await label("해결책 효과").selectOption("good");
      await page
        .getByRole("button", { name: "해결책 저장", exact: true })
        .click();
      await page
        .getByRole("button", { name: "연습 기록", exact: true })
        .click();
      await page
        .getByRole("button", { name: "＋ 연습 기록", exact: true })
        .click();
      await page.getByRole("checkbox", { name: /드라이버 슬라이스/ }).check();
      await label("오늘 해본 해결책").selectOption({
        label: "그립과 오른팔꿈치 확인",
      });
      await label("오늘의 결과").selectOption("better");
      await label("해결책 시도와 결과 메모").fill("오른쪽 휘어짐이 줄었음");
      await page
        .getByRole("button", { name: "골프 연습 저장", exact: true })
        .click();
      await page
        .getByText("발견과 연습을 함께 기록했어요.", { exact: true })
        .waitFor();
      await page
        .getByRole("button", { name: "문제점 관리", exact: true })
        .click();
      await page
        .getByRole("heading", { name: "연습 타임라인", exact: true })
        .waitFor();
      await page
        .getByText("오른쪽 휘어짐이 줄었음", { exact: false })
        .waitFor();
      check(
        "Golf: create problem and solution, link practice result, inspect timeline; no rounds UI",
      );
      await page.screenshot({
        path: "docs/screenshots/05-golf-timeline-390x844.png",
        fullPage: true,
      });

      await nav("홈");
      await page.getByRole("button", { name: "설정", exact: true }).click();
      await page
        .getByText("구글 클라이언트 ID가 설정되지 않음", { exact: true })
        .waitFor();
      const [dl] = await Promise.all([
        page.waitForEvent("download"),
        page
          .getByRole("button", { name: "JSON 내보내기", exact: true })
          .click(),
      ]);
      const backup = JSON.parse(await fs.readFile(await dl.path(), "utf8"));
      assert.equal(backup.tables.gymSessions.length, 2);
      assert.equal(backup.tables.pianoPractices.length, 1);
      assert.equal(backup.tables.golfPracticeItems[0].result, "better");
      assert.ok(!("deviceButtons" in backup.tables));
      assert.equal(backup.schemaVersion, 8);
      assert.ok(Array.isArray(backup.tables.meals));
      assert.ok(Array.isArray(backup.tables.langCards));
      assert.ok(!("golfRounds" in backup.tables));
      page.on("dialog", (d) => d.accept());
      await label("JSON 가져오기 (현재 기록 덮어쓰기)").setInputFiles({
        name: "mylife-test.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(backup)),
      });
      await page
        .getByText(
          "파일에서 복원했습니다. 이전 기록은 복원 전 안전 백업에 보관했습니다.",
          { exact: true },
        )
        .waitFor();
      check(
        "Backup: missing OAuth config notice, UI JSON download/import and golf relation roundtrip",
      );
      await page.screenshot({
        path: "docs/screenshots/06-settings-390x844.png",
        fullPage: true,
      });
      await page
        .getByRole("button", { name: "설정 닫기", exact: true })
        .click();
      await nav("홈");
      await page.screenshot({
        path: "docs/screenshots/01-home-390x844.png",
        fullPage: false,
      });
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      await page.reload();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      const pwa = await page.evaluate(async () => {
        const m = await (
          await fetch(new URL("manifest.webmanifest", location.href))
        ).json();
        return {
          manifest: m,
          sw: !!navigator.serviceWorker.controller,
          cacheKeys: await caches.keys(),
          secure: window.isSecureContext,
          icons: await Promise.all(
            m.icons.map(async (i) => {
              const blob = await (await fetch(i.src)).blob(),
                img = await createImageBitmap(blob);
              return { src: i.src, width: img.width, height: img.height };
            }),
          ),
        };
      });
      results.pwa = pwa;
      assert.equal(pwa.manifest.display, "standalone");
      assert.ok(pwa.sw && pwa.secure && pwa.cacheKeys.length);
      assert.ok(pwa.icons.some((i) => i.width === 192));
      assert.ok(pwa.icons.some((i) => i.width === 512));
      const cdp = await context.newCDPSession(page);
      await cdp.send("Page.enable");
      results.installability = await cdp.send("Page.getInstallabilityErrors");
      assert.deepEqual(results.installability.installabilityErrors, []);
      check(
        "PWA: manifest, standalone, icon dimensions, controlled service worker, cache and Chromium installability",
      );
      await context.setOffline(true);
      await page.reload();
      await page.getByRole("heading", { name: /나를 위한/ }).waitFor();
      await nav("운동");
      await page
        .getByRole("button", { name: "＋ 헬스 기록", exact: true })
        .click();
      await page.getByRole("button", { name: "＋ 러닝", exact: true }).click();
      await label("러닝 1 시간").fill("15");
      await label("러닝 1 거리").fill("2");
      await label("러닝 1 완료").check();
      await page
        .getByRole("button", { name: "운동 저장", exact: true })
        .click();
      await page.getByText("운동을 기록했어요.", { exact: true }).waitFor();
      await page.reload();
      await nav("운동");
      assert.equal(
        await page.getByText("기록 편집 →", { exact: true }).count(),
        3,
      );
      check(
        "Offline: cold reload, create cardio session, reload and confirm durable IndexedDB record",
      );
      await context.setOffline(false);
      for (const width of [375, 390, 430])
        for (const colorScheme of ["light", "dark"]) {
          await page.setViewportSize({ width, height: 844 });
          await page.emulateMedia({ colorScheme });
          for (const tab of ["홈", "운동", "식단", "피아노", "언어"]) {
            await nav(tab);
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth,
              ),
              `overflow ${width} ${colorScheme} ${tab}`,
            );
          }
          if (width !== 390 || colorScheme === "dark")
            await page.screenshot({
              path: `docs/screenshots/responsive-${width}-${colorScheme}.png`,
              fullPage: false,
            });
        }
      check(
        "Responsive: all five tabs at 375/390/430 px in light/dark, no horizontal overflow",
      );
      // Exercise the actual waiting-worker prompt using a temporary local-only SW revision.
      const swPath = "dist/sw.js",
        originalSW = await fs.readFile(swPath, "utf8");
      try {
        await fs.writeFile(
          swPath,
          originalSW + "\n// local update regression revision\n",
        );
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.getRegistration("/mylife/");
          await reg.update();
        });
        await page
          .getByRole("button", { name: "앱 업데이트", exact: true })
          .waitFor();
        await Promise.all([
          page.waitForEvent("load"),
          page
            .getByRole("button", { name: "앱 업데이트", exact: true })
            .click(),
        ]);
        await page.getByRole("navigation").waitFor();
        assert.equal(
          await page.getByRole("navigation").getByRole("button").count(),
          5,
        );
        assert.equal(
          await page.evaluate(
            async () =>
              !!(await navigator.serviceWorker.getRegistration("/mylife/"))
                .waiting,
          ),
          false,
        );
        check(
          "PWA update: waiting worker prompts and user-approved activation reloads the five-tab app",
        );
      } finally {
        await fs.writeFile(swPath, originalSW);
      }
      assert.deepEqual(results.errors, []);
    } catch (e) {
      results.failure = e.stack;
      await page.screenshot({
        path: "docs/screenshots/failure.png",
        fullPage: true,
      });
      throw e;
    } finally {
      await fs.writeFile(
        "docs/browser-results.json",
        JSON.stringify(results, null, 2),
      );
      await closeBrowser();
    }
  }

  if (config.runWebkit) {
    const safari = await launchWebkitBrowser(config);
    if (safari) {
      try {
        const c = await safari.newContext({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
          }),
          p = await c.newPage();
        const errors = [];
        p.on("pageerror", (e) => errors.push(e.message));
        await p.goto(baseURL);
        await p.getByRole("heading", { name: /나를 위한/ }).waitFor();
        for (const tab of ["운동", "식단", "피아노", "언어", "홈"])
          await p
            .getByRole("navigation")
            .getByRole("button", { name: tab, exact: true })
            .click();
        assert.equal(errors.length, 0);
        await p.screenshot({ path: "docs/screenshots/07-webkit-390x844.png" });
        results.checks.push(
          "WebKit: mobile initial render and all five tabs without runtime errors",
        );
        console.log("PASS WebKit mobile smoke");
      } finally {
        await fs.writeFile(
          "docs/browser-results.json",
          JSON.stringify(results, null, 2),
        );
        await safari.close();
      }
    } else {
      await fs.writeFile(
        "docs/browser-results.json",
        JSON.stringify(results, null, 2),
      );
    }
  }

  await fs.rm("docs/screenshots/failure.png", { force: true });
}

try {
  await main();
} catch (error) {
  if (!(error instanceof BrowserLaunchError)) {
    console.error(error);
  }
  process.exitCode = 1;
}
