import NumberInput from "./NumberInput";
import { useEffect, useRef, useState } from "react";
import { setSetting, setting } from "./data";
import { Card, Field } from "./ui";
import {
  clampBpm,
  customRhythm,
  defaults,
  MetroAudio,
  readMetro,
  rhythms,
  spinStep,
  sounds,
  type Sound,
  type MetroSettings,
} from "./metronome-audio";

function Spin({
  direction,
  change,
}: {
  direction: -1 | 1;
  change: (step: number) => void;
}) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const started = useRef(0);
  const pointerClick = useRef(false);
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState !== "visible") stop();
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    window.addEventListener("pagehide", stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      stop();
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
      window.removeEventListener("pagehide", stop);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  return (
    <button
      type="button"
      className="metro-spin"
      aria-label={direction === 1 ? "BPM 올리기" : "BPM 내리기"}
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        pointerClick.current = true;
        stop();
        started.current = performance.now();
        change(direction);
        e.currentTarget.setPointerCapture(e.pointerId);
        const repeat = () => {
          change(direction * spinStep(performance.now() - started.current));
          timer.current = setTimeout(repeat, 100);
        };
        timer.current = setTimeout(repeat, 400);
      }}
      onPointerMove={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < b.left ||
          e.clientX > b.right ||
          e.clientY < b.top ||
          e.clientY > b.bottom
        )
          stop();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onLostPointerCapture={stop}
      onClick={(e) => {
        if (pointerClick.current) {
          pointerClick.current = false;
          return;
        }
        if (e.detail === 0) change(direction);
      }}
      onKeyDown={() => {
        pointerClick.current = false;
      }}
    >
      {direction === 1 ? "+" : "−"}
    </button>
  );
}
export type MetroView = { playing: boolean; bpm: number; visible: boolean };
export type MetroControls = {
  onState?: (state: MetroView) => void;
  stopSignal?: number;
  recordingLocked?: boolean;
};
export function Metronome({
  onState,
  stopSignal = 0,
  recordingLocked = false,
}: MetroControls = {}) {
  const [config, setConfig] = useState<MetroSettings>(defaults),
    [raw, setRaw] = useState("80"),
    [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false),
    [starting, setStarting] = useState(false),
    [beat, setBeat] = useState(0),
    [error, setError] = useState("");
  const [name, setName] = useState(""),
    [pattern, setPattern] = useState("1-3-1");
  const current = useRef(config),
    engine = useRef<MetroAudio | null>(null);
  const preview = useRef<MetroAudio | null>(null);
  const draft = useRef("80");
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(
        entry.isIntersecting &&
          entry.intersectionRect.height > 0 &&
          entry.intersectionRect.width > 0,
      ),
    );
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    onState?.({ playing, bpm: config.bpm, visible });
  }, [playing, config.bpm, visible, onState]);
  useEffect(() => {
    if (!stopSignal) return;
    engine.current?.close();
    engine.current = null;
    setPlaying(false);
  }, [stopSignal]);
  useEffect(() => {
    let mounted = true;
    void setting("metronome").then((value) => {
      if (mounted) {
        const c = readMetro(value);
        current.current = c;
        setConfig(c);
        setRaw(String(c.bpm));
        draft.current = String(c.bpm);
        setReady(true);
      }
    });
    return () => {
      mounted = false;
      engine.current?.close();
      preview.current?.close();
      engine.current = null;
    };
  }, []);
  const update = (patch: Partial<MetroSettings>) => {
    const next = { ...current.current, ...patch };
    current.current = next;
    if (patch.volume === 0) {
      engine.current?.mute();
      preview.current?.close();
      preview.current = null;
    } else if (patch.sound !== undefined || patch.volume !== undefined)
      engine.current?.changeSound();
    else engine.current?.refresh();
    setConfig(next);
    void setSetting("metronome", JSON.stringify(next)).catch(() =>
      setError("메트로놈 설정을 저장하지 못했습니다."),
    );
  };
  const selectSound = (sound: Sound) => {
    if (recordingLocked) {
      setError("녹음 중에는 메트로놈과 미리듣기를 사용할 수 없습니다.");
      return;
    }
    update({ sound });
    preview.current?.close();
    preview.current = null;
    if (engine.current?.active) return;
    try {
      const audio = new MetroAudio(
        () => current.current,
        () => {},
        () => {},
      );
      preview.current = audio;
      void audio.preview().catch(() => {
        if (preview.current === audio) {
          audio.close();
          setError("미리듣기를 재생하지 못했습니다. 다시 선택하세요.");
        }
      });
    } catch {
      setError("이 브라우저에서 오디오를 시작할 수 없습니다.");
    }
  };
  const commit = () => {
    const bpm = clampBpm(draft.current, current.current.bpm);
    draft.current = String(bpm);
    setRaw(String(bpm));
    update({ bpm });
  };
  const change = (step: number) => {
    const bpm = Math.min(
      300,
      Math.max(20, clampBpm(draft.current, current.current.bpm) + step),
    );
    draft.current = String(bpm);
    setRaw(String(bpm));
    update({ bpm });
  };
  return (
    <div ref={host}>
      <Card className="metronome">
        <div className="section-head">
          <h3>나의 리듬, 메트로놈</h3>
          <span className="pill" aria-live="off">
            {playing ? `${beat + 1} 박` : "준비"}
          </span>
        </div>
        <fieldset disabled={!ready} className="metro-controls">
          <div className="metro-tempo">
            <Spin direction={-1} change={change} />
            <Field label="템포 (BPM)">
              <NumberInput
                signed
                step="1"
                inputMode="numeric"
                pattern="-?[0-9]*"
                enterKeyHint="done"
                value={raw}
                onChange={(e) => {
                  if (/^-?\d*$/.test(e.target.value)) {
                    draft.current = e.target.value;
                    setRaw(e.target.value);
                  }
                }}
                onBlur={commit}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
            </Field>
            <Spin direction={1} change={change} />
          </div>
          <button
            type="button"
            disabled={starting || recordingLocked}
            onClick={() => {
              if (recordingLocked) {
                setError("녹음 중에는 메트로놈을 켤 수 없습니다.");
                return;
              }
              commit();
              if (playing) {
                engine.current?.close();
                engine.current = null;
                setPlaying(false);
                return;
              }
              try {
                preview.current?.close();
                preview.current = null;
                const audio = new MetroAudio(
                  () => current.current,
                  (p) => setBeat(p.beat),
                  () =>
                    setError(
                      "오디오가 중단되었습니다. 시작 버튼으로 다시 시도하세요.",
                    ),
                );
                engine.current = audio;
                setStarting(true);
                setError("");
                void audio
                  .start()
                  .then(() => {
                    if (engine.current === audio) setPlaying(true);
                  })
                  .catch(() => {
                    if (engine.current === audio) {
                      audio.close();
                      engine.current = null;
                      setError(
                        "오디오를 시작하지 못했습니다. 시작 버튼으로 다시 시도하세요.",
                      );
                    }
                  })
                  .finally(() => setStarting(false));
              } catch {
                setError("이 브라우저에서 오디오를 시작할 수 없습니다.");
              }
            }}
          >
            {starting
              ? "오디오 준비 중"
              : playing
                ? "메트로놈 정지"
                : "메트로놈 시작"}
          </button>
          {recordingLocked ? (
            <p role="status" className="muted">
              녹음 중에는 메트로놈과 미리듣기를 사용할 수 없습니다.
            </p>
          ) : (
            error && <p role="alert">{error}</p>
          )}
          <div className="split">
            <Field label="박자">
              <select
                value={config.meter}
                onChange={(e) => update({ meter: e.target.value })}
              >
                {["2/4", "3/4", "4/4", "6/8"].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
            <Field label={`음량 (${config.volume})`}>
              <input
                aria-label="메트로놈 음량"
                type="range"
                min="0"
                max="100"
                value={config.volume}
                onChange={(e) => update({ volume: Number(e.target.value) })}
              />
            </Field>
          </div>
          <div className="metro-sounds" role="group" aria-label="소리 종류">
            {sounds.map((s) => (
              <button
                type="button"
                key={s.id}
                disabled={recordingLocked}
                aria-pressed={config.sound === s.id}
                onClick={() => selectSound(s.id)}
              >
                {s.name}
              </button>
            ))}
          </div>
          <p className="muted">BPM 20~300 · 6/8은 8분음표 한 개가 한 박</p>
          <div className="metro-rhythms" role="group" aria-label="리듬">
            {[...rhythms, ...config.custom].map((r) => (
              <button
                type="button"
                key={r.id}
                aria-pressed={r.id === config.rhythm}
                onClick={() => update({ rhythm: r.id })}
              >
                <span>{r.name}</span>
                <span
                  className="metro-pattern"
                  aria-label={r.beats.map((b) => b.join(" + ")).join(" / ")}
                >
                  {r.beats.map((b, i) => (
                    <span className="metro-pattern-beat" key={i}>
                      {b.map((length, j) => (
                        <i key={j} style={{ flex: length }} />
                      ))}
                    </span>
                  ))}
                </span>
              </button>
            ))}
          </div>
          <details>
            <summary>직접 만들기</summary>
            <Field label="리듬 이름">
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="박마다 음 수 (1~6, 최대 8박)">
              <input
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="1-3-1"
              />
            </Field>
            <button
              type="button"
              onClick={() => {
                const r = customRhythm(name, pattern);
                if (!r) {
                  setError(
                    "이름과 1~6의 음 수를 최대 8박까지 입력하세요. 예: 1-3-1",
                  );
                  return;
                }
                update({
                  custom: [...current.current.custom, r],
                  rhythm: r.id,
                });
                setName("");
                setError("");
              }}
            >
              리듬 저장
            </button>
            {config.custom.map((r) => (
              <div className="section-head" key={r.id}>
                <span>{r.name}</span>
                <button
                  type="button"
                  className="text-button danger"
                  aria-label={`${r.name} 리듬 삭제`}
                  onClick={() =>
                    update({
                      custom: current.current.custom.filter(
                        (c) => c.id !== r.id,
                      ),
                      ...(current.current.rhythm === r.id
                        ? { rhythm: "basic" }
                        : {}),
                    })
                  }
                >
                  삭제
                </button>
              </div>
            ))}
          </details>
        </fieldset>
        <p className="muted">
          강박·보통 박·박 사이 음을 구분해요. 여러 박 리듬은 묶음 첫 음이
          강박이에요.
        </p>
      </Card>
    </div>
  );
}
