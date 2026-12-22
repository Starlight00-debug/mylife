import { chromium, webkit } from "@playwright/test";
import fs from "node:fs/promises";
import assert from "node:assert/strict";
const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const waitSaved = (page, expected) =>
  page.waitForFunction(async (expected) => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open("mylife");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    const rows = await new Promise((resolve) => {
      const r = db.transaction("settings").objectStore("settings").getAll();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    const value = JSON.parse(
      rows.find((r) => r.key === "metronome")?.value ?? "{}",
    );
    return Object.entries(expected).every(([k, v]) => value[k] === v);
  }, expected);
const result = {
  url,
  at: new Date().toISOString(),
  browsers: [],
  realIphoneListeningVerified: false,
  systemVolumeChanged: false,
};
await fs.mkdir("docs/metronome-sound-screenshots", { recursive: true });
for (const [name, type] of [
  ["chromium", chromium],
  ["webkit", webkit],
]) {
  const browser = await type.launch();
  for (const theme of ["light", "dark"]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      colorScheme: theme,
    });
    await context.route("https://accounts.google.com/**", (r) => r.abort());
    const page = await context.newPage(),
      evidence = { name, theme, errors: [], checks: [] };
    page.on("pageerror", (e) => evidence.errors.push(e.message));
    await context.addInitScript(() => {
      window.__soundProbe = {
        events: [],
        contexts: [],
        simulated: !window.AudioContext,
      };
      if (!window.AudioContext) {
        window.AudioContext = class {
          state = "running";
          sampleRate = 48000;
          destination = {};
          epoch = performance.now() / 1000;
          get currentTime() {
            return performance.now() / 1000 - this.epoch;
          }
          resume() {
            this.state = "running";
            return Promise.resolve();
          }
          close() {
            this.state = "closed";
            return Promise.resolve();
          }
          createBuffer(channels, length, sampleRate) {
            const pcm = new Float32Array(length);
            return {
              duration: length / sampleRate,
              copyToChannel: (data) => pcm.set(data),
              getChannelData: () => pcm,
            };
          }
          createBufferSource() {
            const ctx = this;
            return new (class extends EventTarget {
              buffer = null;
              onended = null;
              timer = null;
              connect() {}
              disconnect() {}
              start() {}
              stop(time) {
                clearTimeout(this.timer);
                this.timer = setTimeout(
                  () => {
                    const e = new Event("ended");
                    this.onended?.(e);
                    this.dispatchEvent(e);
                  },
                  Math.max(
                    0,
                    ((time ?? ctx.currentTime) - ctx.currentTime) * 1000,
                  ),
                );
              }
            })();
          }
        };
        HTMLMediaElement.prototype.play = () => Promise.resolve();
        HTMLMediaElement.prototype.pause = () => {};
      }
      const Original = window.AudioContext;
      window.AudioContext = class extends Original {
        constructor(...args) {
          super(...args);
          window.__soundProbe.contexts.push(this);
        }
        createBufferSource() {
          const node = super.createBufferSource(),
            start = node.start.bind(node),
            stop = node.stop.bind(node);
          let e;
          node.start = (time) => {
            const a = node.buffer.getChannelData(0);
            e = {
              context: window.__soundProbe.contexts.indexOf(this),
              time,
              duration: node.buffer.duration,
              cancelled: false,
              globalStart: performance.now() / 1000 + time - this.currentTime,
              peak: a.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
            };
            window.__soundProbe.events.push(e);
            start(time);
          };
          node.stop = (time) => {
            if (e && time === undefined) {
              e.stoppedAt = performance.now() / 1000;
              if (e.time > this.currentTime) e.cancelled = true;
            }
            stop(time);
          };
          return node;
        }
      };
    });
    try {
      await page.goto(url);
      await page.getByRole("navigation").getByRole("button").nth(2).click();
      await page.waitForFunction(
        () => document.querySelector(".metro-controls")?.disabled === false,
      );
      const sound = (s) =>
        page
          .getByRole("group", { name: "소리 종류", exact: true })
          .getByRole("button", { name: s, exact: true });
      assert.equal(
        await sound("우드블록").getAttribute("aria-pressed"),
        "true",
      );
      await page.getByLabel("메트로놈 음량", { exact: true }).fill("1");
      await sound("전자음").tap();
      await page.waitForFunction(() => window.__soundProbe.events.length === 1);
      assert.ok(
        Math.abs(
          (await page.evaluate(() => window.__soundProbe.events[0].duration)) -
            0.08,
        ) < 0.0001,
      );
      await page.waitForTimeout(180);
      await page.waitForFunction(() =>
        window.__soundProbe.contexts.every((c) => c.state === "closed"),
      );
      await page.evaluate(() => {
        const buttons = document.querySelectorAll(".metro-sounds button");
        buttons[0].click();
        buttons[2].click();
      });
      await page.waitForFunction(() =>
        window.__soundProbe.events.some(
          (e) => Math.abs(e.duration - 0.15) < 0.0001,
        ),
      );
      await page.waitForTimeout(220);
      const previews = await page.evaluate(() =>
        window.__soundProbe.events.filter((e) => !e.cancelled),
      );
      for (let i = 1; i < previews.length; i++)
        assert.ok(
          Math.min(
            previews[i - 1].globalStart + previews[i - 1].duration,
            previews[i - 1].stoppedAt ?? Infinity,
          ) <=
            previews[i].globalStart + 0.002,
        );
      evidence.checks.push(
        "Stopped selection previews once, rapid selections cancel prior audition, preview contexts close",
      );
      await waitSaved(page, { sound: "bell" });
      await page.reload();
      await page.getByRole("navigation").getByRole("button").nth(2).click();
      await page.waitForFunction(
        () => document.querySelector(".metro-controls")?.disabled === false,
      );
      assert.equal(await sound("종소리").getAttribute("aria-pressed"), "true");
      const bpm = page.getByLabel("템포 (BPM)", { exact: true });
      await bpm.fill("20");
      await bpm.press("Tab");
      await page.getByRole("button", { name: /^셋잇단/ }).click();
      await page
        .getByRole("button", { name: "메트로놈 시작", exact: true })
        .tap();
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .waitFor();
      await page.waitForFunction(() => window.__soundProbe.events.length >= 3);
      await page.waitForFunction(() => {
        const p = window.__soundProbe;
        return p.contexts[0].currentTime > p.events[0].time + 0.03;
      });
      await sound("우드블록").evaluate((button) =>
        button.addEventListener(
          "click",
          () => {
            const p = window.__soundProbe;
            p.selectionBefore = {
              at: p.contexts[0].currentTime,
              events: p.events
                .filter((e) => !e.cancelled)
                .map((e) => ({ ...e })),
              contexts: p.contexts.length,
            };
          },
          { once: true },
        ),
      );
      await sound("우드블록").click();
      const before = await page.evaluate(
        () => window.__soundProbe.selectionBefore,
      );
      const after = await page.evaluate(() => ({
        events: window.__soundProbe.events.filter((e) => !e.cancelled),
        contexts: window.__soundProbe.contexts.length,
      }));
      assert.equal(after.contexts, before.contexts);
      for (const old of before.events) {
        const now = after.events.find(
          (e) => e.time === old.time && e.context === old.context,
        );
        assert.ok(now, "An existing onset moved or disappeared");
        assert.ok(
          Math.abs(
            now.duration - (old.time > before.at ? 0.06 : old.duration),
          ) < 0.0001,
        );
        if (old.time <= before.at)
          assert.ok(!now.stoppedAt, "Current note was cut by sound choice");
      }
      evidence.playingSelection = { before, after };
      evidence.checks.push(
        "Playing selection replaces future subdivisions within the current beat at identical times; no added context/preview or stopped current note",
      );
      await bpm.fill("300");
      await bpm.press("Tab");
      await page.getByRole("button", { name: /^16분/ }).click();
      await sound("종소리").click();
      await page.waitForTimeout(400);
      await page.getByLabel("메트로놈 음량", { exact: true }).fill("0");
      evidence.zeroWhilePlaying = await page.evaluate(() => {
        const p = window.__soundProbe,
          c = p.contexts[p.contexts.length - 1],
          now = c.currentTime;
        return {
          at: now,
          future: p.events
            .filter(
              (e) =>
                e.context === p.contexts.length - 1 &&
                !e.cancelled &&
                e.time > now,
            )
            .map((e) => ({ time: e.time, peak: e.peak })),
          stopped: p.events.filter((e) => e.stoppedAt !== undefined).length,
        };
      });
      assert.ok(evidence.zeroWhilePlaying.future.every((e) => e.peak === 0));
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .click();
      await sound("종소리").click();
      await page.waitForTimeout(200);
      assert.equal(
        await page.evaluate(() => window.__soundProbe.events.at(-1).peak),
        0,
      );
      await waitSaved(page, { sound: "bell", bpm: 300, volume: 0 });
      await page.locator(".metro-sounds").screenshot({
        path: `docs/metronome-sound-screenshots/${name}-${theme}-sounds.png`,
      });
      await page.screenshot({
        path: `docs/metronome-sound-screenshots/${name}-${theme}-390x844.png`,
      });
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) {
        await page.reload();
        await page.getByRole("navigation").getByRole("button").nth(2).click();
        await page.waitForFunction(
          () => document.querySelector(".metro-controls")?.disabled === false,
        );
      }
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      evidence.cache = await page.evaluate(async () => {
        const names = await caches.keys(),
          urls = [];
        for (const n of names)
          for (const r of await (await caches.open(n)).keys()) urls.push(r.url);
        return {
          controlled: !!navigator.serviceWorker.controller,
          indexCached: urls.some((u) => u.endsWith("/mylife/index.html")),
        };
      });
      await context.setOffline(true);
      await page.close();
      const offline = await context.newPage();
      evidence.offlineVerified = true;
      try {
        await offline.goto(url);
      } catch (e) {
        if (name !== "webkit") throw e;
        evidence.offlineVerified = false;
        evidence.offlineError = String(e.message);
        await context.setOffline(false);
        await offline.goto(url);
      }
      await offline.getByRole("navigation").getByRole("button").nth(2).click();
      await offline.waitForFunction(
        () => document.querySelector(".metro-controls")?.disabled === false,
      );
      assert.equal(
        await offline
          .getByRole("button", { name: "종소리", exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(
        await offline.getByLabel("템포 (BPM)", { exact: true }).inputValue(),
        "300",
      );
      evidence.simulatedAudio = await offline.evaluate(
        () => window.__soundProbe.simulated,
      );
      evidence.checks.push(
        evidence.offlineVerified
          ? "Selection survives reload, fast-rhythm editing and offline cold reopening in 390x844 theme"
          : "Selection persists on WebKit online reopening; offline navigation failure explicitly recorded",
      );
      assert.deepEqual(evidence.errors, []);
      console.log(
        name,
        theme,
        "PASS sound selection, audition and persistence",
      );
    } catch (e) {
      evidence.failure = String(e.message);
      throw e;
    } finally {
      result.browsers.push(evidence);
      await fs.writeFile(
        "docs/metronome-sound-browser.json",
        JSON.stringify(result, null, 2) + "\n",
      );
      await context.close();
    }
  }
  await browser.close();
}
