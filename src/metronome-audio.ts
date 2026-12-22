export type Rhythm = { id: string; name: string; beats: number[][] };
export const spinStep = (heldMs: number) => (heldMs >= 1500 ? 5 : 1);
export const rhythms: Rhythm[] = [
  { id: "basic", name: "기본", beats: [[1]] },
  { id: "eighth", name: "8분", beats: [[1 / 2, 1 / 2]] },
  { id: "triplet", name: "셋잇단", beats: [[1 / 3, 1 / 3, 1 / 3]] },
  { id: "sixteenth", name: "16분", beats: [[0.25, 0.25, 0.25, 0.25]] },
  { id: "dotted", name: "붓점", beats: [[0.75, 0.25]] },
  { id: "reverse-dotted", name: "반붓점", beats: [[0.25, 0.75]] },
  { id: "1-3-1", name: "1-3-1", beats: [[1], [1 / 3, 1 / 3, 1 / 3], [1]] },
];
export type MetroSettings = {
  bpm: number;
  meter: string;
  rhythm: string;
  volume: number;
  custom: Rhythm[];
};
export const defaults: MetroSettings = {
  bpm: 80,
  meter: "4/4",
  rhythm: "basic",
  volume: 100,
  custom: [],
};
export function clampBpm(raw: string, previous: number) {
  return raw.trim() === "" || Number.isNaN(Number(raw))
    ? previous
    : Math.min(300, Math.max(20, Math.round(Number(raw))));
}
export function customRhythm(name: string, pattern: string): Rhythm | null {
  if (!name.trim() || !/^[1-6](?:\s*-\s*[1-6]){0,7}$/.test(pattern.trim()))
    return null;
  const counts = pattern.split("-").map(Number);
  return {
    id: crypto.randomUUID(),
    name: name.trim(),
    beats: counts.map((n) => Array.from({ length: n }, () => 1 / n)),
  };
}
export function readMetro(raw: string): MetroSettings {
  try {
    const p = JSON.parse(raw);
    const custom = Array.isArray(p.custom)
      ? p.custom.filter(
          (r: Rhythm) =>
            typeof r?.id === "string" &&
            typeof r.name === "string" &&
            Array.isArray(r.beats) &&
            r.beats.length >= 1 &&
            r.beats.length <= 8 &&
            r.beats.every(
              (b) =>
                Array.isArray(b) &&
                b.length >= 1 &&
                b.length <= 6 &&
                b.every(
                  (v) =>
                    Number.isFinite(v) && Math.abs(v - 1 / b.length) < 1e-8,
                ),
            ),
        )
      : [];
    return {
      bpm: clampBpm(String(p.bpm ?? ""), 80),
      meter: ["2/4", "3/4", "4/4", "6/8"].includes(p.meter) ? p.meter : "4/4",
      rhythm: [...rhythms, ...custom].some((r) => r.id === p.rhythm)
        ? p.rhythm
        : "basic",
      volume: Number.isFinite(p.volume)
        ? Math.min(100, Math.max(0, p.volume))
        : 100,
      custom,
    };
  } catch {
    return { ...defaults, custom: [] };
  }
}
export type Pulse = {
  time: number;
  kind: "accent" | "beat" | "sub";
  beat: number;
};
// A single persistent clock reads new controls only at beat boundaries.
export class BeatClock {
  next: number;
  count = 0;
  group = 0;
  rhythm = "";
  meter = "";
  constructor(start: number) {
    this.next = start;
  }
  take(config: MetroSettings): Pulse[] {
    const r =
      [...rhythms, ...config.custom].find((r) => r.id === config.rhythm) ??
      rhythms[0];
    if (this.rhythm !== r.id || this.meter !== config.meter) {
      this.count = 0;
      this.group = 0;
      this.rhythm = r.id;
      this.meter = config.meter;
    }
    const grouped = r.beats.length > 1;
    const step = grouped
      ? this.group % r.beats.length
      : this.count % Number(config.meter.split("/")[0]);
    const lengths = r.beats[grouped ? step : 0];
    let offset = 0;
    const pulses = lengths.map((length, i): Pulse => {
      const pulse = {
        time: this.next + (offset * 60) / config.bpm,
        kind: i ? "sub" : step === 0 ? "accent" : "beat",
        beat: step,
      } as Pulse;
      offset += length;
      return pulse;
    });
    this.next += 60 / config.bpm;
    this.count++;
    this.group++;
    return pulses;
  }
}
export const clickDuration = 0.03; // < 60 / 300 / 6: even the fastest custom subdivisions cannot overlap.
export function click(
  ctx: BaseAudioContext,
  time: number,
  kind: Pulse["kind"],
  volume: number,
) {
  const oscillator = ctx.createOscillator(),
    gain = ctx.createGain();
  const strength =
    ({ accent: 0.98, beat: 0.86, sub: 0.74 }[kind] * volume) / 100;
  oscillator.type = "sine";
  oscillator.frequency.value = { accent: 2400, beat: 1800, sub: 1200 }[kind];
  gain.gain.setValueAtTime(0, time);
  if (strength > 0) {
    gain.gain.linearRampToValueAtTime(strength, time + 0.001);
    gain.gain.setValueAtTime(strength, time + 0.004);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.00001, strength * 0.001),
      time + 0.028,
    );
    gain.gain.linearRampToValueAtTime(0, time + clickDuration);
  }
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(time);
  oscillator.stop(time + clickDuration);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
  return oscillator;
}
// A generated silent PCM WAV keeps the media playback route open on older iOS.
function silentWav() {
  const data = new Uint8Array(44 + 4000 * 2),
    view = new DataView(data.buffer);
  const word = (offset: number, value: string) =>
    [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, data.length - 8, true);
  word(8, "WAVE");
  word(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, data.length - 44, true);
  return "data:audio/wav;base64," + btoa(String.fromCharCode(...data));
}
export class MetroAudio {
  ctx: AudioContext;
  fallback: HTMLAudioElement | null = null;
  clock: BeatClock | null = null;
  timer: ReturnType<typeof setInterval> | undefined;
  nodes = new Set<OscillatorNode>();
  visuals = new Set<ReturnType<typeof setTimeout>>();
  active = false;
  pending: {
    clock: BeatClock;
    time: number;
    nodes: OscillatorNode[];
    visuals: ReturnType<typeof setTimeout>[];
  } | null = null;
  private config: () => MetroSettings;
  private visual: (p: Pulse) => void;
  private failed: () => void;
  constructor(
    config: () => MetroSettings,
    visual: (p: Pulse) => void,
    failed: () => void,
  ) {
    this.config = config;
    this.visual = visual;
    this.failed = failed;
    this.ctx = new AudioContext();
    const session = (
      navigator as Navigator & { audioSession?: { type: string } }
    ).audioSession;
    let playback = false;
    if (session) {
      try {
        session.type = "playback";
        playback = session.type === "playback";
      } catch {
        /* Use media fallback. */
      }
    }
    if (!playback) {
      this.fallback = new Audio(silentWav());
      this.fallback.loop = true;
      this.fallback.setAttribute("playsinline", "");
    }
    this.ctx.onstatechange = () => {
      if (
        this.active &&
        this.ctx.state !== "running" &&
        this.ctx.state !== "closed" &&
        document.visibilityState === "visible"
      )
        this.recover();
    };
    window.addEventListener("focus", this.recover);
    document.addEventListener("visibilitychange", this.recover);
  }
  // Called directly by the start gesture, before any await.
  async start() {
    this.active = true;
    await Promise.all([this.ctx.resume(), this.fallback?.play()]);
    if (!this.active) return;
    this.clock = new BeatClock(this.ctx.currentTime + 0.04);
    this.pump();
    this.timer = setInterval(() => this.pump(), 20);
  }
  recover = () => {
    if (!this.active || document.visibilityState !== "visible") return;
    void Promise.all([this.ctx.resume(), this.fallback?.play()]).catch(
      this.failed,
    );
  };
  pump() {
    const clock = this.clock;
    if (!this.active || !clock || this.ctx.state !== "running") return;
    if (clock.next < this.ctx.currentTime)
      clock.next = this.ctx.currentTime + 0.025;
    while (clock.next < this.ctx.currentTime + 0.06) {
      const checkpoint = Object.assign(new BeatClock(clock.next), {
        count: clock.count,
        group: clock.group,
        rhythm: clock.rhythm,
        meter: clock.meter,
      });
      const pending = {
        clock: checkpoint,
        time: clock.next,
        nodes: [] as OscillatorNode[],
        visuals: [] as ReturnType<typeof setTimeout>[],
      };
      const config = this.config();
      for (const p of clock.take(config)) {
        const node = click(this.ctx, p.time, p.kind, config.volume);
        this.nodes.add(node);
        pending.nodes.push(node);
        node.addEventListener("ended", () => this.nodes.delete(node));
        const id = setTimeout(
          () => {
            this.visuals.delete(id);
            this.visual(p);
          },
          Math.max(0, (p.time - this.ctx.currentTime) * 1000),
        );
        this.visuals.add(id);
        pending.visuals.push(id);
      }
      this.pending = pending;
    }
  }
  // Replace only a not-yet-audible lookahead beat so even last-moment edits
  // apply at the next boundary; the currently sounding beat is left intact.
  refresh() {
    const pending = this.pending;
    if (!this.active || !pending || pending.time <= this.ctx.currentTime)
      return;
    pending.nodes.forEach((node) => {
      try {
        node.stop();
      } catch {
        /* Already ended. */
      }
      this.nodes.delete(node);
    });
    pending.visuals.forEach((id) => {
      clearTimeout(id);
      this.visuals.delete(id);
    });
    this.clock = pending.clock;
    this.pending = null;
    this.pump();
  }
  stop() {
    this.active = false;
    this.pending = null;
    clearInterval(this.timer);
    this.visuals.forEach(clearTimeout);
    this.visuals.clear();
    this.nodes.forEach((n) => {
      try {
        n.stop();
      } catch {
        /* Already ended. */
      }
    });
    this.nodes.clear();
    this.fallback?.pause();
  }
  close() {
    this.stop();
    this.ctx.onstatechange = null;
    window.removeEventListener("focus", this.recover);
    document.removeEventListener("visibilitychange", this.recover);
    void this.ctx.close().catch(() => {});
  }
}
