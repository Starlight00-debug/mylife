import { chromium } from "@playwright/test";
import fs from "node:fs/promises";
import crypto from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
const baselineOnly = process.argv.includes("--baseline");
const baselineText = (
  await fs.readFile(
    "docs/sound-baseline/deployed-metronome-audio.ts.txt",
    "utf8",
  )
).replace(/\r\n/g, "\n");
const source = stripTypeScriptTypes(
  baselineOnly
    ? baselineText
    : await fs.readFile("src/metronome-audio.ts", "utf8"),
);
const result = {
  at: new Date().toISOString(),
  sampleRate: 48000,
  volume: 100,
  measurementWindowSeconds: 0.2,
  onsetSeconds: 0.02,
  baselineDeployment: "fdd78bd80c6dbe99905e5b5f4325e2725b3926b1",
  rows: [],
};
if (baselineOnly) {
  const app = "https://starlight00-debug.github.io/mylife/",
    html = await (await fetch(app)).text();
  const path = html.match(/src="([^"]*assets\/index-[^"]+\.js)"/)[1];
  const bytes = Buffer.from(
    await (await fetch(new URL(path, app))).arrayBuffer(),
  );
  const local = (await fs.readdir("dist/assets")).find((n) =>
    n.endsWith(".js"),
  );
  const localBytes = await fs.readFile("dist/assets/" + local);
  const hash = (b) => crypto.createHash("sha256").update(b).digest("hex");
  try {
    const locked = JSON.parse(
      await fs.readFile("docs/sound-baseline/measurements.json", "utf8"),
    );
    assert.equal(
      hash(bytes),
      locked.baseline.liveAssetSha256,
      "Baseline is locked to the pre-change deployed bundle",
    );
    assert.equal(
      hash(Buffer.from(baselineText)),
      locked.baseline.sourceSha256,
      "Baseline source changed",
    );
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  assert.equal(
    hash(bytes),
    hash(localBytes),
    "Live deployed bundle must match the untouched pre-change build",
  );
  result.baseline = {
    liveAsset: path,
    liveAssetSha256: hash(bytes),
    localAsset: local,
    sourceSha256: hash(Buffer.from(baselineText)),
    liveMatchesUntouchedBuild: true,
  };
}
const browser = await chromium.launch(),
  page = await browser.newPage();
try {
  result.rows = await page.evaluate(
    async ({ source, baselineOnly }) => {
      const m = await import(
          URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
        ),
        rows = [];
      for (const sound of baselineOnly
        ? ["previous"]
        : ["woodblock", "electronic", "bell"])
        for (const kind of ["accent", "beat", "sub"]) {
          const ctx = new OfflineAudioContext(1, 48000 * 0.25, 48000);
          m.click(ctx, 0.02, kind, 100, sound);
          const pcm = (await ctx.startRendering())
            .getChannelData(0)
            .slice(960, 10560);
          let peak = 0,
            sum = 0,
            clipped = 0;
          for (const v of pcm) {
            peak = Math.max(peak, Math.abs(v));
            sum += v * v;
            if (Math.abs(v) >= 1) clipped++;
          }
          rows.push({
            sound,
            kind,
            peak,
            rms: Math.sqrt(sum / pcm.length),
            sampleCount: pcm.length,
            clippedSamples: clipped,
          });
        }
      return rows;
    },
    { source, baselineOnly },
  );
  for (const r of result.rows) {
    assert.ok(r.peak < 1);
    assert.equal(r.clippedSamples, 0);
  }
  if (!baselineOnly) {
    const old = JSON.parse(
      await fs.readFile("docs/sound-baseline/measurements.json", "utf8"),
    );
    for (const r of result.rows) {
      const before = old.rows.find((v) => v.kind === r.kind);
      r.previousPeak = before.peak;
      r.previousRms = before.rms;
      r.rmsRatio = r.rms / before.rms;
      assert.ok(r.rms > before.rms, `${r.sound}/${r.kind} must improve RMS`);
    }
  }
  if (!baselineOnly) {
    result.fast = await page.evaluate(async (source) => {
      const m = await import(
          URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
        ),
        out = [];
      for (const sound of ["woodblock", "electronic", "bell"])
        for (const rhythm of ["sixteenth", "1-3-1"])
          for (const volume of [100, 0]) {
            const ctx = new OfflineAudioContext(1, 48000 * 3, 48000),
              clock = new m.BeatClock(0.02),
              notes = [];
            while (clock.next < 2.7) {
              const pulses = clock.take({
                ...m.defaults,
                sound,
                rhythm,
                bpm: 300,
                volume,
              });
              for (let i = 0; i < pulses.length; i++) {
                const p = pulses[i],
                  gap = (pulses[i + 1]?.time ?? clock.next) - p.time,
                  node = m.click(ctx, p.time, p.kind, volume, sound, gap);
                notes.push({
                  time: p.time,
                  duration: node.buffer.duration,
                  gap,
                  kind: p.kind,
                });
              }
            }
            const pcm = (await ctx.startRendering()).getChannelData(0);
            let peak = 0,
              sum = 0,
              clipped = 0;
            for (const v of pcm) {
              peak = Math.max(peak, Math.abs(v));
              sum += v * v;
              if (Math.abs(v) >= 1) clipped++;
            }
            let overlaps = 0,
              minGap = Infinity;
            for (let i = 0; i < notes.length - 1; i++) {
              const gap = notes[i + 1].time - notes[i].time - notes[i].duration;
              minGap = Math.min(minGap, gap);
              if (gap < 0) overlaps++;
            }
            // Check the actual composite is zero well inside every reserved tail gap.
            let nonzeroGapSamples = 0;
            for (let i = 0; i < notes.length - 1; i++)
              for (
                let j =
                  Math.ceil((notes[i].time + notes[i].duration) * 48000) + 2;
                j < Math.floor(notes[i + 1].time * 48000) - 2;
                j++
              )
                if (pcm[j] !== 0) nonzeroGapSamples++;
            out.push({
              sound,
              rhythm,
              volume,
              peak,
              rms: Math.sqrt(sum / pcm.length),
              clippedSamples: clipped,
              overlaps,
              minGapSeconds: minGap,
              nonzeroGapSamples,
              notes,
            });
          }
      return out;
    }, source);
    for (const r of result.fast) {
      assert.equal(r.overlaps, 0);
      assert.equal(r.nonzeroGapSamples, 0);
      assert.equal(r.clippedSamples, 0);
      assert.ok(r.peak < 1);
      if (r.volume === 0) assert.equal(r.peak, 0);
    }
    result.bandEnergy = await page.evaluate(async (source) => {
      const m = await import(
          URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
        ),
        rows = [];
      for (const sound of ["woodblock", "electronic", "bell"])
        for (const kind of ["accent", "beat", "sub"]) {
          const raw = m.soundSamples(48000, sound, kind, 100),
            x = new Float32Array(9600);
          x.set(raw);
          let total = 0,
            band = 0;
          for (const v of x) total += v * v;
          for (let k = 400; k <= 800; k++) {
            const a = 2 * Math.cos((2 * Math.PI * k) / x.length);
            let q1 = 0,
              q2 = 0;
            for (const v of x) {
              const q = v + a * q1 - q2;
              q2 = q1;
              q1 = q;
            }
            band += (2 * (q1 * q1 + q2 * q2 - a * q1 * q2)) / x.length;
          }
          rows.push({ sound, kind, ratio2to4kHz: band / total });
        }
      return rows;
    }, source);
    for (const r of result.bandEnergy) assert.ok(r.ratio2to4kHz > 0.8);
  }
  await fs.writeFile(
    baselineOnly
      ? "docs/sound-baseline/measurements.json"
      : "docs/metronome-sounds-waveform.json",
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      ...result,
      fast: result.fast?.map(({ notes, ...r }) => ({
        ...r,
        noteCount: notes.length,
      })),
    }),
  );
} finally {
  await browser.close();
}
