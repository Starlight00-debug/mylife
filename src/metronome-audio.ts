export type Rhythm = { id: string; name: string; beats: number[][] };
export const sounds = [
  { id: "woodblock", name: "우드블록" },
  { id: "electronic", name: "전자음" },
  { id: "bell", name: "종소리" },
] as const;
export type Sound = (typeof sounds)[number]["id"];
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
  sound: Sound;
  custom: Rhythm[];
};
export const defaults: MetroSettings = {
  bpm: 80,
  meter: "4/4",
  rhythm: "basic",
  volume: 100,
  sound: "woodblock",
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
      sound: sounds.some((s) => s.id === p.sound) ? p.sound : "woodblock",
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
export const soundLength = (sound: Sound, gap = Infinity) =>
  Math.min({ woodblock: 0.06, electronic: 0.08, bell: 0.15 }[sound], gap * 0.9);
const waveformCache = new Map<string, Float32Array>();
export function soundSamples(
  sampleRate: number,
  sound: Sound,
  kind: Pulse["kind"],
  volume: number,
  gap = Infinity,
) {
  const length = Math.max(2, Math.floor(soundLength(sound, gap) * sampleRate));
  const key = `${sampleRate}:${sound}:${kind}:${length}`;
  let wave = waveformCache.get(key);
  if (!wave) {
    wave = new Float32Array(length);
    const duration = length / sampleRate;
    const frequency = {
      woodblock: { accent: 3000, beat: 2700, sub: 2400 },
      electronic: { accent: 3200, beat: 2800, sub: 2400 },
      bell: { accent: 2600, beat: 2400, sub: 2200 },
    }[sound][kind];
    const attack = Math.min(0.001, duration * 0.05),
      hold = Math.min(0.01, duration / 3);
    let peak = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate,
        phase = 2 * Math.PI * frequency * t;
      const tone =
        sound === "woodblock"
          ? Math.sin(phase) + 0.5 * Math.sin(phase * 1.19)
          : sound === "bell"
            ? Math.sin(phase) +
              0.25 * Math.sin(phase * 1.27) +
              0.12 * Math.sin(phase * 1.51)
            : Math.sin(phase);
      const envelope =
        t < attack
          ? t / attack
          : sound === "electronic"
            ? Math.min(1, (duration - t) / Math.min(0.005, duration * 0.15))
            : t < hold
              ? 1
              : Math.exp((-3 * (t - hold)) / (duration - hold));
      const release = Math.min(
        1,
        (length - 1 - i) / Math.max(1, Math.floor(sampleRate * 0.002)),
      );
      wave[i] = tone * envelope * Math.max(0, release);
      peak = Math.max(peak, Math.abs(wave[i]));
    }
    for (let i = 0; i < length; i++) wave[i] /= peak || 1;
    if (waveformCache.size >= 128)
      waveformCache.delete(waveformCache.keys().next().value!);
    waveformCache.set(key, wave);
  }
  const amplitude =
    ({ accent: 0.98, beat: 0.86, sub: 0.74 }[kind] *
      Math.min(100, Math.max(0, volume))) /
    100;
  return Float32Array.from(wave, (v) => v * amplitude);
}
export function click(
  ctx: BaseAudioContext,
  time: number,
  kind: Pulse["kind"],
  volume: number,
  sound: Sound = "woodblock",
  gap = Infinity,
) {
  const samples = soundSamples(ctx.sampleRate, sound, kind, volume, gap),
    buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate),
    node = ctx.createBufferSource();
  buffer.copyToChannel(samples, 0);
  node.buffer = buffer;
  node.connect(ctx.destination);
  node.start(time);
  node.stop(time + buffer.duration);
  node.onended = () => node.disconnect();
  return node;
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
  nodes = new Set<AudioBufferSourceNode>();
  notes = new Map<
    AudioBufferSourceNode,
    { pulse: Pulse; gap: number; volume: number }
  >();
  private closed = false;
  visuals = new Set<ReturnType<typeof setTimeout>>();
  active = false;
  pending: {
    clock: BeatClock;
    time: number;
    nodes: AudioBufferSourceNode[];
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
  async preview() {
    await Promise.all([this.ctx.resume(), this.fallback?.play()]);
    if (this.closed) return;
    const config = this.config(),
      node = this.note(
        { time: this.ctx.currentTime + 0.015, kind: "accent", beat: 0 },
        Infinity,
        config.volume,
        config.sound,
      );
    node.addEventListener("ended", () => this.close());
  }
  private note(pulse: Pulse, gap: number, volume: number, sound: Sound) {
    const node = click(this.ctx, pulse.time, pulse.kind, volume, sound, gap);
    this.nodes.add(node);
    this.notes.set(node, { pulse, gap, volume });
    node.addEventListener("ended", () => {
      this.nodes.delete(node);
      this.notes.delete(node);
    });
    return node;
  }
  changeSound() {
    const config = this.config();
    for (const [node, note] of [...this.notes]) {
      if (note.pulse.time <= this.ctx.currentTime) continue;
      node.stop();
      this.nodes.delete(node);
      this.notes.delete(node);
      const replacement = this.note(
        note.pulse,
        note.gap,
        config.volume,
        config.sound,
      );
      if (this.pending)
        this.pending.nodes = this.pending.nodes.map((n) =>
          n === node ? replacement : n,
        );
    }
  }
  mute() {
    const now = this.ctx.currentTime,
      config = this.config(),
      previous = [...this.notes],
      replacements = new Map<AudioBufferSourceNode, AudioBufferSourceNode>();
    for (const [node] of previous) {
      node.stop();
      this.nodes.delete(node);
      this.notes.delete(node);
    }
    for (const [node, note] of previous)
      if (note.pulse.time > now)
        replacements.set(
          node,
          this.note(note.pulse, note.gap, 0, config.sound),
        );
    if (this.pending)
      this.pending.nodes = this.pending.nodes.flatMap((node) =>
        replacements.has(node) ? [replacements.get(node)!] : [],
      );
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
        nodes: [] as AudioBufferSourceNode[],
        visuals: [] as ReturnType<typeof setTimeout>[],
      };
      const config = this.config();
      const pulses = clock.take(config);
      for (let i = 0; i < pulses.length; i++) {
        const p = pulses[i],
          gap = (pulses[i + 1]?.time ?? clock.next) - p.time;
        const node = this.note(p, gap, config.volume, config.sound);
        pending.nodes.push(node);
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
      this.notes.delete(node);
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
    this.notes.clear();
    this.fallback?.pause();
  }
  close() {
    this.closed = true;
    this.stop();
    this.ctx.onstatechange = null;
    window.removeEventListener("focus", this.recover);
    document.removeEventListener("visibilitychange", this.recover);
    void this.ctx.close().catch(() => {});
  }
}
