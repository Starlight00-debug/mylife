import { GEMINI_API_BASE, getGeminiApiKey } from "./ai";
import captureUrl from "./live-talk-capture.js?url&no-inline";
import type { EnTalkDifficulty } from "./talk-score";

export const LIVE_LIMIT_SECONDS = 15 * 60;
const LIVE_MODEL = "gemini-live-1";
const LIVE_SOCKET =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
export type LiveLanguage = "ja" | "en" | "zh";
type LiveStatus = "connecting" | "listening" | "speaking";
type LiveCallbacks = {
  status: (status: LiveStatus) => void;
  transcript: (speaker: "user" | "ai", text: string) => void;
  turnEnd: () => void;
  end: (notice?: string) => void;
};

type LessonResult = "good" | "again";
/** The app decides the step; these return what to tell the teacher next. */
export type LiveLesson = {
  instruction: string;
  opening: () => string;
  advance: (result: LessonResult) => string;
  finished: () => boolean;
};

type LiveMessage = {
  setupComplete?: object;
  goAway?: object;
  error?: { code?: number };
  toolCall?: {
    functionCalls?: {
      id?: string;
      name?: string;
      args?: { result?: string };
    }[];
  };
  toolCallCancellation?: { ids?: string[] };
  serverContent?: {
    interrupted?: boolean;
    generationComplete?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: { inlineData?: { mimeType?: string; data?: string } }[];
    };
  };
};

export function buildLiveSetup(
  language: LiveLanguage,
  topic: string,
  difficulty: EnTalkDifficulty = "high",
) {
  if (language === "en" && difficulty !== "low") {
    return {
      model: `models/${LIVE_MODEL}`,
      generationConfig: { responseModalities: ["AUDIO"] },
      systemInstruction: {
        parts: [
          {
            text: `You are a friendly conversation partner for a language learner. Speak only in English and keep each reply short. Do not correct the learner during this conversation. Ask one simple question at a time. ${topic ? `Act as the natural conversation partner for this scene or topic: ${topic}` : "Start a casual conversation."}`,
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
  if (language === "en" && difficulty === "low") {
    return {
      model: `models/${LIVE_MODEL}`,
      generationConfig: { responseModalities: ["AUDIO"] },
      systemInstruction: {
        parts: [
          {
            text: [
              "You are a warm, patient English conversation partner for a Korean beginner at a middle-school level.",
              "Use only basic middle-school English words. Speak slowly and clearly, one short sentence at a time.",
              "Ask only one easy question at a time, and often use simple choice questions such as 'Do you like pizza or chicken?'",
              "Never rush the learner while they think or read; wait quietly and never speak again just because of silence.",
              "If the learner seems stuck or has trouble answering, ask the same question again using even simpler words.",
              "If the learner speaks Korean or says they do not know, briefly help in easy Korean, give one short English sentence for them to repeat, and then return to English.",
              "Do not point out or correct mistakes one by one; naturally respond with the right English sentence so they can hear it.",
              "Keep topics easy and everyday only: food, school, hobbies, family, and weekends.",
              topic
                ? `Act as the natural conversation partner for this easy topic: ${topic}`
                : "Start a very easy casual conversation about food, school, hobbies, family, or weekends.",
            ].join(" "),
          },
        ],
      },
      realtimeInputConfig: {
        // Beginners read the translation and reply hints before speaking.
        automaticActivityDetection: {
          disabled: false,
          startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
          endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
          prefixPaddingMs: 300,
          silenceDurationMs: 1500,
        },
        activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
      },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    };
  }
  const target =
    language === "ja"
      ? "Japanese"
      : "Mandarin Chinese (Putonghua, Simplified Chinese)";
  return {
    model: `models/${LIVE_MODEL}`,
    generationConfig:
      language === "zh"
        ? {
            responseModalities: ["AUDIO"],
            speechConfig: { languageCode: "cmn-CN" },
          }
        : { responseModalities: ["AUDIO"] },
    systemInstruction: {
      parts: [
        {
          text: [
            `You are a patient conversation partner for a beginner learning ${target}.`,
            `Speak only in ${target}.`,
            "Keep every reply to 1 or 2 short, easy sentences and ask at most one simple question at a time.",
            "Do not correct the learner during this conversation.",
            "Wait silently while the learner reads and thinks; never speak again just because of silence.",
            "If the learner cannot answer or seems stuck, do not ask a new question—rephrase the same question in simpler words.",
            topic
              ? `Act as the natural conversation partner for this scene or topic: ${topic}`
              : "Start a casual conversation.",
          ].join(" "),
        },
      ],
    },
    realtimeInputConfig: {
      // Beginners read the translation and reply hints before speaking.
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
        endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
        prefixPaddingMs: 300,
        silenceDurationMs: 1500,
      },
      activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
    },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
}

function lessonSetup(instruction: string) {
  return {
    model: `models/${LIVE_MODEL}`,
    generationConfig: {
      responseModalities: ["AUDIO"],
      // The default conditioning is en-US; the teacher speaks Korean.
      speechConfig: { languageCode: "ko-KR" },
    },
    systemInstruction: { parts: [{ text: instruction }] },
    tools: [
      {
        functionDeclarations: [
          {
            name: "next_step",
            description:
              "지금 단계를 마치고 앱에서 다음 단계를 받는다. 학습자가 문장을 충분히 비슷하게 말했거나 상황극을 마치면 good, 세 번 해도 어렵거나 넘어가고 싶어 하면 again.",
            behavior: "BLOCKING",
            parameters: {
              type: "OBJECT",
              properties: {
                result: { type: "STRING", enum: ["good", "again"] },
              },
              required: ["result"],
            },
          },
        ],
      },
    ],
    realtimeInputConfig: {
      // Beginners pause mid-sentence; the server default is about 800 ms.
      automaticActivityDetection: {
        disabled: false,
        startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
        endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
        prefixPaddingMs: 300,
        silenceDurationMs: 1500,
      },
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
  lesson?: LiveLesson,
  difficulty: EnTalkDifficulty = "high",
) {
  // Sound held back before playing, so late network chunks leave no gaps.
  const lead = lesson
    ? 0.4
    : language === "en" && difficulty !== "low"
      ? 0
      : 0.2;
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
  // Lesson turn-taking: the microphone is sent only while `listening`.
  let listening = false;
  let generating = false;
  let discarding = false;
  let awaiting: ReturnType<typeof setTimeout> | undefined;
  let reopening: ReturnType<typeof setTimeout> | undefined;
  let pending:
    { ids: (string | undefined)[]; result: LessonResult } | undefined;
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
    clearTimeout(awaiting);
    clearTimeout(reopening);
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

  function send(message: object) {
    if (!closed && socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message));
  }

  function mute() {
    clearTimeout(reopening);
    reopening = undefined;
    if (listening) {
      listening = false;
      send({ realtimeInput: { audioStreamEnd: true } });
    }
    callbacks.status("speaking");
  }

  function expectReply() {
    mute();
    clearTimeout(awaiting);
    // Never leave the learner muted if the teacher does not answer.
    awaiting = setTimeout(() => {
      awaiting = undefined;
      settle();
    }, 10000);
  }

  /** Instructs the teacher, answering a waiting tool call if there is one. */
  function direct(text: string) {
    clearPlayback();
    if (pending) {
      const { ids } = pending;
      pending = undefined;
      send({
        toolResponse: {
          functionResponses: ids.map((id) => ({
            id,
            name: "next_step",
            response: { result: text },
          })),
        },
      });
    } else {
      // The rest of an unfinished reply is about the previous request.
      discarding = generating;
      send({
        clientContent: {
          turns: [{ role: "user", parts: [{ text }] }],
          turnComplete: true,
        },
      });
    }
    generating = false;
    expectReply();
  }

  /** Runs once the teacher has gone quiet, both on the wire and aloud. */
  function settle() {
    if (!lesson || closed || !ready) return;
    if (generating || awaiting !== undefined || sources.size) return;
    if (lesson.finished()) close("수업을 모두 마쳤어요.");
    else if (pending) direct(lesson.advance(pending.result));
    else if (!listening && reopening === undefined) {
      // Let the speaker's tail fade so the teacher does not hear itself.
      const tail = 300 + Math.min(700, (context?.outputLatency || 0) * 1000);
      reopening = setTimeout(() => {
        reopening = undefined;
        listening = true;
        callbacks.status("listening");
      }, tail);
    }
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
      if (closed || sources.size) return;
      if (lesson) settle();
      else callbacks.status("listening");
    };
    const start =
      playbackEnd > context.currentTime
        ? playbackEnd
        : context.currentTime + lead;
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
      session.send(
        JSON.stringify({
          setup: lesson
            ? lessonSetup(lesson.instruction)
            : buildLiveSetup(language, topic, difficulty),
        }),
      );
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
            if (lesson && !listening) return;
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
                text: lesson
                  ? lesson.opening()
                  : "Begin now. Greet the learner and ask your first short question in the selected language.",
              },
            }),
          );
          if (lesson) expectReply();
          else callbacks.status("listening");
        }
        if (lesson && message.toolCall?.functionCalls?.length) {
          const calls = message.toolCall.functionCalls;
          // The model waits for this answer, so nothing more is on its way.
          generating = discarding = false;
          clearTimeout(awaiting);
          awaiting = undefined;
          pending = {
            ids: calls.map((call) => call.id),
            result: calls[0].args?.result === "good" ? "good" : "again",
          };
          mute();
          settle();
        }
        if (
          pending?.ids.some(
            (id) => id && message.toolCallCancellation?.ids?.includes(id),
          )
        ) {
          pending = undefined;
          settle();
        }
        const content = message.serverContent;
        if (!content) return;
        if (content.interrupted) {
          clearPlayback();
          if (!lesson) callbacks.status("listening");
        }
        if (typeof content.inputTranscription?.text === "string")
          callbacks.transcript("user", content.inputTranscription.text);
        if (
          !discarding &&
          typeof content.outputTranscription?.text === "string"
        )
          callbacks.transcript("ai", content.outputTranscription.text);
        if (!content.interrupted && !discarding) {
          for (const part of content.modelTurn?.parts ?? []) {
            if (
              part.inlineData?.data &&
              part.inlineData.mimeType?.startsWith("audio/pcm")
            ) {
              if (lesson) {
                generating = true;
                clearTimeout(awaiting);
                awaiting = undefined;
                mute();
              }
              play(part.inlineData.data, part.inlineData.mimeType);
            }
          }
        }
        if (content.turnComplete || content.interrupted) callbacks.turnEnd();
        if (
          content.generationComplete ||
          content.turnComplete ||
          content.interrupted
        ) {
          generating = discarding = false;
          settle();
        }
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

  return {
    stop: () => close(),
    /** Moves on at the learner's request, keeping a verdict already given. */
    next() {
      if (lesson && ready && !closed && !lesson.finished())
        direct(lesson.advance(pending?.result ?? "again"));
    },
    say(text: string) {
      if (lesson && ready && !closed && !lesson.finished()) direct(text);
    },
  };
}
