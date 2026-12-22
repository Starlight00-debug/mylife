import "fake-indexeddb/auto";
import { describe, it, expect, vi } from "vitest";
import {
  BeatClock,
  clampBpm,
  customRhythm,
  defaults,
  readMetro,
  rhythms,
  soundLength,
  MetroAudio,
  spinStep,
} from "../src/metronome-audio";
import { exportBackup, importBackup } from "../src/backup";
import { setSetting, setting, db } from "../src/data";
it("accelerates spin increments exactly at 1.5 seconds", () => {
  expect(spinStep(400)).toBe(1);
  expect(spinStep(1499)).toBe(1);
  expect(spinStep(1500)).toBe(5);
  expect(spinStep(3000)).toBe(5);
});

it.each([true, false])(
  "uses a start gesture resume, playback session or media fallback, and recovers interruptions (session=%s)",
  async (supported) => {
    const resume = vi.fn(async () => {}),
      play = vi.fn(async () => {}),
      pause = vi.fn();
    class FakeContext {
      state = "suspended";
      onstatechange: (() => void) | null = null;
      resume = resume;
      close = async () => {};
    }
    class FakeMedia {
      loop = false;
      setAttribute() {}
      play = play;
      pause = pause;
    }
    const windowEvents = new EventTarget(),
      documentEvents = Object.assign(new EventTarget(), {
        visibilityState: "visible",
      });
    const session = { type: "auto" };
    vi.stubGlobal("AudioContext", FakeContext);
    vi.stubGlobal("Audio", FakeMedia);
    vi.stubGlobal("window", windowEvents);
    vi.stubGlobal("document", documentEvents);
    vi.stubGlobal("navigator", supported ? { audioSession: session } : {});
    const audio = new MetroAudio(
      () => defaults,
      () => {},
      () => {},
    );
    try {
      const pending = audio.start();
      expect(resume).toHaveBeenCalledTimes(1); // Called synchronously, before awaiting.
      expect(play).toHaveBeenCalledTimes(supported ? 0 : 1);
      await pending;
      if (supported) expect(session.type).toBe("playback");
      else expect(audio.fallback?.loop).toBe(true);
      const ctx = audio.ctx as unknown as FakeContext;
      ctx.state = "interrupted";
      documentEvents.visibilityState = "hidden";
      ctx.onstatechange?.();
      expect(resume).toHaveBeenCalledTimes(1);
      documentEvents.visibilityState = "visible";
      documentEvents.dispatchEvent(new Event("visibilitychange"));
      expect(resume).toHaveBeenCalledTimes(2);
      ctx.state = "suspended";
      ctx.onstatechange?.();
      expect(resume).toHaveBeenCalledTimes(3);
      audio.stop();
      windowEvents.dispatchEvent(new Event("focus"));
      expect(resume).toHaveBeenCalledTimes(3);
    } finally {
      audio.close();
      vi.unstubAllGlobals();
    }
  },
);

it("permits draft blanks and clamps only committed numeric BPMs to 20–300", () => {
  expect(clampBpm("", 91)).toBe(91);
  expect(clampBpm("0", 91)).toBe(20);
  expect(clampBpm("19", 91)).toBe(20);
  expect(clampBpm("301", 91)).toBe(300);
  expect(clampBpm("123", 91)).toBe(123);
});
describe("audible onsets and visual length proportions share the rhythm definition", () => {
  it.each([
    ["basic", [[1]], [0]],
    ["eighth", [[0.5, 0.5]], [0, 0.5]],
    ["triplet", [[1 / 3, 1 / 3, 1 / 3]], [0, 1 / 3, 2 / 3]],
    ["sixteenth", [[0.25, 0.25, 0.25, 0.25]], [0, 0.25, 0.5, 0.75]],
    ["dotted", [[0.75, 0.25]], [0, 0.75]],
    ["reverse-dotted", [[0.25, 0.75]], [0, 0.25]],
  ] as const)("%s length and onset ratios", (id, lengths, times) => {
    expect(rhythms.find((r) => r.id === id)?.beats).toEqual(lengths);
    const pulses = new BeatClock(0).take({ ...defaults, bpm: 60, rhythm: id });
    expect(pulses.map((p) => p.time)).toEqual(times);
  });
  it("1-3-1 loops three beats and accents only the group start regardless of meter", () => {
    const clock = new BeatClock(0),
      c = { ...defaults, bpm: 60, meter: "2/4", rhythm: "1-3-1" };
    const beats = Array.from({ length: 6 }, () => clock.take(c));
    expect(beats.map((b) => b.length)).toEqual([1, 3, 1, 1, 3, 1]);
    expect(
      beats
        .flat()
        .filter((p) => p.kind === "accent")
        .map((p) => p.time),
    ).toEqual([0, 3]);
    expect(beats[1].map((p) => p.time)).toEqual([1, 1 + 1 / 3, 1 + 2 / 3]);
  });
});
it("changes tempo/rhythm at the next beat without duplicate boundaries or restarting the clock", () => {
  const clock = new BeatClock(0);
  expect(clock.take({ ...defaults, bpm: 60 }).map((p) => p.time)).toEqual([0]);
  expect(
    clock.take({ ...defaults, bpm: 120, rhythm: "dotted" }).map((p) => p.time),
  ).toEqual([1, 1.375]);
  expect(
    clock
      .take({ ...defaults, bpm: 120, rhythm: "reverse-dotted" })
      .map((p) => p.time),
  ).toEqual([1.5, 1.625]);
  expect(clock.next).toBe(2);
});
it("restarts meter and rhythm on the next boundary with exactly one first accent, while BPM alone keeps beat position", () => {
  const clock = new BeatClock(0),
    base = { ...defaults, bpm: 120 };
  expect(clock.take(base)[0]).toMatchObject({
    time: 0,
    kind: "accent",
    beat: 0,
  });
  expect(clock.take(base)[0]).toMatchObject({
    time: 0.5,
    kind: "beat",
    beat: 1,
  });
  expect(clock.take({ ...base, meter: "3/4" })[0]).toMatchObject({
    time: 1,
    kind: "accent",
    beat: 0,
  });
  expect(clock.take({ ...base, meter: "3/4", bpm: 60 })[0]).toMatchObject({
    time: 1.5,
    kind: "beat",
    beat: 1,
  });
  const grouped = clock.take({ ...base, meter: "3/4", rhythm: "1-3-1" });
  expect(grouped).toEqual([{ time: 2.5, kind: "accent", beat: 0 }]);
  expect(clock.take({ ...base, meter: "6/8", rhythm: "1-3-1" })).toEqual([
    { time: 3, kind: "accent", beat: 0 },
  ]);
  const dotted = clock.take({ ...base, meter: "6/8", rhythm: "dotted" });
  expect(dotted).toEqual([
    { time: 3.5, kind: "accent", beat: 0 },
    { time: 3.875, kind: "sub", beat: 0 },
  ]);
  expect(new Set([...grouped, ...dotted].map((p) => p.time)).size).toBe(3);
});
it("keeps the pending boundary and timing when restoring a queued meter/rhythm checkpoint", () => {
  const c = { ...defaults, bpm: 120 },
    clock = new BeatClock(0);
  clock.take(c);
  clock.take(c);
  const queued = Object.assign(new BeatClock(clock.next), {
    count: clock.count,
    group: clock.group,
    rhythm: clock.rhythm,
    meter: clock.meter,
  });
  const old = clock.take(c);
  const replacement = queued.take({ ...c, meter: "6/8", rhythm: "dotted" });
  expect(replacement[0]).toEqual({
    time: old[0].time,
    kind: "accent",
    beat: 0,
  });
  expect(replacement.map((p) => p.time)).toEqual([1, 1.375]);
  expect(queued.next).toBe(clock.next);
});
it("replans an already queued future beat for last-moment edits without stopping the sounding beat", () => {
  const future = { stop: vi.fn() },
    sounding = { stop: vi.fn() },
    pump = vi.fn();
  const checkpoint = new BeatClock(1);
  const state = {
    active: true,
    ctx: { currentTime: 0.98 },
    pending: { time: 1, clock: checkpoint, nodes: [future], visuals: [] },
    clock: new BeatClock(2),
    nodes: new Set([future, sounding]),
    notes: new Map(),
    visuals: new Set(),
    pump,
  };
  MetroAudio.prototype.refresh.call(state as unknown as MetroAudio);
  expect(future.stop).toHaveBeenCalledTimes(1);
  expect(sounding.stop).not.toHaveBeenCalled();
  expect(state.clock).toBe(checkpoint);
  expect(state.clock.next).toBe(1);
  expect(pump).toHaveBeenCalledTimes(1);
  state.pending = {
    time: 0.9,
    clock: checkpoint,
    nodes: [sounding],
    visuals: [],
  };
  MetroAudio.prototype.refresh.call(state as unknown as MetroAudio);
  expect(sounding.stop).not.toHaveBeenCalled();
  expect(pump).toHaveBeenCalledTimes(1);
});
it("uses an eighth note as each 6/8 beat and accents six beats per bar", () => {
  const clock = new BeatClock(0),
    c = { ...defaults, bpm: 60, meter: "6/8" };
  const pulses = Array.from({ length: 7 }, () => clock.take(c)).flat();
  expect(pulses.map((p) => p.time)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(pulses.filter((p) => p.kind === "accent").map((p) => p.time)).toEqual([
    0, 6,
  ]);
});
it("validates up to eight custom beats of one to six equal notes", () => {
  expect(customRhythm("mine", "1-3-1")?.beats.map((b) => b.length)).toEqual([
    1, 3, 1,
  ]);
  expect(customRhythm("max", "6-6-6-6-6-6-6-6")?.beats).toHaveLength(8);
  for (const p of ["0", "7", "1-", "1-1-1-1-1-1-1-1-1"])
    expect(customRhythm("bad", p)).toBeNull();
  expect(customRhythm("", "1-3-1")).toBeNull();
  expect(soundLength("bell", 60 / 300 / 6)).toBeLessThan(60 / 300 / 6);
});
it("round trips preferences and custom rhythms in settings while accepting older backups without them", async () => {
  const c = {
    ...defaults,
    bpm: 123,
    meter: "6/8",
    rhythm: "dotted",
    volume: 75,
    sound: "bell",
    custom: [customRhythm("saved", "1-3-1")!],
  };
  await setSetting("metronome", JSON.stringify(c));
  const backup = await exportBackup();
  await setSetting("metronome", "{}");
  await importBackup(JSON.stringify(backup));
  expect(readMetro(await setting("metronome"))).toEqual(c);
  backup.tables.settings = backup.tables.settings.filter(
    (s) => s.key !== "metronome",
  );
  await importBackup(JSON.stringify(backup));
  expect(readMetro(await setting("metronome"))).toEqual(defaults);
  await db.delete();
});
