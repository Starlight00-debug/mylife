export type MediaKind = "audio" | "video";
export type FacingMode = "user" | "environment";

export const MAX_AUDIO_SEC = 600;
export const MAX_VIDEO_SEC = 300;
export const WARNING_BEFORE_END_SEC = 30;
export const VIDEO_BITS_PER_SECOND = 320_000;
export const AUDIO_BITS_PER_SECOND = 96_000;
export const TARGET_WAV_SAMPLE_RATE = 16_000;

export const SUPPORTED_AUDIO_MIMES = new Set([
  "audio/wav",
  "audio/mp3",
  "audio/aiff",
  "audio/aac",
  "audio/ogg",
  "audio/flac",
  "audio/mpeg",
  "audio/m4a",
  "audio/l16",
  "audio/opus",
  "audio/alaw",
  "audio/mulaw",
  "audio/webm",
]);

export const SUPPORTED_VIDEO_MIMES = new Set([
  "video/mp4",
  "video/mpeg",
  "video/mov",
  "video/avi",
  "video/x-flv",
  "video/mpg",
  "video/webm",
  "video/wmv",
  "video/3gpp",
]);

export function maxDurationFor(kind: MediaKind): number {
  return kind === "video" ? MAX_VIDEO_SEC : MAX_AUDIO_SEC;
}

export function stripMimeParams(mime: string): string {
  return mime.split(";")[0].trim().toLowerCase();
}

export function preferredAudioMimeForGemini(mimeType: string): string | null {
  const baseMime = stripMimeParams(mimeType);
  if (
    baseMime === "audio/mp4" ||
    baseMime === "audio/x-m4a" ||
    baseMime === "audio/m4a"
  ) {
    return "audio/m4a";
  }
  return SUPPORTED_AUDIO_MIMES.has(baseMime) ? baseMime : null;
}

export function needsWavConversion(kind: MediaKind, mimeType: string): boolean {
  if (kind === "video") return false;
  return preferredAudioMimeForGemini(mimeType) === null;
}

export function getRecordingConstraints(
  kind: MediaKind,
  facingMode: FacingMode = "environment",
): MediaStreamConstraints {
  const audio: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
  if (kind === "audio") return { audio, video: false };
  return {
    audio,
    video: {
      facingMode: { ideal: facingMode },
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
  };
}

export function pickRecorderMimeType(kind: MediaKind): string {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  )
    return "";
  const candidates =
    kind === "video"
      ? ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
      : [
          "audio/webm;codecs=opus",
          "audio/webm",
          "audio/ogg;codecs=opus",
          "audio/mp4",
        ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) ?? "";
}

export function getRecorderOptions(kind: MediaKind): MediaRecorderOptions {
  const mimeType = pickRecorderMimeType(kind);
  const options: MediaRecorderOptions =
    kind === "video"
      ? {
          videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
          audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
        }
      : { audioBitsPerSecond: AUDIO_BITS_PER_SECOND };
  if (mimeType) options.mimeType = mimeType;
  return options;
}

export function encodeMono16BitWav(
  samples: Float32Array,
  sampleRate = TARGET_WAV_SAMPLE_RATE,
): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataLength = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++)
      view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, "data");
  view.setUint32(40, dataLength, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export function mixAndResampleToMono(
  channels: Float32Array[],
  sourceRate: number,
  targetRate = TARGET_WAV_SAMPLE_RATE,
): Float32Array {
  const sourceLength = channels[0]?.length ?? 0;
  if (!sourceLength || !channels.length) return new Float32Array(0);
  const mono = new Float32Array(sourceLength);
  const scale = 1 / channels.length;
  for (let c = 0; c < channels.length; c++) {
    const ch = channels[c];
    for (let i = 0; i < sourceLength; i++) mono[i] += ch[i] * scale;
  }
  if (sourceRate === targetRate) return mono;
  const ratio = sourceRate / targetRate;
  const targetLength = Math.max(1, Math.round(sourceLength / ratio));
  const out = new Float32Array(targetLength);
  for (let i = 0; i < targetLength; i++) {
    const pos = i * ratio;
    const low = Math.floor(pos);
    const high = Math.min(sourceLength - 1, low + 1);
    const frac = pos - low;
    out[i] = mono[low] * (1 - frac) + mono[high] * frac;
  }
  return out;
}

export async function convertAudioBlobToWav16kMono(blob: Blob): Promise<Blob> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    globalThis.AudioContext ??
    (globalThis as typeof globalThis & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx)
    throw new Error("이 브라우저에서는 오디오 변환을 지원하지 않습니다.");
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const targetLength = Math.max(
      1,
      Math.ceil(decoded.duration * TARGET_WAV_SAMPLE_RATE),
    );
    const OfflineCtx =
      globalThis.OfflineAudioContext ??
      (
        globalThis as typeof globalThis & {
          webkitOfflineAudioContext?: typeof OfflineAudioContext;
        }
      ).webkitOfflineAudioContext;
    if (OfflineCtx) {
      const offline = new OfflineCtx(1, targetLength, TARGET_WAV_SAMPLE_RATE);
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      return encodeMono16BitWav(
        rendered.getChannelData(0),
        TARGET_WAV_SAMPLE_RATE,
      );
    }
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) =>
      decoded.getChannelData(i),
    );
    const resampled = mixAndResampleToMono(
      channels,
      decoded.sampleRate,
      TARGET_WAV_SAMPLE_RATE,
    );
    return encodeMono16BitWav(resampled, TARGET_WAV_SAMPLE_RATE);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function prepareMediaForGemini(
  blob: Blob,
  kind: MediaKind,
  mimeType = blob.type,
): Promise<{
  blob: Blob;
  mimeType: string;
  converted: boolean;
  canFallbackToWav: boolean;
}> {
  const effective = stripMimeParams(mimeType || blob.type || "");
  if (kind === "video") {
    const resolved = SUPPORTED_VIDEO_MIMES.has(effective)
      ? effective
      : "video/mp4";
    return { blob, mimeType: resolved, converted: false, canFallbackToWav: false };
  }
  const preferred = preferredAudioMimeForGemini(effective);
  if (preferred) {
    return {
      blob,
      mimeType: preferred,
      converted: false,
      canFallbackToWav: preferred === "audio/m4a",
    };
  }
  const wav = await convertAudioBlobToWav16kMono(blob);
  return { blob: wav, mimeType: "audio/wav", converted: true, canFallbackToWav: false };
}

type NavWithAudioSession = Navigator & { audioSession?: { type: string } };

export function enterRecordingAudioSession(): () => void {
  const nav =
    typeof navigator !== "undefined" ? (navigator as NavWithAudioSession) : null;
  const session = nav?.audioSession;
  if (!session) return () => {};
  const previous = session.type;
  try {
    session.type = "play-and-record";
  } catch {
    return () => {};
  }
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    try {
      session.type = previous;
    } catch {
      /* Ignore browsers that restrict restoring audioSession. */
    }
  };
}

export function stopStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      /* Track already stopped. */
    }
  }
}

export function permissionErrorMessage(err: unknown, kind: MediaKind): string {
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name: unknown }).name)
      : "";
  const target = kind === "video" ? "마이크와 카메라" : "마이크";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return `${target} 권한이 거부되었습니다. 아이폰 Safari에서는 주소창 왼쪽 설정(또는 'AA') → 웹사이트 설정에서 ${target}를 '허용'으로 바꾸고, 아이폰 설정 → 앱 → Safari에서도 권한을 켜 주세요. 홈 화면 앱으로 열었다면 설정 변경 후 앱을 완전히 닫았다가 다시 열어 주세요.`;
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return `사용 가능한 ${target} 장치를 찾지 못했습니다. 기기 연결 상태를 확인해 주세요.`;
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return `다른 앱이 ${target}를 사용 중입니다. 다른 녹음·통화 앱을 닫고 다시 시도해 주세요.`;
  }
  return `${target}를 시작하지 못했습니다. 권한과 브라우저 지원 여부를 확인해 주세요.`;
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const min = Math.floor(clamped / 60);
  const sec = clamped % 60;
  return `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

export function seekTargetForTimestamp(
  startSec: number,
  durationSec: number,
): number | null {
  if (
    !Number.isFinite(startSec) ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  )
    return null;
  if (startSec < 0 || startSec > durationSec) return null;
  return Math.max(0, startSec - 2);
}
