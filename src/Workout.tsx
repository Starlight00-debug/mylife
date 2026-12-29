import { useEffect, useState } from "react";
import Gym from "./Gym";
import Golf from "./Golf";
export default function Workout({
  quick = "",
  tick = 0,
}: {
  quick?: string;
  tick?: number;
}) {
  const [mode, setMode] = useState("헬스");
  useEffect(() => {
    if (quick === "헬스" || quick === "오늘 헬스") setMode("헬스");
    if (quick === "골프" || quick === "오늘 골프" || quick === "문제점")
      setMode("골프");
  }, [quick, tick]);
  return (
    <>
      <p className="eyebrow">MOVE AT YOUR OWN PACE</p>
      <h1>
        움직이는 하루<span className="accent">.</span>
      </h1>
      <div className="segmented">
        {["헬스", "골프"].map((m) => (
          <button
            className={mode === m ? "active" : ""}
            key={m}
            onClick={() => setMode(m)}
          >
            {m}
          </button>
        ))}
      </div>
      <div hidden={mode !== "헬스"}>
        <Gym quick={quick} tick={tick} />
      </div>
      <div hidden={mode !== "골프"}>
        <Golf quick={quick} tick={tick} />
      </div>
    </>
  );
}
