import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const url = process.env.PREVIEW_URL ?? "http://127.0.0.1:4173/mylife/";
const result = {
  url,
  at: new Date().toISOString(),
  round: 1,
  browsers: [],
  limitations: [
    "Windows WebKit audio is simulated for UI-only playback state; no real iPhone sound or system settings checked.",
  ],
};
const rgb = (s) =>
  s
    .match(/[\d.]+/g)
    .slice(0, 3)
    .map(Number);
const lum = (s) =>
  rgb(s)
    .map((v) => {
      v /= 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) =>
  (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
await fs.mkdir("docs/metronome-qa1-screenshots", { recursive: true });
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
      evidence = { name, theme, errors: [], contrast: [], checks: [] };
    page.on("pageerror", (e) => evidence.errors.push(e.message));
    await page.addInitScript(() => {
      window.__qaAudio = { starts: [], simulated: !window.AudioContext };
      if (!window.AudioContext) {
        window.AudioContext = class {
          state = "running";
          destination = {};
          start = performance.now();
          get currentTime() {
            return (performance.now() - this.start) / 1000;
          }
          resume() {
            this.state = "running";
            return Promise.resolve();
          }
          close() {
            this.state = "closed";
            return Promise.resolve();
          }
          createGain() {
            return {
              gain: {
                setValueAtTime() {},
                linearRampToValueAtTime() {},
                exponentialRampToValueAtTime() {},
              },
              connect() {},
              disconnect() {},
            };
          }
          createOscillator() {
            return {
              frequency: { value: 0 },
              connect() {},
              disconnect() {},
              start() {},
              stop() {},
              addEventListener() {},
            };
          }
        };
        HTMLMediaElement.prototype.play = () => Promise.resolve();
        HTMLMediaElement.prototype.pause = () => {};
      }
      const Original = window.AudioContext;
      window.AudioContext = class extends Original {
        createOscillator() {
          window.__qaAudio.context = this;
          const osc = super.createOscillator(),
            start = osc.start.bind(osc),
            stop = osc.stop.bind(osc);
          let event;
          osc.start = (time) => {
            event = { time, frequency: osc.frequency.value, cancelled: false };
            window.__qaAudio.starts.push(event);
            start(time);
          };
          osc.stop = (time) => {
            if (time === undefined && event && event.time > this.currentTime)
              event.cancelled = true;
            stop(time);
          };
          return osc;
        }
      };
    });
    try {
      await page.goto(url);
      const nav = (tab) =>
        page
          .getByRole("navigation")
          .getByRole("button", { name: tab, exact: true })
          .click();
      await nav("피아노");
      await page.waitForFunction(
        () => document.querySelector(".metro-controls")?.disabled === false,
      );
      await page.getByText("직접 만들기", { exact: true }).click();
      await page.getByLabel("리듬 이름", { exact: true }).fill("대비 확인");
      await page
        .getByLabel("박마다 음 수 (1~6, 최대 8박)", { exact: true })
        .fill("2-1");
      await page
        .getByRole("button", { name: "리듬 저장", exact: true })
        .click();
      const buttons = page.locator(".metro-rhythms button");
      assert.equal(await buttons.count(), 8);
      for (let i = 0; i < 8; i++) {
        await buttons.nth(i).click();
        const rows = await buttons.evaluateAll((es) =>
          es.map((e) => {
            const c = getComputedStyle(e);
            return {
              name: e.querySelector("span").textContent,
              selected: e.getAttribute("aria-pressed") === "true",
              color: c.color,
              background: c.backgroundColor,
              border: c.borderColor,
              bar: getComputedStyle(e.querySelector("i")).backgroundColor,
            };
          }),
        );
        for (const r of rows) {
          const textRatio = contrast(r.color, r.background),
            barRatio = contrast(r.bar, r.background);
          assert.ok(textRatio >= 4.5);
          assert.ok(barRatio >= 3);
          evidence.contrast.push({ ...r, textRatio, barRatio });
        }
      }
      evidence.minimumSelected = Math.min(
        ...evidence.contrast.filter((r) => r.selected).map((r) => r.textRatio),
      );
      evidence.minimumUnselected = Math.min(
        ...evidence.contrast.filter((r) => !r.selected).map((r) => r.textRatio),
      );
      evidence.contrast = [
        ...new Map(
          evidence.contrast.map((r) => [r.name + ":" + r.selected, r]),
        ).values(),
      ];
      await buttons.first().click();
      await page.locator(".metro-rhythms").screenshot({
        path: `docs/metronome-qa1-screenshots/${name}-${theme}-rhythms.png`,
      });
      const bpm = page.getByLabel("템포 (BPM)", { exact: true });
      await bpm.fill("120");
      await bpm.press("Tab");
      await page.getByLabel("메트로놈 음량", { exact: true }).fill("0");
      await page
        .getByRole("button", { name: "메트로놈 시작", exact: true })
        .tap();
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .waitFor();
      // The card is visible here: no duplicate compact control.
      assert.equal(await page.locator(".metro-mini").count(), 0);
      await page.waitForFunction(() => {
        const a = window.__qaAudio,
          s = a.starts.filter((e) => !e.cancelled);
        return s.length >= 2 && a.context.currentTime > s[1].time + 0.08;
      });
      await page.getByLabel("박자", { exact: true }).evaluate((e) =>
        e.addEventListener(
          "change",
          () => {
            window.__qaAudio.meterChangedAt =
              window.__qaAudio.context.currentTime;
          },
          { once: true },
        ),
      );
      await page.getByLabel("박자", { exact: true }).selectOption("3/4");
      await page.waitForFunction(() =>
        window.__qaAudio.starts.some(
          (e) => !e.cancelled && e.time > window.__qaAudio.meterChangedAt,
        ),
      );
      const meterChanged = await page.evaluate(
        () => window.__qaAudio.meterChangedAt,
      );
      const meterStarts = await page.evaluate(() =>
        window.__qaAudio.starts.filter((e) => !e.cancelled),
      );
      evidence.meterStarts = meterStarts;
      const changedIndex = meterStarts.findIndex((e) => e.time > meterChanged);
      evidence.meterInterval =
        changedIndex > 0
          ? meterStarts[changedIndex].time - meterStarts[changedIndex - 1].time
          : null;
      const simulated = await page.evaluate(() => window.__qaAudio.simulated);
      if (!simulated) {
        assert.equal(meterStarts[changedIndex].frequency, 2400);
        assert.ok(Math.abs(evidence.meterInterval - 0.5) < 0.01);
      }
      evidence.meterChangedAt = meterChanged;
      await page.waitForFunction(() => {
        const a = window.__qaAudio,
          s = a.starts.filter((e) => !e.cancelled);
        return a.context.currentTime > s[2].time + 0.05;
      });
      await page.getByRole("button", { name: /^붓점/ }).click();
      await page.waitForFunction(
        () => window.__qaAudio.starts.filter((e) => !e.cancelled).length >= 5,
      );
      evidence.audio = {
        simulated,
        meterChanged,
        starts: await page.evaluate(() =>
          window.__qaAudio.starts.filter((e) => !e.cancelled),
        ),
      };
      for (let i = 1; i < evidence.audio.starts.length; i++)
        assert.ok(
          evidence.audio.starts[i].time - evidence.audio.starts[i - 1].time >=
            0.03,
        );
      evidence.checks.push(
        "Meter next boundary first accent; live rhythm changes preserve ordered, non-overlapping scheduled onsets",
      );
      const checkDock = async () => {
        const mini = page.locator(".metro-mini");
        await mini.waitFor();
        const geo = await page.evaluate(() => {
          const mini = document
              .querySelector(".metro-mini")
              .getBoundingClientRect(),
            nav = document.querySelector("nav").getBoundingClientRect(),
            scroll = document
              .querySelector(".app-scroll")
              .getBoundingClientRect();
          const controls = [
            ...document.querySelectorAll(
              ".app-scroll button,.app-scroll input,.app-scroll select,.app-scroll textarea",
            ),
          ]
            .filter((e) => e.getClientRects().length)
            .map((e) => {
              const b = e.getBoundingClientRect();
              return {
                text:
                  e.getAttribute("aria-label") ?? e.textContent.slice(0, 30),
                b: {
                  top: b.top,
                  bottom: b.bottom,
                  left: b.left,
                  right: b.right,
                },
              };
            });
          return {
            mini: {
              top: mini.top,
              bottom: mini.bottom,
              left: mini.left,
              right: mini.right,
            },
            nav: { top: nav.top, bottom: nav.bottom },
            scroll: { top: scroll.top, bottom: scroll.bottom },
            width: innerWidth,
            controls,
          };
        });
        assert.ok(geo.scroll.bottom <= geo.mini.top + 0.5);
        assert.ok(geo.mini.bottom <= geo.nav.top + 0.5);
        assert.ok(geo.mini.left >= 0 && geo.mini.right <= geo.width + 0.5);
        // Scroll clipping ends above the dock, including partially visible controls.
        for (const c of geo.controls)
          if (c.b.top < geo.scroll.bottom && c.b.bottom > geo.scroll.top)
            assert.ok(
              Math.min(c.b.bottom, geo.scroll.bottom) <= geo.mini.top + 0.5,
            );
        const { controls, ...bounds } = geo;
        return { ...bounds, checkedControls: controls.length };
      };
      for (const tab of ["홈", "운동"]) {
        await nav(tab);
        await page
          .getByRole("button", { name: "메트로놈 ♩=120 정지", exact: true })
          .waitFor();
        await checkDock();
        await page.screenshot({
          path: `docs/metronome-qa1-screenshots/${name}-${theme}-${tab === "홈" ? "home" : "workout"}.png`,
        });
        const lastControl = page
          .locator(
            ".app-scroll button,.app-scroll input,.app-scroll select,.app-scroll textarea",
          )
          .filter({ visible: true })
          .last();
        await lastControl.scrollIntoViewIfNeeded();
        const controlBox = await lastControl.boundingBox(),
          dockBox = await page.locator(".metro-mini").boundingBox();
        assert.ok(
          controlBox.y + controlBox.height <= dockBox.y + 0.5,
          "Last control cannot be scrolled clear of compact stop dock",
        );
      }
      await page.getByRole("button", { name: "설정", exact: true }).click();
      await checkDock();
      await nav("피아노");
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .scrollIntoViewIfNeeded();
      await page.waitForFunction(() => !document.querySelector(".metro-mini"));
      await page
        .locator(".app-scroll")
        .evaluate((e) => e.scrollTo(0, e.scrollHeight));
      await page.locator(".metro-mini").waitFor();
      await page.locator(".metro-mini").click();
      await page.waitForFunction(() => !document.querySelector(".metro-mini"));
      const stopped = await page.evaluate(() => window.__qaAudio.starts.length);
      await page.waitForTimeout(600);
      assert.equal(
        await page.evaluate(() => window.__qaAudio.starts.length),
        stopped,
      );
      // Start again to exercise stop on another tab and responsive/safe-area reservation.
      await page
        .getByRole("button", { name: "메트로놈 시작", exact: true })
        .click();
      await page
        .getByRole("button", { name: "메트로놈 정지", exact: true })
        .waitFor();
      await nav("홈");
      evidence.geometry = [];
      for (const [width, height] of [
        [320, 844],
        [375, 844],
        [390, 844],
        [430, 844],
        [844, 390],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(50);
        evidence.geometry.push(await checkDock());
      }
      await page.locator(".metro-mini").click();
      await page.waitForFunction(() => !document.querySelector(".metro-mini"));
      evidence.checks.push(
        "Playback survives home/workout/settings/scroll; compact BPM and stop; no duplicate with visible card; content clipped above dock at 320/375/390/430 and landscape; remote stop cancels scheduling",
      );
      assert.deepEqual(evidence.errors, []);
      console.log(
        name,
        theme,
        "PASS contrast",
        evidence.minimumUnselected,
        evidence.minimumSelected,
        "and compact stop UI",
      );
    } catch (e) {
      evidence.failure = String(e.message);
      throw e;
    } finally {
      result.browsers.push(evidence);
      await fs.writeFile(
        "docs/metronome-qa1-browser.json",
        JSON.stringify(result, null, 2) + "\n",
      );
      await context.close();
    }
  }
  await browser.close();
}
