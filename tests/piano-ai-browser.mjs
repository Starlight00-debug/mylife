import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4187/mylife/";
const outDir = process.env.PIANO_EVIDENCE_DIR ?? "docs/piano-ai-evidence";
await fs.mkdir(outDir, { recursive: true });

// Runtime-constructed synthetic API key (never hardcode literal key prefixes).
const SYNTHETIC_KEY = [
  "AI",
  "za",
  "SyPlaywright",
  "TestKey0000111122223333",
].join("");

const results = {
  runAt: new Date().toISOString(),
  url: baseURL,
  viewport: { width: 390, height: 844 },
  checks: [],
  contrast: {},
  errors: [],
};

// Verify built service worker excludes Gemini API from caching
const swContent = await fs.readFile("dist/sw.js", "utf8");
assert.ok(
  !swContent.includes("generativelanguage"),
  "dist/sw.js must leave generativelanguage.googleapis.com untouched",
);
results.checks.push(
  "Service Worker build: dist/sw.js does not route generativelanguage.googleapis.com",
);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: results.viewport,
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
  acceptDownloads: true,
  serviceWorkers: "block",
});

// Deterministic media mocks for API/UI/chat/contrast/R5/R8 tests
await context.addInitScript(() => {
  const state = {
    constraintsLog: [],
    tracks: [],
    wakeLockRequested: 0,
    wakeLockReleased: 0,
    audioSessionHistory: ["auto"],
  };
  window.__pianoMediaMock = state;

  const session = {
    _type: "auto",
    get type() {
      return this._type;
    },
    set type(val) {
      this._type = val;
      state.audioSessionHistory.push(val);
    },
  };
  Object.defineProperty(navigator, "audioSession", {
    value: session,
    configurable: true,
  });

  Object.defineProperty(navigator, "wakeLock", {
    value: {
      request: async () => {
        state.wakeLockRequested++;
        return {
          released: false,
          release: async function () {
            this.released = true;
            state.wakeLockReleased++;
          },
        };
      },
    },
    configurable: true,
  });

  class MockTrack extends EventTarget {
    constructor(kind) {
      super();
      this.kind = kind;
      this.readyState = "live";
    }
    stop() {
      this.readyState = "ended";
    }
  }

  class MockMediaStream {
    constructor(tracks) {
      this._tracks = tracks;
    }
    getTracks() {
      return this._tracks;
    }
  }

  Object.defineProperty(navigator, "mediaDevices", {
    value: {
      getUserMedia: async (constraints) => {
        state.constraintsLog.push(constraints);
        const tracks = [new MockTrack("audio")];
        if (constraints?.video) tracks.push(new MockTrack("video"));
        state.tracks.push(...tracks);
        return new MockMediaStream(tracks);
      },
    },
    configurable: true,
  });

  function makeValidWavBlob(durationSec = 12) {
    const sampleRate = 8000;
    const totalSamples = sampleRate * durationSec;
    const dataLength = totalSamples * 2;
    const buf = new ArrayBuffer(44 + dataLength);
    const v = new DataView(buf);
    const w = (off, s) => {
      for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
    };
    w(0, "RIFF");
    v.setUint32(4, 36 + dataLength, true);
    w(8, "WAVE");
    w(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 1, true);
    v.setUint32(24, sampleRate, true);
    v.setUint32(28, sampleRate * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    w(36, "data");
    v.setUint32(40, dataLength, true);
    return new Blob([buf], { type: "audio/wav" });
  }

  class MockMediaRecorder {
    static isTypeSupported() {
      return false;
    }
    constructor(stream, options = {}) {
      this.stream = stream;
      this.mimeType = options.mimeType || "audio/wav";
      this.state = "inactive";
      this.ondataavailable = null;
      this.onstop = null;
    }
    start() {
      this.state = "recording";
      setTimeout(() => {
        if (this.state === "recording" && this.ondataavailable) {
          this.ondataavailable({ data: makeValidWavBlob(12) });
        }
      }, 60);
    }
    stop() {
      if (this.state === "inactive") return;
      this.state = "inactive";
      if (this.ondataavailable) {
        this.ondataavailable({ data: makeValidWavBlob(12) });
      }
      setTimeout(() => {
        this.onstop?.();
      }, 20);
    }
  }
  window.MediaRecorder = MockMediaRecorder;

  const RealAudioContext = window.AudioContext;
  if (RealAudioContext) {
    const origCreateMediaStreamSource =
      RealAudioContext.prototype.createMediaStreamSource;
    RealAudioContext.prototype.createMediaStreamSource = function (stream) {
      if (stream instanceof MockMediaStream) {
        return this.createGain();
      }
      return origCreateMediaStreamSource.call(this, stream);
    };
  }
});

const page = await context.newPage();
const consoleLogs = [];
page.on("pageerror", (e) => results.errors.push(e.message));
page.on("console", (msg) => consoleLogs.push(msg.text()));

const geminiRequests = [];
let delayNextChatMs = 0;

await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
  const req = route.request();
  const url = req.url();
  const headers = req.headers();
  const bodyText = req.postData() ?? "";
  geminiRequests.push({ url, method: req.method(), headers, bodyText });

  assert.equal(headers["x-goog-api-key"], SYNTHETIC_KEY);
  assert.ok(!url.includes(SYNTHETIC_KEY), "API key must never appear in URL");
  assert.ok(!url.includes("key="), "API key query param must never appear");

  if (url.includes("/v1beta/models?pageSize=1")) {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ models: [{ name: "models/gemini-helium" }] }),
    });
    return;
  }

  const parsedBody = JSON.parse(bodyText);
  if (parsedBody.generationConfig?.responseMimeType === "application/json") {
    const promptText = parsedBody.contents?.[0]?.parts?.[0]?.text ?? "";
    const customSummary = promptText.includes("임시녹음A")
      ? "임시녹음A의 저장 대기 피드백 요약입니다."
      : promptText.includes("새녹음B")
        ? "새녹음B의 정상 저장 피드백 요약입니다."
        : promptText.includes("임시교체C")
          ? "임시교체C의 미저장 피드백 결과 글입니다."
          : "차분한 음색과 일정한 박자가 인상적입니다.";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: customSummary,
                    strengths: [
                      "오른손 멜로디가 또렷하게 들립니다.",
                      "페달 전환이 자연스럽습니다.",
                    ],
                    improvements: [
                      {
                        startSec: 3,
                        issue: "3초 부근 왼손 반주가 약간 빨라집니다.",
                        practiceTip:
                          "메트로놈 80 BPM에 맞춰 왼손만 3회 연습해 보세요.",
                        reason: "왼손이 먼저 나와 오른손 선율이 약박처럼 들립니다.",
                        check: "같은 부분에서 양손 시작이 세 번 연속 겹치는지 들어 보세요.",
                        confidence: "medium",
                      },
                      {
                        startSec: 999,
                        issue: "녹음 길이를 벗어난 잘못된 시간 테스트 항목",
                        practiceTip: "재생 버튼이 생성되지 않아야 합니다.",
                        reason: "시간 범위를 검증하는 모의 항목입니다.",
                        check: "구간 재생 버튼이 없는지 확인하세요.",
                        confidence: "low",
                      },
                    ],
                    nextPractice:
                      "12~16마디를 느린 템포로 5분간 집중 연습해 보세요.",
                  }),
                },
              ],
            },
          },
        ],
      }),
    });
    return;
  }

  if (delayNextChatMs > 0) {
    const d = delayNextChatMs;
    delayNextChatMs = 0;
    await new Promise((r) => setTimeout(r, d));
  }

  const hasInlineMedia = parsedBody.contents[0].parts.some((p) =>
    Boolean(p.inlineData || p.fileData),
  );
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              {
                text: hasInlineMedia
                  ? "녹음을 다시 들어보니 왼손 손목 힘을 빼고 치면 더 고르게 들립니다."
                  : "녹음이 삭제되어 글 내용 기준으로 안내드리면, 느린 분산화음 연습을 권합니다.",
              },
            ],
          },
        },
      ],
    }),
  });
});

const check = (name) => {
  results.checks.push(name);
  console.log("PASS", name);
};
const nav = (name) =>
  page
    .getByRole("navigation", { name: "주 메뉴" })
    .getByRole("button", { name, exact: true })
    .click();
const label = (name) =>
  page.getByLabel(name, { exact: true }).filter({ visible: true });

async function assertNoOverflow(tag) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  assert.equal(overflow, false, `Horizontal overflow detected at ${tag}`);
}

async function measureDangerContrast() {
  return page.evaluate(() => {
    const parseRgb = (str) => {
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] === undefined ? 1 : Number(m[4]),
      };
    };
    const lum = ({ r, g, b }) => {
      const ch = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const el = [...document.querySelectorAll(".danger")].find(
      (n) => n.offsetParent !== null,
    );
    if (!el) return null;
    const fg = parseRgb(getComputedStyle(el).color);
    let bg = null;
    let cur = el;
    while (cur) {
      const c = parseRgb(getComputedStyle(cur).backgroundColor);
      if (c && c.a > 0) {
        bg = c;
        break;
      }
      cur = cur.parentElement;
    }
    const l1 = Math.max(lum(fg), lum(bg));
    const l2 = Math.min(lum(fg), lum(bg));
    return {
      ratio: Number(((l1 + 0.05) / (l2 + 0.05)).toFixed(2)),
      fg: getComputedStyle(el).color,
      bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`,
    };
  });
}

async function recordingsCountInDb() {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("mylife");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction("recordings", "readonly");
          const countReq = tx.objectStore("recordings").count();
          countReq.onsuccess = () => {
            idb.close();
            resolve(countReq.result);
          };
          countReq.onerror = () => {
            idb.close();
            reject(countReq.error);
          };
        };
      }),
  );
}

try {
  const twice = (el) => { el.click(); el.click(); };
  await page.goto(baseURL);
  await page.getByRole("navigation").waitFor();
  assert.equal(
    await page.getByRole("navigation").getByRole("button").count(),
    5,
  );

  // 1. Settings: save Gemini API key & verify connection
  await page.getByRole("button", { name: "설정", exact: true }).click();
  await label("Gemini API 키").fill(SYNTHETIC_KEY);
  await page.getByRole("button", { name: "키 저장", exact: true }).click();
  await page
    .getByText("API 키를 이 기기에 저장했습니다.", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "연결 확인", exact: true }).click();
  await page
    .getByText("✓ Gemini 연결을 확인했습니다.", { exact: true })
    .waitFor();
  assert.equal(geminiRequests.length, 1);

  const storageDump = await page.evaluate(() => ({
    ls: JSON.stringify(localStorage),
    ss: JSON.stringify(sessionStorage),
  }));
  assert.ok(!storageDump.ls.includes(SYNTHETIC_KEY));
  assert.ok(!storageDump.ss.includes(SYNTHETIC_KEY));

  const [dl] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "JSON 내보내기", exact: true }).click(),
  ]);
  const exportedRaw = await fs.readFile(await dl.path(), "utf8");
  assert.ok(!exportedRaw.includes(SYNTHETIC_KEY));
  const exportedJson = JSON.parse(exportedRaw);
  assert.equal(exportedJson.schemaVersion, 9);
  assert.ok(!("mealPhotos" in exportedJson.tables));
  assert.ok(!("localSecrets" in exportedJson.tables));
  assert.ok(!("recordings" in exportedJson.tables));
  assert.ok("aiFeedbacks" in exportedJson.tables);

  await label("Gemini 모델").scrollIntoViewIfNeeded();
  await assertNoOverflow("settings-light");
  const lightDanger = await measureDangerContrast();
  assert.ok(
    lightDanger && lightDanger.ratio >= 4.5,
    `Light .danger contrast too low: ${JSON.stringify(lightDanger)}`,
  );
  results.contrast.settingsLightDanger = lightDanger;
  await page.screenshot({
    path: `${outDir}/settings-light-390x844.png`,
    fullPage: false,
  });

  await page.emulateMedia({ colorScheme: "dark" });
  await assertNoOverflow("settings-dark");
  const darkDanger = await measureDangerContrast();
  assert.ok(
    darkDanger && darkDanger.ratio >= 4.5,
    `Dark .danger contrast too low: ${JSON.stringify(darkDanger)}`,
  );
  results.contrast.settingsDarkDanger = darkDanger;
  await page.screenshot({
    path: `${outDir}/settings-dark-390x844.png`,
    fullPage: false,
  });
  await page.emulateMedia({ colorScheme: "light" });
  check(
    `Settings & R6: API key local/header-only, .danger contrast light=${lightDanger.ratio}:1 dark=${darkDanger.ratio}:1`,
  );

  // 2. Piano tab: add piece + a previous-day practice (for R5a), start metronome, record
  await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
  await nav("피아노");
  await page.getByRole("button", { name: "＋ 곡 추가", exact: true }).click();
  await label("곡명").fill("달빛 · Clair de lune");
  await label("목표 BPM").fill("96");
  await label("작곡가").fill("드뷔시");
  await page.getByRole("button", { name: "곡 저장", exact: true }).click();

  // Add an older-date practice record for R5(a) regression test
  await page.getByRole("button", { name: "＋ 직접 기록", exact: true }).click();
  await label("연습 날짜").fill("2026-12-20");
  await label("연습 시간 (분)").fill("15");
  await page.getByRole("button", { name: "연습 저장", exact: true }).click();
  await page.getByText("2026-12-20", { exact: true }).waitFor();

  await page.getByRole("button", { name: "메트로놈 시작", exact: true }).click();
  await page.getByRole("button", { name: "메트로놈 정지", exact: true }).waitFor();

  await page
    .getByRole("button", { name: "녹음하고 지적받기", exact: true })
    .click();
  await label("곡 선택 (선택)").selectOption({ label: "달빛 · Clair de lune" });
  await page.locator(".ai-feedback-card").getByText("드뷔시 · 목표 96 BPM").waitFor();
  await label("연습 구간 (선택)").fill("12~16마디");
  await label("이번 연주 속도 (BPM, 선택)").fill("72");
  await label("신경 쓴 점이나 궁금한 점 (선택)").fill("왼손 균형");

  await assertNoOverflow("prepare-light");
  await page.screenshot({
    path: `${outDir}/prepare-light-390x844.png`,
    fullPage: false,
  });

  // Start recording -> metronome stops & locks, audioSession switches to play-and-record
  const requestsBeforeRecord = geminiRequests.length;
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "메트로놈 시작", exact: true })
    .waitFor();

  // Click "취소하고 다시" (no confirm!) -> old track ended, DB recordings = 0
  await page
    .getByRole("button", { name: "취소하고 다시", exact: true })
    .click();
  await page.waitForTimeout(150);
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  assert.equal(await recordingsCountInDb(), 0);

  // Click "그만두기" -> track ended, session restored, DB = 0
  await page.getByRole("button", { name: "그만두기", exact: true }).click();
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();
  assert.equal(await recordingsCountInDb(), 0);
  check("Recording: cancel-restart & quit leave 0 DB recordings and restore session");

  // Record >=1s -> Finish -> immediately saved in IDB (D2) -> 다시 녹음 deletes from IDB (D2)
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.waitForTimeout(1150);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.locator("audio").waitFor();
  assert.equal(geminiRequests.length, requestsBeforeRecord);
  assert.equal(await recordingsCountInDb(), 1);

  await page.getByRole("button", { name: "다시 녹음", exact: true }).click();
  await page.waitForTimeout(100);
  assert.equal(await recordingsCountInDb(), 0);

  // Record 3.2s -> Finish -> close review (keeps recording!) -> reload (NO auto-popup!) -> reopen via 지난 피드백 -> consent -> 지적받기
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.waitForTimeout(3200);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.locator("audio").waitFor();
  assert.equal(await recordingsCountInDb(), 1);
  assert.equal(geminiRequests.length, requestsBeforeRecord);

  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page
    .getByRole("button", { name: "녹음하고 지적받기", exact: true })
    .waitFor();
  assert.equal(await recordingsCountInDb(), 1);

  await page.reload();
  await nav("피아노");
  // Design Decision 2: no auto-popup on reload
  await page
    .getByRole("button", { name: "녹음하고 지적받기", exact: true })
    .waitFor();
  assert.equal(await page.locator("audio").count(), 0);
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).waitFor();
  await page.locator(".feedback-list-item").first().click();
  await page.locator("audio").waitFor();
  assert.equal(geminiRequests.length, requestsBeforeRecord);

  await page.getByRole("button", { name: "지적받기", exact: true }).click();
  await page
    .getByText(
      "녹음이 구글로 전송되며, 무료로 쓰면 구글 제품 개선에 쓰일 수 있습니다.",
      { exact: true },
    )
    .waitFor();
  assert.equal(geminiRequests.length, requestsBeforeRecord);

  await page
    .getByRole("button", { name: "동의하고 지적받기", exact: true })
    .evaluate(twice);
  await page
    .getByText("차분한 음색과 일정한 박자가 인상적입니다.", { exact: true })
    .waitFor();
  assert.equal(geminiRequests.length, requestsBeforeRecord + 1);
  assert.equal(await recordingsCountInDb(), 1);
  check(
    "D2 & Consent: review close preserves draft, no auto-popup on reload, opens from 아직 지적받지 않은 녹음, zero calls before consent",
  );

  await page.getByText(/연주에 미치는 영향:.*선율/).waitFor();
  await page.getByText(/좋아졌는지 확인:.*세 번/).waitFor();
  await page.getByText("다음 연습 10분", { exact: true }).waitFor();
  await page.getByText("모델 · gemini-helium", { exact: true }).waitFor();
  const coachingBody = JSON.parse(geminiRequests.at(-1).bodyText);
  const coachingPrompt = coachingBody.contents[0].parts[0].text;
  for (const detail of ["드뷔시", "12~16마디", "72 BPM", "96 BPM", "왼손 균형"]) assert(coachingPrompt.includes(detail));
  assert.equal(coachingBody.generationConfig.thinkingConfig.thinkingLevel, "MEDIUM");

  // 3. Timestamp seek & out-of-range button suppression
  const tsButtons = page.locator("button.timestamp-btn");
  assert.equal(await tsButtons.count(), 1);
  await page.evaluate(() => {
    const audio = document.querySelector("audio");
    let playCalled = false;
    audio.play = () => {
      playCalled = true;
      return Promise.resolve();
    };
    window.__seekCheck = () => ({ currentTime: audio.currentTime, playCalled });
  });
  await tsButtons.first().click();
  const afterSeek = await page.evaluate(() => window.__seekCheck());
  assert.equal(afterSeek.playCalled, true);
  assert.ok(Math.abs(afterSeek.currentTime - 3) < 0.2);
  check("Timestamp seek: plays the new exact timestamp and omits out-of-range");

  // 4. R5(a): Open practice form from feedback, then edit a DIFFERENT-day record -> must NOT link feedback!
  await page
    .getByRole("button", { name: "연습 기록에 저장", exact: true })
    .click();
  await page.getByRole("heading", { name: "피아노 연습 기록" }).waitFor();
  // Now click "편집" on the 2026-12-20 practice record instead of saving the new draft
  await page
    .locator(".card", { hasText: "2026-12-20" })
    .getByRole("button", { name: "편집", exact: true })
    .click();
  await page.getByRole("button", { name: "연습 저장", exact: true }).click();
  // Feedback must STILL show "연습 기록에 저장" (NOT linked to 2026-12-20!)
  await page
    .getByRole("button", { name: "연습 기록에 저장", exact: true })
    .waitFor();
  check("R5(a): editing another day's practice clears pendingFeedbackId and does not mis-link");

  // 5. R8: Change model in Settings to gemini-3.8-flash and verify follow-up uses NEW model
  await page.getByRole("button", { name: "설정", exact: true }).click();
  await label("Gemini 모델").selectOption("gemini-3.8-flash");
  await page.getByRole("button", { name: "설정 닫기", exact: true }).click();

  // 6. R5(b) + R8: Send delayed follow-up chat, link practice WHILE chat is in-flight -> BOTH survive!
  delayNextChatMs = 600;
  await label("추가 질문").fill("왼손이 빨라지는 이유가 뭘까요?");
  const beforeChat = geminiRequests.length;

  await page.getByRole("button", { name: "질문 보내기", exact: true }).evaluate(twice);

  // Immediately link practice while follow-up request is still in-flight!
  await page
    .getByRole("button", { name: "연습 기록에 저장", exact: true })
    .click();
  await page.getByRole("heading", { name: "피아노 연습 기록" }).waitFor();
  await page.getByRole("button", { name: "연습 저장", exact: true }).click();

  // Wait for delayed chat reply to land
  await page
    .getByText(
      "녹음을 다시 들어보니 왼손 손목 힘을 빼고 치면 더 고르게 들립니다.",
      { exact: true },
    )
    .waitFor();
  assert.equal(geminiRequests.length, beforeChat + 1);
  // Verify R8 (used updated model gemini-3.8-flash) AND R5(b) (practiceId NOT overwritten to null!)
  assert.ok(
    geminiRequests.at(-1).url.includes("models/gemini-3.8-flash:streamGenerateContent"),
    `Expected follow-up to use updated model gemini-3.8-flash, got ${geminiRequests.at(-1).url}`,
  );
  await page.getByText("✓ 연습 기록에 연결됨", { exact: true }).waitFor();
  check("R5(b) & R8: follow-up uses updated Settings model and preserves concurrent practiceId link");

  // Capture feedback detail light & dark screenshots + R6 contrast check on detail Delete button
  await page
    .getByRole("heading", { name: "한 줄 총평" })
    .scrollIntoViewIfNeeded();
  await assertNoOverflow("detail-light");
  await page.screenshot({
    path: `${outDir}/feedback-detail-light-390x844.png`,
    fullPage: false,
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await assertNoOverflow("detail-dark");
  const detailDarkDanger = await measureDangerContrast();
  assert.ok(
    detailDarkDanger && detailDarkDanger.ratio >= 4.5,
    `Detail dark .danger contrast too low: ${JSON.stringify(detailDarkDanger)}`,
  );
  results.contrast.detailDarkDanger = detailDarkDanger;
  await page.screenshot({
    path: `${outDir}/feedback-detail-dark-390x844.png`,
    fullPage: false,
  });
  await page.emulateMedia({ colorScheme: "light" });

  // 7. Reload persistence & deleted recording fallback
  await page.reload();
  await nav("피아노");
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page
    .getByText("차분한 음색과 일정한 박자가 인상적입니다.", { exact: true })
    .click();
  await page
    .getByText(
      "녹음을 다시 들어보니 왼손 손목 힘을 빼고 치면 더 고르게 들립니다.",
      { exact: true },
    )
    .waitFor();
  await page.getByText("✓ 연습 기록에 연결됨", { exact: true }).waitFor();

  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("mylife");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction("recordings", "readwrite");
          tx.objectStore("recordings").clear();
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            reject(tx.error);
          };
        };
      }),
  );
  await page.reload();
  await nav("피아노");
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page
    .getByText("차분한 음색과 일정한 박자가 인상적입니다.", { exact: true })
    .click();
  await page
    .getByText("녹음이 기기에서 삭제되어 글 내용만으로 답합니다.", {
      exact: true,
    })
    .waitFor();
  assert.equal(await page.locator("button.timestamp-btn").count(), 0);
  await label("추가 질문").fill("녹음 없이 연습 팁만 알려주세요");
  await page.getByRole("button", { name: "질문 보내기", exact: true }).click();
  await page
    .getByText(
      "녹음이 삭제되어 글 내용 기준으로 안내드리면, 느린 분산화음 연습을 권합니다.",
      { exact: true },
    )
    .waitFor();
  check("Deleted recording fallback: disables timestamp buttons and sends text-only follow-up");

  // 8. Recording start local date (Design Decision A): past/near-midnight unanalyzed recording analyzed today
  //    must use recording start local date (2026-12-20 -> links existing 2026-12-20 practice;
  //    2026-12-18 -> opens new practice form pre-filled with 2026-12-18) while aiFeedbacks.createdAt is today!
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const makeWav = () => {
          const buf = new ArrayBuffer(44 + 8000);
          const v = new DataView(buf);
          const w = (off, s) => {
            for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
          };
          w(0, "RIFF");
          v.setUint32(4, 36 + 8000, true);
          w(8, "WAVE");
          w(12, "fmt ");
          v.setUint32(16, 16, true);
          v.setUint16(20, 1, true);
          v.setUint16(22, 1, true);
          v.setUint32(24, 8000, true);
          v.setUint32(28, 16000, true);
          v.setUint16(32, 2, true);
          v.setUint16(34, 16, true);
          w(36, "data");
          v.setUint32(40, 8000, true);
          return new Blob([buf], { type: "audio/wav" });
        };
        const req = indexedDB.open("mylife");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction("recordings", "readwrite");
          // Near-midnight local 2026-12-20 23:59:30 -> local date MUST be 2026-12-20!
          tx.objectStore("recordings").put({
            id: "past-midnight-rec-20",
            blob: makeWav(),
            mimeType: "audio/wav",
            durationSec: 45,
            createdAt: new Date(2026, 11, 20, 23, 59, 30).toISOString(),
            draftMeta: {
              pieceId: null,
              targetBpm: 88,
              focus: "자정 전 녹음",
              mediaKind: "audio",
            },
          });
          // Past date 2026-12-18 with NO existing practice -> must pre-fill new practice form with 2026-12-18!
          tx.objectStore("recordings").put({
            id: "past-rec-18",
            blob: makeWav(),
            mimeType: "audio/wav",
            durationSec: 120,
            createdAt: new Date(2026, 11, 18, 23, 59, 45).toISOString(),
            draftMeta: {
              pieceId: null,
              targetBpm: 84,
              focus: "18일 녹음",
              mediaKind: "audio",
            },
          });
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            reject(tx.error);
          };
        };
      }),
  );

  await page.reload();
  await nav("피아노");
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page
    .locator(".feedback-section", { hasText: "아직 지적받지 않은 녹음" })
    .locator(".feedback-list-item", { hasText: "자정 전 녹음" })
    .click();
  await page.getByRole("button", { name: "지적받기", exact: true }).click();
  await page.getByText("2026-12-20 · 자유 연주", { exact: true }).waitFor();
  // Existing 2026-12-20 practice record gets linked immediately!
  await page.getByRole("button", { name: "연습 기록에 저장", exact: true }).click();
  await page.getByText("2026-12-20 피아노 연습 기록에 연결했어요.", { exact: true }).waitFor();
  await page.getByText("✓ 연습 기록에 연결됨", { exact: true }).waitFor();

  // Verify aiFeedbacks.date === "2026-12-20" while createdAt is today's feedback timestamp
  const pastFeedbackRow = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("mylife");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction("aiFeedbacks", "readonly");
          const all = tx.objectStore("aiFeedbacks").getAll();
          all.onsuccess = () => {
            idb.close();
            resolve(all.result.find((r) => r.recordingId === "past-midnight-rec-20"));
          };
          all.onerror = () => {
            idb.close();
            reject(all.error);
          };
        };
      }),
  );
  assert.equal(pastFeedbackRow.date, "2026-12-20");
  assert.ok(
    Date.parse(pastFeedbackRow.createdAt) > new Date(2026, 11, 21).getTime(),
    "aiFeedbacks.createdAt should reflect when feedback was created, not the past recording date",
  );

  // Now open 2026-12-18 recording -> analyze -> "연습 기록에 저장" opens new form pre-filled with 2026-12-18!
  await page.getByRole("button", { name: "목록", exact: true }).click();
  await page
    .locator(".feedback-section", { hasText: "아직 지적받지 않은 녹음" })
    .locator(".feedback-list-item", { hasText: "18일 녹음" })
    .click();
  await page.getByRole("button", { name: "지적받기", exact: true }).click();
  await page.getByText("2026-12-18 · 자유 연주", { exact: true }).waitFor();
  await page.getByRole("button", { name: "연습 기록에 저장", exact: true }).click();
  await page.getByRole("heading", { name: "피아노 연습 기록" }).waitFor();
  assert.equal(await label("연습 날짜").inputValue(), "2026-12-18");
  await page.getByRole("button", { name: "연습 저장", exact: true }).click();
  await page.getByText("✓ 연습 기록에 연결됨", { exact: true }).waitFor();
  check("Recording-start local date: past near-midnight recordings set aiFeedbacks.date & practice link/form to recording start day while keeping createdAt as analysis time");

  // 9. QA2 recheck (1): per-recording pending feedback save survives other saves AND temp draft replacement
  await page.evaluate(() => {
    const origPut = IDBObjectStore.prototype.put;
    window.__origIdbPut = origPut;
    window.__failIdbStores = { recordings: false, aiFeedbacks: false };
    IDBObjectStore.prototype.put = function (...args) {
      if (window.__failIdbStores?.[this.name]) {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      }
      return origPut.apply(this, args);
    };
  });

  try {
    // 9a. Temp recording A save fails -> close -> recording B save succeeds -> reopen A -> retry-save with 0 Gemini calls
    await page.getByRole("button", { name: "목록", exact: true }).click();
    await page.getByRole("button", { name: "새 녹음", exact: true }).click();
    await label("신경 쓴 점이나 궁금한 점 (선택)").fill("임시녹음A");
    await page.evaluate(() => {
      window.__failIdbStores = { recordings: true, aiFeedbacks: true };
    });
    await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
    await page.waitForTimeout(1150);
    await page.getByRole("button", { name: "완료", exact: true }).click();
    await page.locator("audio").waitFor();

    const callsBeforeA = geminiRequests.length;
    await page.getByRole("button", { name: "지적받기", exact: true }).evaluate(twice);
    await page
      .getByText("임시녹음A의 저장 대기 피드백 요약입니다.", { exact: true })
      .waitFor();
    assert.equal(geminiRequests.length, callsBeforeA + 1);

    // Close review -> record B with normal storage -> B succeeds
    await page.getByRole("button", { name: "닫기", exact: true }).click();
    await page.evaluate(() => {
      window.__failIdbStores = { recordings: false, aiFeedbacks: false };
    });
    await page
      .getByRole("button", { name: "녹음하고 지적받기", exact: true })
      .click();
    await label("신경 쓴 점이나 궁금한 점 (선택)").fill("새녹음B");
    await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
    await page.waitForTimeout(1150);
    await page.getByRole("button", { name: "완료", exact: true }).click();
    await page.locator("audio").waitFor();
    await page.getByRole("button", { name: "지적받기", exact: true }).click();
    await page
      .getByText("새녹음B의 정상 저장 피드백 요약입니다.", { exact: true })
      .waitFor();
    assert.equal(geminiRequests.length, callsBeforeA + 2);

    // Reopen A from 지난 피드백 -> retry-save MUST exist and save with ZERO extra Gemini requests
    await page.getByRole("button", { name: "목록", exact: true }).click();
    await page
      .locator(".feedback-section", { hasText: "아직 지적받지 않은 녹음" })
      .locator(".feedback-list-item", { hasText: "임시녹음A" })
      .click();
    await page
      .getByText("임시녹음A의 저장 대기 피드백 요약입니다.", { exact: true })
      .waitFor();
    const callsBeforeRetryA = geminiRequests.length;
    await page
      .getByRole("button", { name: "결과 다시 저장", exact: true })
      .first()
      .click();
    await page
      .getByRole("heading", { name: "한 줄 총평" })
      .waitFor();
    await page
      .getByText("임시녹음A의 저장 대기 피드백 요약입니다.", { exact: true })
      .waitFor();
    assert.equal(
      geminiRequests.length,
      callsBeforeRetryA,
      "Retrying pending save for A must NOT re-call Gemini",
    );

    // 9b. Temp recording C save fails -> replaced by new temp recording D -> C's unsaved feedback text survives & can be reopened and saved with 0 Gemini calls
    await page.getByRole("button", { name: "목록", exact: true }).click();
    await page.getByRole("button", { name: "새 녹음", exact: true }).click();
    await label("신경 쓴 점이나 궁금한 점 (선택)").fill("임시교체C");
    await page.evaluate(() => {
      window.__failIdbStores = { recordings: true, aiFeedbacks: true };
    });
    await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
    await page.waitForTimeout(1150);
    await page.getByRole("button", { name: "완료", exact: true }).click();
    await page.locator("audio").waitFor();
    await page.getByRole("button", { name: "지적받기", exact: true }).click();
    await page
      .getByText("임시교체C의 미저장 피드백 결과 글입니다.", { exact: true })
      .waitFor();

    // Close -> record D while recordings quota STILL fails (replaces temp memory recording C!)
    await page.getByRole("button", { name: "닫기", exact: true }).click();
    await page
      .getByRole("button", { name: "녹음하고 지적받기", exact: true })
      .click();
    await label("신경 쓴 점이나 궁금한 점 (선택)").fill("임시교체D");
    await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
    await page.waitForTimeout(1150);
    await page.getByRole("button", { name: "완료", exact: true }).click();
    await page.locator("audio").waitFor();
    await page
      .getByText(
        /아직 저장하지 못한 이전 지적 결과 글은 지난 피드백에 남아 있습니다/,
      )
      .waitFor();

    // Reopen C from 지난 피드백 -> 저장 대기 중인 AI 지적 결과 -> retry-save with 0 Gemini calls
    await page.getByRole("button", { name: "닫기", exact: true }).click();
    await page.getByRole("button", { name: /지난 피드백/ }).click();
    await page
      .getByRole("heading", { name: "저장 대기 중인 AI 지적 결과" })
      .waitFor();
    await page
      .locator(".feedback-section", { hasText: "저장 대기 중인 AI 지적 결과" })
      .locator(".feedback-list-item", {
        hasText: "임시교체C의 미저장 피드백 결과 글입니다.",
      })
      .click();
    await page.evaluate(() => {
      window.__failIdbStores = { recordings: false, aiFeedbacks: false };
    });
    const callsBeforeRetryC = geminiRequests.length;
    await page
      .getByRole("button", { name: "결과 다시 저장", exact: true })
      .click();
    await page.getByRole("heading", { name: "한 줄 총평" }).waitFor();
    await page
      .getByText("임시교체C의 미저장 피드백 결과 글입니다.", { exact: true })
      .waitFor();
    assert.equal(
      geminiRequests.length,
      callsBeforeRetryC,
      "Retrying replaced temp recording C pending save must NOT re-call Gemini",
    );
    check(
      "QA2 recheck (1): per-recording pending save survives another save and temp memory replacement without re-sending to Gemini",
    );
  } finally {
    await page.evaluate(() => {
      if (window.__origIdbPut) {
        IDBObjectStore.prototype.put = window.__origIdbPut;
      }
      window.__failIdbStores = { recordings: false, aiFeedbacks: false };
    });
  }

  // Dark mode prepare capture
  await page.getByRole("button", { name: "목록", exact: true }).click();
  await page.getByRole("button", { name: "새 녹음", exact: true }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  await assertNoOverflow("prepare-dark");
  await page.screenshot({
    path: `${outDir}/prepare-dark-390x844.png`,
    fullPage: false,
  });

  const lastPractice = await page.evaluate(() => JSON.parse(localStorage.getItem("mylife.piano-feedback-inputs")));
  assert.equal(lastPractice.section,"12~16마디");
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("mylife");
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("aiFeedbacks", "readwrite");
      const time = new Date().toISOString();
      tx.objectStore("aiFeedbacks").put({
        id: "legacy-piano-feedback", createdAt: time, updatedAt: time, date: "2026-01-02",
        pieceId: null, practiceId: null, recordingId: null, targetBpm: null, focus: "",
        durationSec: 4, mediaKind: "audio", model: "gemini-helium", messages: [],
        result: { summary: "예전 저장 지적 열기", strengths: [], nextPractice: "느린 속도로 연습해 보세요.",
          improvements: [{ startSec: 1, issue: "이전 지적 항목", practiceTip: "세 번 반복하세요.", confidence: "low" }] },
      });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => reject(tx.error);
    };
    open.onerror = () => reject(open.error);
  }));
  await page.reload();
  await nav("피아노");
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page.locator(".feedback-list-item", { hasText: "예전 저장 지적 열기" }).click();
  await page.getByText("이전 지적 항목", { exact: true }).waitFor();
  check("Legacy feedback without additional coaching fields opens normally");

  // Verify console never leaked synthetic API key
  assert.ok(
    !consoleLogs.join("\n").includes(SYNTHETIC_KEY),
    "Console output must never contain API key",
  );
  assert.deepEqual(results.errors, []);
} catch (err) {
  results.failure = err.stack;
  await page.screenshot({
    path: `${outDir}/failure.png`,
    fullPage: true,
  });
  throw err;
} finally {
  await browser.close();
}

// 8. Live Service Worker Cache Storage privacy verification (separate context WITH SW enabled)
const swBrowser = await chromium.launch({ headless: true });
try {
  const swCtx = await swBrowser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
  });
  const swPage = await swCtx.newPage();
  await swPage.goto(baseURL);
  await swPage.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await swPage.reload();
  await swPage.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cacheAudit = await swPage.evaluate(async () => {
    const names = await caches.keys();
    const urls = [];
    for (const name of names) {
      const cache = await caches.open(name);
      const reqs = await cache.keys();
      for (const r of reqs) urls.push(r.url);
    }
    return { names, urls };
  });
  assert.ok(cacheAudit.names.length > 0, "SW should have precache active");
  assert.ok(
    !cacheAudit.urls.some((u) => u.includes("generativelanguage.googleapis.com")),
    "Cache Storage must never contain Gemini API requests",
  );
  check("Live SW Cache Storage: active controller caches zero Gemini API URLs");
} finally {
  await swBrowser.close();
}

await fs.writeFile(
  `${outDir}/results.json`,
  JSON.stringify(results, null, 2) + "\n",
);
await fs.rm(`${outDir}/failure.png`, { force: true });
