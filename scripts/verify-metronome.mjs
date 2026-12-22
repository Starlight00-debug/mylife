import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
if (process.argv.includes("--before")) {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await page.goto("https://starlight00-debug.github.io/mylife/");
  await page.getByRole("navigation").getByRole("button").nth(2).click();
  const input = page.getByLabel("템포 (BPM)", { exact: true });
  const previous = await input.inputValue();
  await input.fill("");
  const afterDelete = await input.inputValue();
  assert.equal(afterDelete, previous);
  const evidence = {
    at: new Date().toISOString(),
    previous,
    attemptedDelete: "",
    afterDelete,
    bpmCauseReproduced: true,
    oldCodeGain: 0.18,
    realIphoneSilenceCause:
      "Unconfirmed: session route/mute behavior, interruption and physical output require owner device verification",
  };
  await fs.writeFile(
    "docs/metronome-before.json",
    JSON.stringify(evidence, null, 2) + "\n",
  );
  await browser.close();
  process.exit(0);
}
const source = stripTypeScriptTypes(
  await fs.readFile("src/metronome-audio.ts", "utf8"),
);
const fixtures = JSON.parse(
  await fs.readFile("docs/removal-upgrade-results.json", "utf8"),
).after.tables;
const result = {
  url,
  at: new Date().toISOString(),
  viewport: { width: 390, height: 844 },
  browsers: [],
  realIphoneSoundVerified: false,
  systemVolumeOrMuteChanged: false,
};
await fs.mkdir("docs/metronome-screenshots", { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
for (const [name, type] of [
  ["chromium", chromium],
  ["webkit", webkit],
]) {
  const browser = await type.launch();
  const context = await browser.newContext({
    viewport: result.viewport,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const evidence = { name, errors: [], checks: [] };
  page.on("pageerror", (e) => evidence.errors.push(e.message));
  const check = (s) => {
    evidence.checks.push(s);
    console.log(name, "PASS", s);
  };
  try {
    await page.addInitScript(() => {
      const Original = window.AudioContext ?? window.webkitAudioContext;
      window.__metroProbe = {
        contexts: [],
        starts: [],
        resumes: [],
        mediaPlays: 0,
        states: [],
      };
      if (!Original) {
        window.__metroProbe.unsupported = true;
        return;
      }
      window.AudioContext = class extends Original {
        constructor(...args) {
          super(...args);
          window.__metroProbe.contexts.push(this);
          const create = this.createOscillator.bind(this);
          this.createOscillator = () => {
            const o = create(),
              start = o.start.bind(o),
              stop = o.stop.bind(o);
            let event;
            o.start = (time) => {
              event = {
                time,
                now: this.currentTime,
                frequency: o.frequency.value,
                cancelled: false,
              };
              window.__metroProbe.starts.push(event);
              start(time);
            };
            o.stop = (time) => {
              if (time === undefined && event && event.time > this.currentTime)
                event.cancelled = true;
              stop(time);
            };
            return o;
          };
          const resume = this.resume.bind(this);
          this.resume = () => {
            window.__metroProbe.resumes.push({
              gesture: navigator.userActivation?.isActive,
              state: this.state,
            });
            return resume();
          };
          this.addEventListener("statechange", () =>
            window.__metroProbe.states.push(this.state),
          );
        }
      };
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () {
        window.__metroProbe.mediaPlays++;
        return play.call(this);
      };
    });
    await page.goto(url);
    await page.getByRole("navigation").waitFor();
    await page.getByRole("navigation").getByRole("button").nth(2).click();
    await page.waitForFunction(
      () => document.querySelector(".metro-controls")?.disabled === false,
    );
    // Isolated generated fixtures only. Never use a signed-in or owner profile.
    await page.evaluate(async (tables) => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("mylife");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction(Object.keys(tables), "readwrite");
        for (const [n, rows] of Object.entries(tables)) {
          const t = tx.objectStore(n);
          t.clear();
          rows.forEach((r) => t.put(r));
        }
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    }, fixtures);
    await page.reload();
    const nav = () =>
      page
        .getByRole("navigation")
        .getByRole("button", { name: "피아노", exact: true })
        .click();
    await nav();
    const bpm = page.getByLabel("템포 (BPM)", { exact: true });
    await bpm.waitFor();
    await page.waitForFunction(
      () => !document.querySelector(".metro-controls").disabled,
    );
    assert.equal(await bpm.getAttribute("inputmode"), "numeric");
    assert.ok(
      await bpm.evaluate((e) => parseFloat(getComputedStyle(e).fontSize) >= 16),
    );
    await bpm.tap();
    await bpm.fill("");
    assert.equal(await bpm.inputValue(), "");
    await bpm.fill("123");
    await bpm.press("Enter");
    assert.equal(await bpm.inputValue(), "123");
    await bpm.fill("");
    await bpm.press("Tab");
    assert.equal(await bpm.inputValue(), "123");
    await bpm.fill("1");
    assert.equal(await bpm.inputValue(), "1");
    await bpm.press("Tab");
    assert.equal(await bpm.inputValue(), "20");
    await bpm.fill("999");
    await bpm.press("Tab");
    assert.equal(await bpm.inputValue(), "300");
    await bpm.fill("-5");
    assert.equal(await bpm.inputValue(), "-5");
    await bpm.press("Tab");
    assert.equal(await bpm.inputValue(), "20");
    await bpm.fill("80");
    await bpm.press("Tab");
    const plus = page.getByRole("button", { name: "BPM 올리기", exact: true });
    const minus = page.getByRole("button", { name: "BPM 내리기", exact: true });
    assert.ok((await plus.boundingBox()).width >= 48);
    assert.ok((await plus.boundingBox()).height >= 48);
    await plus.tap();
    assert.equal(await bpm.inputValue(), "81");
    await minus.tap();
    assert.equal(await bpm.inputValue(), "80");
    await bpm.fill("140");
    await plus.tap();
    assert.equal(await bpm.inputValue(), "141");
    await bpm.fill("80");
    await bpm.press("Tab");
    const hold = async (ms, end) => {
      await plus.scrollIntoViewIfNeeded();
      const box = await plus.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await sleep(ms);
      const held = Number(await bpm.inputValue());
      await end(box);
      // Flush the final pre-release React render before measuring post-release changes.
      await page.evaluate(() => new Promise(requestAnimationFrame));
      const stopped = await bpm.inputValue();
      await sleep(260);
      assert.equal(await bpm.inputValue(), stopped);
      return held;
    };
    const held = await hold(2300, async () => page.mouse.up());
    evidence.spinHold = { requestedMs: 2300, start: 80, beforeRelease: held };
    assert.ok(held >= 100, `Acceleration missing: ${held}`);
    await hold(500, async (box) => {
      await page.mouse.move(box.x - 15, box.y);
      await page.mouse.up();
    });
    await hold(500, async () => {
      await plus.dispatchEvent("pointercancel");
      await page.mouse.up();
    });
    await hold(500, async () => {
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await page.mouse.up();
    });
    await hold(500, async () => {
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await page.mouse.up();
    });
    await hold(500, async () => {
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "hidden",
        });
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.visibilityState;
      });
      await page.mouse.up();
    });
    check(
      "Touch BPM blank replacement/clamping; 48px ±1; hold repeat/acceleration; release/leave/cancel/blur/pagehide/hidden stop",
    );
    await page
      .getByRole("group", { name: "리듬", exact: true })
      .getByRole("button", { name: /^붓점/ })
      .click();
    const widths = await page
      .getByRole("button", { name: /^붓점/ })
      .locator("i")
      .evaluateAll((es) => es.map((e) => e.getBoundingClientRect().width));
    assert.ok(Math.abs(widths[0] / widths[1] - 3) < 0.06);
    await page.getByText("직접 만들기", { exact: true }).click();
    await page.getByLabel("리듬 이름", { exact: true }).fill("검증 리듬");
    await page
      .getByLabel("박마다 음 수 (1~6, 최대 8박)", { exact: true })
      .fill("1-3-1");
    await page.getByRole("button", { name: "리듬 저장", exact: true }).click();
    await page.getByLabel("박자", { exact: true }).selectOption("6/8");
    await bpm.fill("120");
    await bpm.press("Tab");
    const supportsAudio = await page.evaluate(
      () => !window.__metroProbe.unsupported,
    );
    if (supportsAudio) {
      await page
        .getByRole("button", { name: "메트로놈 시작", exact: true })
        .tap();
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .waitFor();
      await sleep(700);
      await bpm.fill("180");
      await bpm.press("Tab");
      await page.getByRole("button", { name: /^반붓점/ }).click();
      await sleep(950);
      await page.getByRole("button", { name: /^16분/ }).click();
      await sleep(650);
      evidence.audio = await page.evaluate(() => ({
        contexts: window.__metroProbe.contexts.length,
        starts: window.__metroProbe.starts,
        resumes: window.__metroProbe.resumes,
        mediaPlays: window.__metroProbe.mediaPlays,
        audioSession: navigator.audioSession?.type ?? null,
        state: window.__metroProbe.contexts[0].state,
      }));
      assert.equal(evidence.audio.contexts, 1);
      assert.equal(evidence.audio.state, "running");
      const onsets = evidence.audio.starts
        .filter((s) => !s.cancelled)
        .map((s) => s.time);
      assert.ok(onsets.length >= 10);
      for (let i = 1; i < onsets.length; i++) {
        assert.ok(
          onsets[i] - onsets[i - 1] >= 0.03 - 1e-6,
          "Overlapping click",
        );
        assert.ok(onsets[i] - onsets[i - 1] < 0.55, "Unexpected playback gap");
      }
      await page.evaluate(async () => {
        await window.__metroProbe.contexts[0].suspend();
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.waitForFunction(
        () => window.__metroProbe.contexts[0].state === "running",
      );
      assert.equal(
        await page.evaluate(() => window.__metroProbe.contexts[0].state),
        "running",
      );
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .click();
      const stoppedStarts = await page.evaluate(
        () => window.__metroProbe.starts.length,
      );
      await sleep(250);
      assert.equal(
        await page.evaluate(() => window.__metroProbe.starts.length),
        stoppedStarts,
      );
      check(
        "One running AudioContext; live BPM/rhythm changes have ordered non-overlapping onsets; suspended recovery; stop cancels scheduling",
      );
    } else {
      evidence.audio = {
        unavailable: true,
        reason:
          "This installed Windows WebKit build exposes no AudioContext; native audio cannot be verified here",
      };
      await bpm.fill("180");
      await bpm.press("Tab");
    }
    await page
      .getByRole("button", { name: "검증 리듬 리듬 삭제", exact: true })
      .click();
    await page.getByRole("button", { name: /^1-3-1/ }).click();
    await page.getByLabel("메트로놈 음량", { exact: true }).fill("75");
    await page.screenshot({
      path: `docs/metronome-screenshots/${name}-390x844.png`,
      fullPage: true,
    });
    await page.reload();
    await nav();
    await page.waitForFunction(
      () => !document.querySelector(".metro-controls").disabled,
    );
    assert.equal(await bpm.inputValue(), "180");
    assert.equal(
      await page.getByLabel("박자", { exact: true }).inputValue(),
      "6/8",
    );
    assert.equal(
      await page
        .getByRole("button", { name: /^1-3-1/ })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await page.getByLabel("메트로놈 음량", { exact: true }).inputValue(),
      "75",
    );
    const tables = await page.evaluate(async () => {
      const db = await new Promise((resolve) => {
        const r = indexedDB.open("mylife");
        r.onsuccess = () => resolve(r.result);
      });
      const out = {};
      for (const n of db.objectStoreNames)
        out[n] = await new Promise((resolve) => {
          const r = db.transaction(n).objectStore(n).getAll();
          r.onsuccess = () => resolve(r.result);
        });
      db.close();
      return out;
    });
    tables.settings = tables.settings.filter((s) => s.key !== "metronome");
    for (const n of Object.keys(fixtures))
      assert.deepEqual(
        tables[n].sort((a, b) => a.id.localeCompare(b.id)),
        [...fixtures[n]].sort((a, b) => a.id.localeCompare(b.id)),
      );
    check(
      "Custom rhythm save/delete, persisted BPM/meter/rhythm/volume and every prior synthetic record preserved",
    );
    evidence.waveform = await page.evaluate(async (source) => {
      if (typeof OfflineAudioContext === "undefined") return [];
      const module = await import(
        URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
      );
      const rows = [];
      for (const sampleRate of [44100, 48000])
        for (const volume of [100, 0]) {
          const ctx = new OfflineAudioContext(1, sampleRate * 3, sampleRate),
            clock = new module.BeatClock(0.05);
          const custom = module.customRhythm("max", "6-6-6");
          while (clock.next < 2.8)
            for (const p of clock.take({
              ...module.defaults,
              bpm: 300,
              custom: [custom],
              rhythm: custom.id,
              volume,
            }))
              module.click(ctx, p.time, p.kind, volume);
          const samples = (await ctx.startRendering()).getChannelData(0);
          let peak = 0,
            sum = 0;
          for (const v of samples) {
            peak = Math.max(peak, Math.abs(v));
            sum += v * v;
          }
          rows.push({
            sampleRate,
            volume,
            peak,
            rms: Math.sqrt(sum / samples.length),
            clippedSamples: [...samples].filter((v) => Math.abs(v) >= 1).length,
          });
        }
      return rows;
    }, source);
    for (const w of evidence.waveform) {
      assert.ok(w.peak < 1);
      assert.equal(w.clippedSamples, 0);
      if (w.volume === 100) assert.ok(w.peak > 0.95);
      else assert.equal(w.peak, 0);
    }
    if (evidence.waveform.length)
      check(
        "Actual click renderer OfflineAudioContext 44.1/48kHz, 300 BPM six subdivisions: near-full-scale unclipped; volume 0 silent",
      );
    assert.deepEqual(evidence.errors, []);
  } catch (e) {
    evidence.failure = String(e.message);
    throw e;
  } finally {
    result.browsers.push(evidence);
    await context.close();
    await browser.close();
    await fs.writeFile(
      "docs/metronome-browser.json",
      JSON.stringify(result, null, 2) + "\n",
    );
  }
}
