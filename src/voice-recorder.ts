import {
  enterRecordingAudioSession,
  getRecorderOptions,
  getRecordingConstraints,
  permissionErrorMessage,
  stopStreamTracks,
} from "./piano-media";

export interface VoiceTake {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  createdAt: string;
}
export interface VoiceState {
  phase: "idle" | "preparing" | "recording" | "stopping";
  seconds: number;
  level: number;
  error: string;
}
export const idleVoice: VoiceState = {
  phase: "idle",
  seconds: 0,
  level: 0,
  error: "",
};

/**
 * Short voice takes for language practice, built on the piano media helpers.
 * It lives outside React so a take still reaches onTake after its screen closed.
 */
export function createVoiceRecorder(
  maxSec: number,
  onChange: (state: VoiceState) => void,
  onTake: (take: VoiceTake) => void,
) {
  let state = idleVoice;
  let attempt = 0;
  let recorder: MediaRecorder | null = null;
  let after: "keep" | "discard" | "restart" = "keep";
  let release = () => {};
  const set = (patch: Partial<VoiceState>) => {
    state = { ...state, ...patch };
    onChange(state);
  };
  const idle = (error = "") => set({ ...idleVoice, error });

  async function start() {
    if (state.phase !== "idle") return;
    const mine = ++attempt;
    set({ ...idleVoice, phase: "preparing" });
    window.speechSynthesis?.cancel();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
      return idle("이 브라우저에서는 녹음 기능을 지원하지 않습니다.");
    // The meter needs its AudioContext from the tap itself on iPhone.
    let ctx: AudioContext | undefined;
    try {
      ctx = new AudioContext();
      void ctx.resume().catch(() => {});
    } catch {
      /* The level meter is optional. */
    }
    const restoreSession = enterRecordingAudioSession();
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let lock: WakeLockSentinel | undefined;
    let released = false;
    const onHide = () => {
      if (document.visibilityState === "hidden") leave();
    };
    const mineRelease = () => {
      if (released) return;
      released = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", leave);
      stopStreamTracks(stream);
      void ctx?.close().catch(() => {});
      void lock?.release().catch(() => {});
      restoreSession();
    };
    release = mineRelease;
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", leave);
    try {
      stream = await navigator.mediaDevices.getUserMedia(
        getRecordingConstraints("audio"),
      );
    } catch (e) {
      mineRelease();
      if (mine === attempt) idle(permissionErrorMessage(e, "audio"));
      return;
    }
    // Cancelled while the permission prompt was open.
    if (mine !== attempt) return stopStreamTracks(stream);
    void navigator.wakeLock
      ?.request("screen")
      .then((sentinel) => {
        if (released) void sentinel.release();
        else lock = sentinel;
      })
      .catch(() => {});

    const chunks: Blob[] = [];
    let startedAt = 0;
    const options = getRecorderOptions("audio");
    try {
      const current = new MediaRecorder(stream, options);
      recorder = current;
      after = "keep";
      current.ondataavailable = (e) => {
        if (e.data?.size) chunks.push(e.data);
      };
      current.onstop = () => {
        const durationSec =
          Math.round((stoppedAt || Date.now()) - startedAt) / 1000;
        recorder = null;
        mineRelease();
        if (after === "restart") {
          state = idleVoice;
          void start();
        } else if (after === "discard") idle();
        else if (durationSec < 1 || !chunks.length)
          idle("1초 미만 녹음은 저장하지 않았습니다.");
        else {
          // Stays "stopping" until the saved take replaces the recorder.
          set({ phase: "stopping" });
          const mimeType = current.mimeType || options.mimeType || "audio/webm";
          onTake({
            blob: new Blob(chunks, { type: mimeType }),
            mimeType,
            durationSec: Math.round(durationSec * 10) / 10,
            createdAt: new Date(startedAt).toISOString(),
          });
        }
      };
      current.start(500);
    } catch {
      recorder = null;
      mineRelease();
      return idle("녹음기를 시작하지 못했습니다. 다시 시도해 주세요.");
    }
    startedAt = Date.now();
    stoppedAt = 0;
    set({ phase: "recording" });
    for (const track of stream.getTracks())
      track.addEventListener("ended", leave);

    let level = () => 0;
    try {
      if (ctx) {
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        level = () => {
          analyser.getByteTimeDomainData(data);
          const sum = data.reduce((s, v) => s + ((v - 128) / 128) ** 2, 0);
          return Math.min(100, Math.round(Math.sqrt(sum / data.length) * 260));
        };
      }
    } catch {
      /* The level meter is optional. */
    }
    timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - startedAt) / 1000);
      set({ seconds, level: level() });
      if (seconds >= maxSec) stop("keep");
    }, 120);
  }
  let stoppedAt = 0;
  function stop(action: typeof after) {
    if (state.phase === "preparing") {
      attempt++;
      release();
      idle();
    } else if (state.phase === "recording") {
      after = action;
      stoppedAt = Date.now();
      set({ phase: "stopping" });
      const current = recorder;
      if (current && current.state !== "inactive") current.stop();
      release();
    }
  }
  // Leaving the screen turns the microphone off and keeps what was recorded.
  function leave() {
    if (state.phase === "stopping" && after === "restart") after = "discard";
    else stop("keep");
  }
  return { start: () => void start(), stop, leave };
}
export type VoiceRecorder = ReturnType<typeof createVoiceRecorder>;
