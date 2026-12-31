import { GeminiRetryNotice } from "./GeminiRetryNotice";
import { useEffect, useRef, useState } from "react";
import type { MetroView } from "./Metronome";
import { seed, today, useRows, useSetting } from "./data";
import { todayWorkout } from "./gym-history";
import { summary } from "./logic";
import { Card } from "./ui";
import Workout from "./Workout";
import Meals from "./Meals";
import Piano from "./Piano";
import PwaUpdates from "./PwaUpdates";
import Settings from "./Settings";
import { formatHomeMealLine } from "./meals-logic";
import "./App.css";
import Language, { ReviewLink } from "./Language";
const tabs = ["홈", "운동", "식단", "피아노", "언어"];
export default function App() {
  const scroller = useRef<HTMLDivElement>(null);
  const leaveGuardRef = useRef<(() => boolean) | null>(null);
  const [metro, setMetro] = useState<MetroView>({
    playing: false,
    bpm: 80,
    visible: false,
  });
  const [stopMetro, setStopMetro] = useState(0);
  const [tab, setTab] = useState("홈"),
    [settings, showSettings] = useState(false),
    [error, setError] = useState(""),
    [quick, setQuick] = useState(""),
    [tick, setTick] = useState(0),
    [revision, setRevision] = useState(0),
    [now, setNow] = useState(() => Date.now());
  const sessions = useRows("gymSessions"),
    golf = useRows("golfPractices"),
    piano = useRows("pianoPractices"),
    meals = useRows("meals"),
    problems = useRows("golfProblems"),
    last = useSetting("lastBackup"),
    week = Number(useSetting("week", "1"));
  const stats = summary(sessions, golf, piano, today(), week),
    mealLine = formatHomeMealLine(meals, today()),
    stale = !last || now - Date.parse(last) > 7 * 86400000;
  useEffect(() => {
    void seed().catch((e) => setError(String(e)));
    if (!localStorage.getItem("persistAsked")) {
      void navigator.storage
        ?.persist?.()
        .then(() => localStorage.setItem("persistAsked", "yes"))
        .catch(() => {});
    }
  }, []);
  useEffect(() => {
    const restored = () => {
      sessionStorage.removeItem("pianoTimer");
      sessionStorage.removeItem("golfTimer");
      setQuick("");
      setRevision((n) => n + 1);
    };
    const refreshClock = () => setNow(Date.now());
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshClock();
    };
    const clock = setInterval(refreshClock, 60000);
    window.addEventListener("focus", refreshClock);
    window.addEventListener("pageshow", refreshClock);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("mylife-restored", restored);
    return () => {
      clearInterval(clock);
      window.removeEventListener("focus", refreshClock);
      window.removeEventListener("pageshow", refreshClock);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("mylife-restored", restored);
    };
  }, []);
  const go = (t: string, q = "") => {
    if (leaveGuardRef.current && !leaveGuardRef.current()) return;
    setTab(t);
    showSettings(false);
    setQuick(q);
    setTick((n) => n + 1);
    scroller.current?.scrollTo(0, 0);
  };
  return (
    <div className="app">
      <div className="app-scroll" ref={scroller}>
        <header>
          <button className="brand" onClick={() => go("홈")}>
            my<span>life</span>
            <i />
          </button>
          <button
            className="icon-button"
            aria-label={settings ? "설정 닫기" : "설정"}
            onClick={() => {
              if (!settings && leaveGuardRef.current && !leaveGuardRef.current())
                return;
              showSettings(!settings);
              scroller.current?.scrollTo(0, 0);
            }}
          >
            {settings ? "✕" : "⚙"}
          </button>
        </header>
        <main>
          <GeminiRetryNotice />
          <PwaUpdates />
          {error && (
            <p role="alert" className="notice">
              {error}
            </p>
          )}
          <div hidden={!settings}>
            <Settings />
          </div>
          <div hidden={settings || tab !== "홈"}>
            <p className="eyebrow">YOUR EVERYDAY, A LITTLE BETTER</p>
            <h1 className="home-title">
              나를 위한 작은 기록들<span className="accent">.</span>
            </h1>
            <p className="subtitle">
              {new Date(now).toLocaleDateString("ko-KR", {
                month: "long",
                day: "numeric",
                weekday: "long",
              })}{" "}
              · 오늘도 나의 속도로
            </p>
            <Card className="hero">
              <div className="section-head">
                <span>이번 주의 나</span>
                <span>↗</span>
              </div>
              <div className="stats">
                <div>
                  <strong>
                    {stats.workouts}
                    <small>회</small>
                  </strong>
                  <span>운동 기록</span>
                </div>
                <div>
                  <strong>
                    {stats.piano}
                    <small>분</small>
                  </strong>
                  <span>피아노와 함께</span>
                </div>
              </div>
              {stats.activeToday ? (
                <button
                  className="hero-note"
                  onClick={() =>
                    go("운동", todayWorkout(sessions, golf, today()))
                  }
                >
                  ✓ 오늘의 운동을 기록했어요
                </button>
              ) : (
                <p className="hero-note">오늘의 첫 기록을 기다리고 있어요</p>
              )}
            </Card>
            <h2>지금, 시작해 볼까요?</h2>
            <div className="quick-grid">
              {[
                ["운동", "헬스", "↗", "헬스 기록", "한 세트의 성취"],
                ["운동", "골프", "⚑", "골프 연습", "조금 더 정확하게"],
                ["피아노", "타이머", "♬", "피아노 타이머", "나만의 리듬으로"],
              ].map(([t, q, icon, label, desc]) => (
                <button className="quick" key={label} onClick={() => go(t, q)}>
                  <i>{icon}</i>
                  <strong>{label}</strong>
                  <small>{desc}</small>
                  <span>↗</span>
                </button>
              ))}
            </div>
            <button
              className="problem-link"
              onClick={() => go("운동", "문제점")}
            >
              골프 · 진행 중인 문제{" "}
              <strong>
                {problems.filter((p) => p.status === "open").length}
              </strong>
              <span>살펴보기 →</span>
            </button>
            <button className="meal-home-link" onClick={() => go("식단")}>
              <span className="meal-home-text">{mealLine.text}</span>
              <span className="meal-home-action">{mealLine.action}</span>
            </button>
            <ReviewLink open={() => go("언어", "복습")} />
            <div
              className={`backup-note ${stale ? "backup-warning" : ""}`}
              role={stale ? "status" : undefined}
            >
              {stale
                ? "◌ 백업할 시간이 되었어요"
                : "✓ 마지막 백업 " + new Date(last).toLocaleString("ko-KR")}
              <button
                className="text-button"
                onClick={() => showSettings(true)}
              >
                백업 관리 →
              </button>
            </div>
          </div>
          <div hidden={settings || tab !== "운동"}>
            <Workout key={revision} quick={quick} tick={tick} />
          </div>
          <div hidden={settings || tab !== "식단"}>
            <Meals key={revision} />
          </div>
          <div hidden={settings || tab !== "피아노"}>
            <p className="eyebrow">FIND YOUR OWN RHYTHM</p>
            <h1>
              마음이 머무는 선율<span className="accent">.</span>
            </h1>
            <Piano
              key={revision}
              quick={quick}
              tick={tick}
              visible={!settings && tab === "피아노"}
              onState={setMetro}
              stopSignal={stopMetro}
              onOpenSettings={() => {
                showSettings(true);
                scroller.current?.scrollTo(0, 0);
              }}
            />
          </div>
          {!settings && tab === "언어" && (
            <Language
              key={tick}
              review={quick === "복습"}
              onRecord={() => setStopMetro((n) => n + 1)}
              onGuardChange={(fn) => {
                leaveGuardRef.current = fn;
              }}
            />
          )}
        </main>
      </div>
      {metro.playing && !metro.visible && (
        <button
          type="button"
          className="metro-mini"
          onClick={() => setStopMetro((n) => n + 1)}
        >
          메트로놈 ♩={metro.bpm} 정지
        </button>
      )}
      <nav aria-label="주 메뉴">
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-label={t}
            aria-current={!settings && tab === t ? "page" : undefined}
            onClick={() => go(t)}
          >
            <span aria-hidden="true">{["⌂", "↗", "◎", "♬", "あ"][i]}</span>
            {t}
          </button>
        ))}
      </nav>
    </div>
  );
}
