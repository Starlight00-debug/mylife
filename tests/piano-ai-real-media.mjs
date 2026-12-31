import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";

const baseURL = process.env.PREVIEW_URL ?? "http://127.0.0.1:4187/mylife/";
const outDir = "docs/piano-ai-evidence";
await fs.mkdir(outDir, { recursive: true });

// Runtime-constructed synthetic key (never commit literal key shapes).
const SYNTHETIC_KEY = ["AI", "za", "SyRealMedia", "Regression001122334455"].join(
  "",
);

const results = {
  runAt: new Date().toISOString(),
  url: baseURL,
  engine: "real-chromium-mediarecorder",
  checks: [],
  errors: [],
};

const browser = await chromium.launch({
  headless: true,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});

const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
  permissions: ["microphone", "camera"],
  serviceWorkers: "block",
});

// Thin instrumentation wrapper around REAL getUserMedia / MediaRecorder
await context.addInitScript(() => {
  const spy = {
    getUserMediaCalls: 0,
    getUserMediaDelayMs: 0,
    streams: [],
    tracks: [],
    wakeLockRequested: 0,
    wakeLockReleased: 0,
    audioSessionHistory: ["auto"],
    quotaFailNextPut: false,
    onstopDelayMs: 0,
  };
  window.__realMediaSpy = spy;

  // Allow deterministic delay of MediaRecorder.onstop to verify stop()-time 1s threshold
  const origStop = MediaRecorder.prototype.stop;
  MediaRecorder.prototype.stop = function (...args) {
    const delay = spy.onstopDelayMs;
    if (delay > 0 && typeof this.onstop === "function") {
      const origHandler = this.onstop;
      this.onstop = (...evArgs) => {
        setTimeout(() => origHandler.apply(this, evArgs), delay);
      };
    }
    return origStop.apply(this, args);
  };

  const session = {
    _type: "auto",
    get type() {
      return this._type;
    },
    set type(v) {
      this._type = v;
      spy.audioSessionHistory.push(v);
    },
  };
  Object.defineProperty(navigator, "audioSession", {
    value: session,
    configurable: true,
  });

  Object.defineProperty(navigator, "wakeLock", {
    value: {
      request: async () => {
        spy.wakeLockRequested++;
        return {
          released: false,
          release: async function () {
            if (!this.released) {
              this.released = true;
              spy.wakeLockReleased++;
            }
          },
        };
      },
    },
    configurable: true,
  });

  const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(
    navigator.mediaDevices,
  );
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    spy.getUserMediaCalls++;
    if (spy.getUserMediaDelayMs > 0) {
      await new Promise((r) => setTimeout(r, spy.getUserMediaDelayMs));
    }
    const stream = await origGetUserMedia(constraints);
    spy.streams.push(stream);
    spy.tracks.push(...stream.getTracks());
    return stream;
  };

  const origPut = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) {
    if (this.name === "recordings" && spy.quotaFailNextPut) {
      spy.quotaFailNextPut = false;
      throw new DOMException("Simulated quota exceeded", "QuotaExceededError");
    }
    return origPut.apply(this, args);
  };
});

const page = await context.newPage();
page.on("pageerror", (e) => results.errors.push(e.message));

await page.route("https://generativelanguage.googleapis.com/**", async (route) => {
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
                  summary: "실제 녹음 분석 성공",
                  strengths: ["소리가 안정적입니다."],
                  improvements: [],
                  nextPractice: "반복 연습",
                }),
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
  console.log("PASS [real-media]", name);
};
const nav = (name) =>
  page
    .getByRole("navigation", { name: "주 메뉴" })
    .getByRole("button", { name, exact: true })
    .click();

async function recordingsCount() {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("mylife");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction("recordings", "readonly");
          const c = tx.objectStore("recordings").count();
          c.onsuccess = () => {
            idb.close();
            resolve(c.result);
          };
          c.onerror = () => {
            idb.close();
            reject(c.error);
          };
        };
      }),
  );
}

async function verifyReviewAudioDecodable() {
  const info = await page.evaluate(async () => {
    const el = document.querySelector("audio");
    if (!el || !el.src) return { ok: false, reason: "no audio element" };
    const blob = await (await fetch(el.src)).blob();
    const buf = await blob.arrayBuffer();
    const ctx = new AudioContext();
    try {
      const decoded = await ctx.decodeAudioData(buf);
      return {
        ok: decoded.duration > 0 && decoded.length > 0,
        size: blob.size,
        duration: decoded.duration,
        mime: blob.type,
      };
    } catch (e) {
      return { ok: false, reason: String(e), size: blob.size, mime: blob.type };
    } finally {
      await ctx.close();
    }
  });
  assert.equal(info.ok, true, `Recorded audio failed decode: ${JSON.stringify(info)}`);
  return info;
}

async function verifyReviewVideoDecodable() {
  const info = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const el = document.querySelector("video");
        if (!el || !el.src) {
          resolve({ ok: false, reason: "no video element" });
          return;
        }
        const checkReady = () => {
          if (el.readyState >= 1 && el.videoWidth > 0) {
            resolve({
              ok: true,
              width: el.videoWidth,
              height: el.videoHeight,
              duration: el.duration,
            });
            return true;
          }
          return false;
        };
        if (checkReady()) return;
        const timer = setTimeout(
          () => resolve({ ok: false, reason: "timeout", readyState: el.readyState }),
          5000,
        );
        el.addEventListener(
          "loadedmetadata",
          () => {
            clearTimeout(timer);
            resolve({
              ok: el.videoWidth > 0,
              width: el.videoWidth,
              height: el.videoHeight,
              duration: el.duration,
            });
          },
          { once: true },
        );
      }),
  );
  assert.equal(info.ok, true, `Recorded video failed decode: ${JSON.stringify(info)}`);
  return info;
}

async function assertAllTracksEndedAndSessionRestored(expectedSession = "playback") {
  const st = await page.evaluate(() => ({
    allEnded: window.__realMediaSpy.tracks.every((t) => t.readyState === "ended"),
    session: navigator.audioSession.type,
    wakeReq: window.__realMediaSpy.wakeLockRequested,
    wakeRel: window.__realMediaSpy.wakeLockReleased,
  }));
  assert.equal(st.allEnded, true, "All tracks must be ended");
  assert.equal(st.session, expectedSession, `Expected audioSession ${expectedSession}, got ${st.session}`);
  assert.equal(st.wakeRel, st.wakeReq, "WakeLock must be released");
}

async function triggerHiddenAndRestore(alsoPagehide = false) {
  await page.evaluate((firePagehide) => {
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    if (firePagehide) window.dispatchEvent(new Event("pagehide"));
  }, alsoPagehide);
}

async function restoreVisibleState() {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
  });
}

try {
  await page.goto(baseURL);
  await page.getByRole("navigation").waitFor();

  await page.getByRole("button", { name: "설정", exact: true }).click();
  await page.getByLabel("Gemini API 키", { exact: true }).fill(SYNTHETIC_KEY);
  await page.getByRole("button", { name: "키 저장", exact: true }).click();
  await page.getByText("API 키를 이 기기에 저장했습니다.").waitFor();
  await page.getByRole("button", { name: "설정 닫기", exact: true }).click();

  await nav("피아노");
  // Prime audioSession as "playback"
  await page.getByRole("button", { name: "메트로놈 시작", exact: true }).click();
  await page.getByRole("button", { name: "메트로놈 정지", exact: true }).waitFor();
  await page.getByRole("button", { name: "메트로놈 정지", exact: true }).click();

  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).click();

  // =========================================================================
  // 1. Design Decision 1: recording (< 1s) discarded across ALL 4 causes
  // =========================================================================
  // 1a) Manual 완료 < 1s -> discarded, notice shown, prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(250);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByText("1초 미만 녹음은 저장하지 않았습니다.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();
  assert.equal(await recordingsCount(), 0);
  await assertAllTracksEndedAndSessionRestored("playback");

  // 1b) Tab switch < 1s -> discarded, prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(250);
  await nav("홈");
  await page.waitForTimeout(150);
  await assertAllTracksEndedAndSessionRestored("playback");
  await nav("피아노");
  await page.getByText("1초 미만 녹음은 저장하지 않았습니다.", { exact: true }).waitFor();
  assert.equal(await recordingsCount(), 0);

  // 1c) App hidden (visibilitychange + pagehide) < 1s -> discarded, prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(250);
  await triggerHiddenAndRestore(true);
  await restoreVisibleState();
  await page.getByText("1초 미만 녹음은 저장하지 않았습니다.", { exact: true }).waitFor();
  assert.equal(await recordingsCount(), 0);
  await assertAllTracksEndedAndSessionRestored("playback");

  // 1d) Track ended < 1s -> discarded, prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    const t = window.__realMediaSpy.streams.at(-1).getTracks()[0];
    t.stop();
    t.dispatchEvent(new Event("ended"));
  });
  await page.getByText("1초 미만 녹음은 저장하지 않았습니다.", { exact: true }).waitFor();
  assert.equal(await recordingsCount(), 0);

  // 1e) Delayed onstop (800ms) after 0.5s recording -> MUST still judge < 1s by stop() call time!
  await page.evaluate(() => {
    window.__realMediaSpy.onstopDelayMs = 800;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByText("1초 미만 녹음은 저장하지 않았습니다.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();
  assert.equal(await recordingsCount(), 0);
  await page.evaluate(() => {
    window.__realMediaSpy.onstopDelayMs = 0;
  });
  check("Design Decision 1 + stop-time 1s check: <1s discarded across all causes even when onstop is delayed 800ms");

  // =========================================================================
  // 2. M1 + M2 + R3: preparing (initial AND after 취소하고 다시) × all events
  // =========================================================================
  await page.evaluate(() => {
    window.__realMediaSpy.getUserMediaDelayMs = 800;
  });

  // 2a) preparing × app hidden (visibilitychange hidden) -> cancelled, late stream stopped, back to prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  // Verify 완료 button is NOT available during preparing (M2)
  assert.equal(await page.getByRole("button", { name: "완료", exact: true }).count(), 0);
  await triggerHiddenAndRestore(false);
  await page.waitForTimeout(950);
  await restoreVisibleState();
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();
  assert.equal(await page.getByText("소리 녹음 중").count(), 0);

  // 2b) preparing × pagehide -> cancelled, late stream stopped, back to prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await page.waitForTimeout(950);
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();

  // 2c) preparing × 그만두기 -> cancelled, prepare
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  await page.getByRole("button", { name: "그만두기", exact: true }).click();
  await page.waitForTimeout(950);
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();

  // 2d) preparing × 닫기 -> cancelled, closed
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.waitForTimeout(950);
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).waitFor();

  // 2e) preparing × 탭 이동 -> cancelled, prepare
  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).click();
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  await nav("홈");
  await page.waitForTimeout(950);
  await assertAllTracksEndedAndSessionRestored("playback");
  await nav("피아노");
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();

  // 2f) M2: "취소하고 다시" transitions directly to preparing (NOT dead recording UI!), and hiding/quitting/closing during restart-preparing cleans up cleanly
  await page.evaluate(() => {
    window.__realMediaSpy.getUserMediaDelayMs = 0;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.evaluate(() => {
    window.__realMediaSpy.getUserMediaDelayMs = 800;
  });
  await page.getByRole("button", { name: "취소하고 다시", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "완료", exact: true }).count(), 0);
  // Now hide app during restart-preparing (M1 + M2 combined!)
  await triggerHiddenAndRestore(true);
  await page.waitForTimeout(950);
  await restoreVisibleState();
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();
  assert.equal(await page.getByText("소리 녹음 중").count(), 0);

  // Also test "취소하고 다시" -> preparing -> 그만두기
  await page.evaluate(() => {
    window.__realMediaSpy.getUserMediaDelayMs = 0;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.evaluate(() => {
    window.__realMediaSpy.getUserMediaDelayMs = 800;
  });
  await page.getByRole("button", { name: "취소하고 다시", exact: true }).click();
  await page.getByText("마이크 준비 중", { exact: true }).waitFor();
  await page.getByRole("button", { name: "그만두기", exact: true }).click();
  await page.waitForTimeout(950);
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();

  await page.evaluate(() => {
    window.__realMediaSpy.getUserMediaDelayMs = 0;
  });
  check("M1+M2+R3: preparing (initial & after 취소하고 다시) cancels cleanly on hide/pagehide/quit/close/tab-switch with zero dead recording UI or leaked tracks");

  // =========================================================================
  // 3. R1+D1 (>= 1s): tab/settings switch preserves decodable recording & shows review on return
  // =========================================================================
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1250);
  await page.getByRole("button", { name: "설정", exact: true }).click();
  await page.waitForTimeout(200);
  await assertAllTracksEndedAndSessionRestored("playback");
  await page.getByRole("button", { name: "설정 닫기", exact: true }).click();
  await page.locator("audio").waitFor();
  await verifyReviewAudioDecodable();
  assert.equal(await recordingsCount(), 1);
  await page.getByRole("button", { name: "버리기", exact: true }).click();
  await page.waitForTimeout(150);
  assert.equal(await recordingsCount(), 0);
  check("R1+D1 (>=1s): settings switch stops tracks immediately, preserves decodable audio, and shows review on return");

  // =========================================================================
  // 4. R2: All 4 duplicate interruption combinations in real MediaRecorder
  // =========================================================================
  // 4a) visibilitychange + pagehide
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await triggerHiddenAndRestore(true);
  await restoreVisibleState();
  await page.locator("audio").waitFor();
  await verifyReviewAudioDecodable();
  await page.getByRole("button", { name: "다시 녹음", exact: true }).click();

  // 4b) track ended + visibilitychange
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const t = window.__realMediaSpy.streams.at(-1).getTracks()[0];
    t.dispatchEvent(new Event("ended"));
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
  });
  await page.locator("audio").waitFor();
  await verifyReviewAudioDecodable();
  await page.getByRole("button", { name: "다시 녹음", exact: true }).click();

  // 4c) Video: BOTH audio + video tracks fire ended
  await page.getByRole("button", { name: "영상 (최대 5분)", exact: true }).click();
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("영상 녹화 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    for (const track of window.__realMediaSpy.streams.at(-1).getTracks()) {
      track.stop();
      track.dispatchEvent(new Event("ended"));
    }
  });
  await page.locator("video[controls]").waitFor();
  await verifyReviewVideoDecodable();
  await page.getByRole("button", { name: "다시 녹음", exact: true }).click();
  await page.getByRole("button", { name: "소리 (최대 10분)", exact: true }).click();

  // 4d) Double-click 완료 in same tick
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === "완료",
    );
    btn.click();
    btn.click();
  });
  await page.locator("audio").waitFor();
  await verifyReviewAudioDecodable();
  check("R2: all 4 duplicate-interruption combinations yield decodable real MediaRecorder files");

  // =========================================================================
  // 5. Design Decision 2: review 닫기 keeps recording, NO auto-popup on reload,
  //    listed under 지난 피드백 -> "아직 지적받지 않은 녹음", removed after 지적받기
  // =========================================================================
  assert.equal(await recordingsCount(), 1);
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).waitFor();
  assert.equal(await recordingsCount(), 1);

  // Reload: must NOT auto-popup review!
  await page.reload();
  await nav("피아노");
  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).waitFor();
  assert.equal(await page.locator("audio").count(), 0);

  // Open 지난 피드백 -> top section "아직 지적받지 않은 녹음" -> reopen review -> send -> removed from unanalyzed list
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).waitFor();
  await page.locator(".feedback-list-item").first().click();
  await page.locator("audio").waitFor();
  await verifyReviewAudioDecodable();

  await page.getByRole("button", { name: "지적받기", exact: true }).click();
  await page.getByRole("button", { name: "동의하고 지적받기", exact: true }).click();
  await page.getByText("실제 녹음 분석 성공", { exact: true }).waitFor();

  // Go back to 목록 -> "아직 지적받지 않은 녹음" must be gone!
  await page.getByRole("button", { name: "목록", exact: true }).click();
  assert.equal(
    await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).count(),
    0,
  );
  await page.getByRole("button", { name: "새 녹음", exact: true }).click();
  check("Design Decision 2: review 닫기 keeps recording, no auto-popup on reload, listed under 아직 지적받지 않은 녹음, cleared after 지적받기");

  // =========================================================================
  // 6. R4: Metronome blocked during preparing & recording, works immediately after
  // =========================================================================
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "메트로놈 시작", exact: true }).isDisabled(),
    true,
  );
  assert.equal(
    await page.getByRole("button", { name: "전자음", exact: true }).isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "그만두기", exact: true }).click();
  await page.getByRole("button", { name: "녹음 시작", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "메트로놈 시작", exact: true }).isDisabled(),
    false,
  );
  await page.getByRole("button", { name: "메트로놈 시작", exact: true }).click();
  await page.getByRole("button", { name: "메트로놈 정지", exact: true }).waitFor();
  await page.getByRole("button", { name: "메트로놈 정지", exact: true }).click();
  check("R4: metronome start & sound preview blocked during recording, restored immediately after");

  // =========================================================================
  // 7. M3: QuotaExceededError memory-only recording lifecycle (3 scenarios)
  // =========================================================================
  // 7a) Quota fail (2s) -> no contradictory "기기에 남아" -> 닫기 -> 지난 피드백 top item ("앱을 닫으면 사라져요") -> reopen -> decode/play -> 지적받기 -> saved feedback only & removed from list -> reload keeps feedback
  await page.evaluate(() => {
    window.__realMediaSpy.quotaFailNextPut = true;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(2050);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.locator("audio").waitFor();
  const reviewText = await page.locator(".ai-feedback-card").textContent();
  assert.ok(
    reviewText.includes("앱을 닫으면 사라져요"),
    "Must warn that recording disappears on app close",
  );
  assert.ok(
    !reviewText.includes("기기에 남아"),
    "Must NOT display contradictory '기기에 남아' copy when persisted === false",
  );
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).waitFor();

  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).waitFor();
  const firstUnanalyzed = page
    .locator(".feedback-section", { hasText: "아직 지적받지 않은 녹음" })
    .locator(".feedback-list-item")
    .first();
  assert.ok(
    (await firstUnanalyzed.textContent()).includes("앱을 닫으면 사라져요"),
    "Memory-only recording must be labelled '앱을 닫으면 사라져요' at top of unanalyzed list",
  );
  await firstUnanalyzed.click();
  await page.locator("audio").waitFor();
  await verifyReviewAudioDecodable();

  await page.getByRole("button", { name: "지적받기", exact: true }).click();
  await page.getByText("실제 녹음 분석 성공", { exact: true }).waitFor();
  await page.getByRole("button", { name: "목록", exact: true }).click();
  assert.equal(
    await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).count(),
    0,
  );
  // Reload and confirm feedback persisted while memory-only recording is gone
  await page.reload();
  await nav("피아노");
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  assert.equal(
    await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).count(),
    0,
  );
  assert.ok((await page.getByText("실제 녹음 분석 성공").count()) >= 2);
  check("M3 (1/3): QuotaExceededError -> close -> reopen from list -> decodable audio -> 지적받기 saves feedback only & persists across reload");

  // 7b) Quota fail -> close -> reopen -> 버리기 -> unanalyzed list becomes 0
  await page.getByRole("button", { name: "새 녹음", exact: true }).click();
  await page.evaluate(() => {
    window.__realMediaSpy.quotaFailNextPut = true;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.locator("audio").waitFor();
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  await page
    .locator(".feedback-section", { hasText: "아직 지적받지 않은 녹음" })
    .locator(".feedback-list-item")
    .first()
    .click();
  await page.getByRole("button", { name: "버리기", exact: true }).click();
  await page.getByRole("button", { name: "지난 피드백", exact: true }).click();
  assert.equal(
    await page.getByRole("heading", { name: "아직 지적받지 않은 녹음" }).count(),
    0,
  );
  check("M3 (2/3): QuotaExceededError -> close -> reopen -> 버리기 removes temporary recording from list");

  // 7c) Two consecutive QuotaExceededError recordings -> replacement notice + only 1 kept in memory
  await page.getByRole("button", { name: "새 녹음", exact: true }).click();
  await page.evaluate(() => {
    window.__realMediaSpy.quotaFailNextPut = true;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.locator("audio").waitFor();
  await page.getByRole("button", { name: "닫기", exact: true }).click();

  await page.getByRole("button", { name: "녹음하고 지적받기", exact: true }).click();
  await page.evaluate(() => {
    window.__realMediaSpy.quotaFailNextPut = true;
  });
  await page.getByRole("button", { name: "녹음 시작", exact: true }).click();
  await page.getByText("소리 녹음 중", { exact: true }).waitFor();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.locator("audio").waitFor();
  await page
    .getByText("이전에 임시 보관하던 녹음은 사라지고", { exact: false })
    .waitFor();
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await page.getByRole("button", { name: /지난 피드백/ }).click();
  const unanalyzedCountAfterReplace = await page
    .locator(".feedback-section", { hasText: "아직 지적받지 않은 녹음" })
    .locator(".feedback-list-item")
    .count();
  assert.equal(unanalyzedCountAfterReplace, 1);
  check("M3 (3/3): consecutive QuotaExceededError replaces previous temp recording with notice and keeps only 1");

  assert.deepEqual(results.errors, []);
} catch (err) {
  results.failure = err.stack;
  await page.screenshot({ path: `${outDir}/real-media-failure.png`, fullPage: true });
  throw err;
} finally {
  await fs.writeFile(
    `${outDir}/real-media-results.json`,
    JSON.stringify(results, null, 2) + "\n",
  );
  await browser.close();
}
await fs.rm(`${outDir}/real-media-failure.png`, { force: true });
