import { useEffect, useState } from "react";
import { seed, today, useRows, useSetting } from "./data";
import { summary } from "./logic";
import { Card } from "./ui";
import Workout from "./Workout";
import Piano from "./Piano";
import Devices, { DeviceFavorites } from "./Devices";
import Settings from "./Settings";
import "./App.css";
const tabs = ["홈", "운동", "피아노", "기기"];
export default function App() {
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
    problems = useRows("golfProblems"),
    last = useSetting("lastBackup"),
    week = Number(useSetting("week", "1"));
  const stats = summary(sessions, golf, piano, today(), week),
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
    const clock = setInterval(() => setNow(Date.now()), 60000);
    window.addEventListener("mylife-restored", restored);
    return () => {
      clearInterval(clock);
      window.removeEventListener("mylife-restored", restored);
    };
  }, []);
  const go = (t: string, q = "") => {
    setTab(t);
    showSettings(false);
    setQuick(q);
    setTick((n) => n + 1);
    window.scrollTo(0, 0);
  };
  return (
    <div className="app">
      <header>
        <button className="brand" onClick={() => go("홈")}>
          my<span>life</span>
          <i />
        </button>
        <button
          className="icon-button"
          aria-label={settings ? "설정 닫기" : "설정"}
          onClick={() => {
            showSettings(!settings);
            window.scrollTo(0, 0);
          }}
        >
          {settings ? "✕" : "⚙"}
        </button>
      </header>
      <main>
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
          <h1>
            나를 위한
            <br />
            작은 기록들<span className="accent">.</span>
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
            <p className="hero-note">
              {stats.activeToday
                ? "✓ 오늘의 운동을 기록했어요"
                : "오늘의 첫 기록을 기다리고 있어요"}
            </p>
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
          <button className="problem-link" onClick={() => go("운동", "문제점")}>
            골프 · 진행 중인 문제{" "}
            <strong>
              {problems.filter((p) => p.status === "open").length}
            </strong>
            <span>살펴보기 →</span>
          </button>
          <h2>우리 집, 바로 연결</h2>
          <DeviceFavorites />
          <div
            className={`backup-note ${stale ? "backup-warning" : ""}`}
            role={stale ? "status" : undefined}
          >
            {stale
              ? "◌ 백업할 시간이 되었어요"
              : "✓ 마지막 백업 " + new Date(last).toLocaleString("ko-KR")}
            <button className="text-button" onClick={() => showSettings(true)}>
              백업 관리 →
            </button>
          </div>
        </div>
        <div hidden={settings || tab !== "운동"}>
          <Workout key={revision} quick={quick} tick={tick} />
        </div>
        <div hidden={settings || tab !== "피아노"}>
          <p className="eyebrow">FIND YOUR OWN RHYTHM</p>
          <h1>
            마음이 머무는 선율<span className="accent">.</span>
          </h1>
          <Piano key={revision} quick={quick} tick={tick} />
        </div>
        <div hidden={settings || tab !== "기기"}>
          <Devices key={revision} />
        </div>
      </main>
      <nav aria-label="주 메뉴">
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-label={t}
            aria-current={!settings && tab === t ? "page" : undefined}
            onClick={() => go(t)}
          >
            <span aria-hidden="true">{["⌂", "↗", "♬", "▣"][i]}</span>
            {t}
          </button>
        ))}
      </nav>
    </div>
  );
}
