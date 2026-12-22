import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  BeatClock,
  defaults,
  MetroAudio,
  readMetro,
  soundLength,
  soundSamples,
  sounds,
  type Pulse,
} from "../src/metronome-audio";
const previous = JSON.parse(
  readFileSync("docs/sound-baseline/measurements.json", "utf8"),
).rows as { kind: string; peak: number; rms: number }[];
const stats = (samples: Float32Array, window = 9600) => ({
  peak: samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
  rms: Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / window),
});
it("zero volume stops a sounding note and replaces every queued note with silent samples without extra onsets", () => {
  const sounding = { stop: vi.fn() },
    future = { stop: vi.fn() },
    replacement = { stop: vi.fn() };
  const current = {
      pulse: { time: 0.05, kind: "accent", beat: 0 },
      gap: 0.2,
      volume: 100,
    },
    next = {
      pulse: { time: 0.15, kind: "sub", beat: 0 },
      gap: 0.05,
      volume: 100,
    };
  const note = vi.fn(() => replacement),
    state = {
      ctx: { currentTime: 0.1 },
      config: () => ({ ...defaults, volume: 0 }),
      nodes: new Set([sounding, future]),
      notes: new Map([
        [sounding, current],
        [future, next],
      ]),
      pending: { nodes: [future] },
      note,
      changeSound: MetroAudio.prototype.changeSound,
    };
  MetroAudio.prototype.mute.call(state as unknown as MetroAudio);
  expect(sounding.stop).toHaveBeenCalledTimes(1);
  expect(future.stop).toHaveBeenCalledTimes(1);
  expect(note).toHaveBeenCalledExactlyOnceWith(
    next.pulse,
    0.05,
    0,
    "woodblock",
  );
  expect(state.notes.has(sounding)).toBe(false);
  expect(state.pending.nodes).toEqual([replacement]);
});
it("opens old settings and backups without a sound field as woodblock while retaining all other controls", () => {
  const old = {
    bpm: 137,
    meter: "6/8",
    rhythm: "dotted",
    volume: 75,
    custom: [],
  };
  expect(readMetro(JSON.stringify(old))).toEqual({
    ...old,
    sound: "woodblock",
  });
  expect(readMetro(JSON.stringify({ ...old, sound: "unknown" })).sound).toBe(
    "woodblock",
  );
  for (const s of sounds)
    expect(readMetro(JSON.stringify({ ...old, sound: s.id })).sound).toBe(s.id);
});
describe.each(sounds)("$name waveform", ({ id }) => {
  it.each(["accent", "beat", "sub"] as const)(
    "keeps %s peak, increases equal-window RMS and stays silent at zero",
    (kind) => {
      const before = previous.find((r) => r.kind === kind)!;
      for (const gap of [Infinity, 0.05, 0.2 / 3, 0.2 / 6]) {
        const pcm = soundSamples(48000, id, kind, 100, gap),
          s = stats(pcm);
        expect(s.peak).toBeCloseTo(before.peak, 6);
        expect(s.peak).toBeLessThan(1);
        expect(s.rms).toBeGreaterThan(before.rms);
        expect(pcm[0]).toBe(0);
        expect(Math.abs(pcm[pcm.length - 1])).toBe(0);
        expect(pcm.length / 48000).toBeLessThan(gap);
        expect(stats(soundSamples(48000, id, kind, 0, gap)).peak).toBe(0);
      }
    },
  );
  it("retains role strength ratios and differentiates timbres", () => {
    const a = stats(soundSamples(48000, id, "accent", 100)),
      b = stats(soundSamples(48000, id, "beat", 100)),
      s = stats(soundSamples(48000, id, "sub", 100));
    expect(b.rms / a.rms).toBeGreaterThanOrEqual(0.8);
    expect(s.rms / a.rms).toBeGreaterThanOrEqual(0.65);
    const pcm = soundSamples(48000, id, "accent", 100, 0.05);
    for (const other of sounds.filter((s) => s.id !== id)) {
      const compared = soundSamples(48000, other.id, "accent", 100, 0.05);
      expect(pcm.some((v, i) => Math.abs(v - compared[i]) > 0.01)).toBe(true);
    }
  });
  it.each(["sixteenth", "1-3-1"])(
    "does not overlap 300 BPM %s notes or clip their composite",
    (rhythm) => {
      const clock = new BeatClock(0),
        config = { ...defaults, bpm: 300, rhythm, sound: id };
      const pulses: { pulse: Pulse; gap: number }[] = [];
      while (clock.next < 2) {
        const beat = clock.take(config);
        beat.forEach((pulse, i) =>
          pulses.push({
            pulse,
            gap: (beat[i + 1]?.time ?? clock.next) - pulse.time,
          }),
        );
      }
      const mixed = new Float32Array(48000 * 3);
      pulses.forEach(({ pulse, gap }, i) => {
        const pcm = soundSamples(48000, id, pulse.kind, 100, gap);
        expect(pcm.length / 48000).toBeLessThanOrEqual(soundLength(id, gap));
        if (i + 1 < pulses.length)
          expect(pulse.time + pcm.length / 48000).toBeLessThan(
            pulses[i + 1].pulse.time,
          );
        const offset = Math.round(pulse.time * 48000);
        pcm.forEach((v, j) => (mixed[offset + j] += v));
      });
      expect(stats(mixed, mixed.length).peak).toBeLessThan(1);
    },
  );
});
it("applies a playing selection to future notes at their original times with no extra preview or stopped current note", () => {
  const sounding = { stop: vi.fn() },
    future = { stop: vi.fn() },
    replacement = { stop: vi.fn() };
  const old = {
      pulse: { time: 0.05, kind: "accent", beat: 0 },
      gap: 0.05,
      volume: 100,
    },
    next = {
      pulse: { time: 0.15, kind: "sub", beat: 0 },
      gap: 0.05,
      volume: 100,
    };
  const note = vi.fn(() => replacement),
    state = {
      ctx: { currentTime: 0.1 },
      config: () => ({ ...defaults, sound: "bell" }),
      nodes: new Set([sounding, future]),
      notes: new Map([
        [sounding, old],
        [future, next],
      ]),
      pending: { nodes: [future] },
      note,
    };
  MetroAudio.prototype.changeSound.call(state as unknown as MetroAudio);
  expect(sounding.stop).not.toHaveBeenCalled();
  expect(future.stop).toHaveBeenCalledTimes(1);
  expect(note).toHaveBeenCalledExactlyOnceWith(next.pulse, 0.05, 100, "bell");
  expect(state.pending.nodes).toEqual([replacement]);
});
