import { GEMINI_API_BASE, getGeminiApiKey } from "./ai";
import captureUrl from "./live-talk-capture.js?url&no-inline";

export const LIVE_LIMIT_SECONDS = 15 * 60;
const LIVE_MODEL = "gemini-live-1";
const LIVE_SOCKET =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
type LiveLanguage = "ja" | "en";
type LiveStatus = "connecting" | "listening" | "speaking";
type LiveCallbacks = {
  status: (status: LiveStatus) => void;
  transcript: (speaker: "user" | "ai", text: string) => void;
  turnEnd: () => void;
  end: (notice?: string) => void;
};

type LiveMessage = {
  setupComplete?: object;
  goAway?: object;
  error?: { code?: number };
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: { inlineData?: { mimeType?: string; data?: string } }[];
    };
  };
};

function setup(language: LiveLanguage, topic: string) {
  const target = language === "ja" ? "Japanese" : "English";
  return {
    model: `models/${LIVE_MODEL}`,
    generationConfig: { responseModalities: ["AUDIO"] },
    systemInstruction: {
      parts: [
        {
          text: `You are a friendly conversation partner for a language learner. Speak only in ${target} and keep each reply short. Do not correct the learner during this conversation. Ask one simple question at a time. ${topic ? `Act as the natural conversation partner for this scene or topic: ${topic}` : "Start a casual conversation."}`,
        },
      ],
    },
    realtimeInputConfig: {
      automaticActivityDetection: { disabled: false },
      activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
}

class LiveFailure extends Error {}

async function issueToken(signal: AbortSignal) {
  const key = await getGeminiApiKey();
  if (!key)
    throw new LiveFailure(
      "임시 토큰 · KEY_MISSING · 설정에서 Gemini 키를 저장해 주세요.",
    );
  let response: Response;
  try {
    response = await fetch(`${GEMINI_API_BASE}/v1beta/auth_tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ uses: 1 }),
      signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
  } catch {
    throw new LiveFailure(
      "임시 토큰 · NETWORK · 토큰 발급 서버에 연결하지 못했습니다.",
    );
  }
  if (!response.ok)
    throw new LiveFailure(
      `임시 토큰 · HTTP ${response.status} · 토큰을 발급받지 못했습니다.`,
    );
  const payload = await response.json().catch(() => null);
  if (
    typeof payload?.name !== "string" ||
    !payload.name.startsWith("auth_tokens/")
  ) {
    throw new LiveFailure(
      "임시 토큰 · INVALID_RESPONSE · 토큰 응답을 읽지 못했습니다.",
    );
  }
  return payload.name as string;
}

export function startLiveTalk(
  language: LiveLanguage,
  topic: string,
  callbacks: LiveCallbacks,
) {
  const abort = new AbortController();
  const sources = new Set<AudioBufferSourceNode>();
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let socket: WebSocket | undefined;
  let mic: MediaStreamAudioSourceNode | undefined;
  let capture: AudioWorkletNode | undefined;
  let playbackEnd = 0;
  let ready = false;
  let closed = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const audioSession = (
    navigator as Navigator & { audioSession?: { type: string } }
  ).audioSession;
  const previousSession = audioSession?.type;

  function clearPlayback() {
    for (const source of sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    sources.clear();
    playbackEnd = 0;
  }

  function close(notice?: string) {
    if (closed) return;
    closed = true;
    if (timeout !== undefined) clearTimeout(timeout);
    abort.abort();
    if (socket) {
      socket.onmessage = socket.onerror = socket.onclose = socket.onopen = null;
      socket.close();
    }
    capture?.port.close();
    capture?.disconnect();
    mic?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());
    clearPlayback();
    if (context && context.state !== "closed")
      void context.close().catch(() => {});
    try {
      if (audioSession && previousSession) audioSession.type = previousSession;
    } catch {
      // The browser may have already ended its audio session.
    }
    queueMicrotask(() => callbacks.end(notice));
  }

  function play(data: string, mime: string) {
    if (!context) return;
    const pcm = atob(data);
    if (!pcm.length || pcm.length % 2)
      throw new LiveFailure("응답 재생 · INVALID_PCM");
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
    const buffer = context.createBuffer(1, pcm.length / 2, rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const value = pcm.charCodeAt(i * 2) | (pcm.charCodeAt(i * 2 + 1) << 8);
      samples[i] = (value >= 32768 ? value - 65536 : value) / 32768;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
      if (!closed && !sources.size) callbacks.status("listening");
    };
    const start = Math.max(context.currentTime, playbackEnd);
    source.start(start);
    sources.add(source);
    playbackEnd = start + buffer.duration;
    callbacks.status("speaking");
  }

  function connect(token: string, audio: AudioContext, media: MediaStream) {
    const url = new URL(LIVE_SOCKET);
    url.searchParams.set("access_token", token);
    const session = new WebSocket(url);
    socket = session;
    session.binaryType = "arraybuffer";
    session.onopen = () =>
      session.send(JSON.stringify({ setup: setup(language, topic) }));
    session.onerror = () =>
      close("Live 연결 · WS_NETWORK · 연결에 실패했습니다.");
    session.onclose = (event) =>
      close(`Live 연결 · WS ${event.code} · 연결이 종료됐습니다.`);
    session.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
      if (closed) return;
      try {
        const data =
          typeof event.data === "string"
            ? event.data
            : new TextDecoder().decode(event.data);
        const message = JSON.parse(data) as LiveMessage;
        if (message.error) {
          close(
            `Live 응답 · ${Number.isInteger(message.error.code) ? message.error.code : "SERVER_ERROR"} · 서버가 요청을 처리하지 못했습니다.`,
          );
          return;
        }
        if (message.goAway) {
          close("Live 연결 · GO_AWAY · 서버에서 통화를 종료했습니다.");
          return;
        }
        if (message.setupComplete && !ready) {
          ready = true;
          clearTimeout(timeout);
          timeout = setTimeout(
            () => close("통화 시간 15분이 끝났습니다."),
            LIVE_LIMIT_SECONDS * 1000,
          );
          mic = audio.createMediaStreamSource(media);
          capture = new AudioWorkletNode(audio, "live-talk-capture");
          capture.port.onmessage = (chunk: MessageEvent<ArrayBuffer>) => {
            if (closed || session.readyState !== WebSocket.OPEN) return;
            if (session.bufferedAmount > 256 * 1024) {
              close(
                "마이크 전송 · WS_BACKPRESSURE · 네트워크가 느려 통화를 종료했습니다.",
              );
              return;
            }
            try {
              const pcm = btoa(
                String.fromCharCode(...new Uint8Array(chunk.data)),
              );
              session.send(
                JSON.stringify({
                  realtimeInput: {
                    audio: { data: pcm, mimeType: "audio/pcm;rate=16000" },
                  },
                }),
              );
            } catch {
              close("마이크 전송 · WS_SEND · 음성을 보내지 못했습니다.");
            }
          };
          // No monitor output; the worklet processes microphone input only.
          mic.connect(capture).connect(audio.destination);
          session.send(
            JSON.stringify({
              realtimeInput: {
                text: "Begin now. Greet the learner and ask your first short question in the selected language.",
              },
            }),
          );
          callbacks.status("listening");
        }
        const content = message.serverContent;
        if (!content) return;
        if (content.interrupted) {
          clearPlayback();
          callbacks.status("listening");
        }
        if (typeof content.inputTranscription?.text === "string")
          callbacks.transcript("user", content.inputTranscription.text);
        if (typeof content.outputTranscription?.text === "string")
          callbacks.transcript("ai", content.outputTranscription.text);
        if (!content.interrupted) {
          for (const part of content.modelTurn?.parts ?? []) {
            if (
              part.inlineData?.data &&
              part.inlineData.mimeType?.startsWith("audio/pcm")
            ) {
              play(part.inlineData.data, part.inlineData.mimeType);
            }
          }
        }
        if (content.turnComplete || content.interrupted) callbacks.turnEnd();
      } catch (error) {
        close(
          error instanceof LiveFailure
            ? error.message
            : "Live 응답 · INVALID_MESSAGE · 응답을 읽지 못했습니다.",
        );
      }
    };
  }

  void (async () => {
    let phase = "오디오 시작";
    try {
      if (audioSession) {
        try {
          audioSession.type = "play-and-record";
        } catch {
          /* Optional Safari API. */
        }
      }
      const audio = new AudioContext();
      context = audio;
      const sound = audio.resume();
      // Both are initiated synchronously from the start-button gesture.
      const microphone = navigator.mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            channelCount: 1,
          },
        })
        .then(
          (media) => {
            if (closed) media.getTracks().forEach((track) => track.stop());
            else {
              stream = media;
              media
                .getTracks()
                .forEach((track) =>
                  track.addEventListener("ended", () =>
                    close("마이크 · TRACK_ENDED · 마이크 연결이 끊겼습니다."),
                  ),
                );
            }
            return media;
          },
          () => {
            throw new LiveFailure(
              "마이크 · MIC_UNAVAILABLE · 마이크 권한과 연결을 확인해 주세요.",
            );
          },
        );
      const [, media] = await Promise.all([sound, microphone]);
      if (closed) return;
      phase = "마이크 준비";
      await audio.audioWorklet.addModule(captureUrl);
      if (closed) return;
      timeout = setTimeout(
        () => close("Live 연결 · TIMEOUT · 연결 시간이 초과됐습니다."),
        20000,
      );
      phase = "임시 토큰";
      const token = await issueToken(abort.signal);
      if (closed) return;
      phase = "Live 연결";
      connect(token, audio, media);
    } catch (error) {
      close(
        error instanceof LiveFailure
          ? error.message
          : `${phase} · START_FAILED · 통화를 시작하지 못했습니다.`,
      );
    }
  })();

  return { stop: () => close() };
}
