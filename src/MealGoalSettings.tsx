import NumberInput from "./NumberInput";
import { setSetting, useSetting } from "./data";
import { Card, Field } from "./ui";

export function MealGoalFields() {
  const goalKcal = useSetting("mealGoalKcal", "");
  const goalProtein = useSetting("mealGoalProtein", "");
  return (
    <>
      <div className="split">
        <Field label="목표 칼로리 (kcal, 선택)">
          <NumberInput
            min="0"
            max="20000"
            step="1"
            placeholder="미설정"
            value={goalKcal}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "") {
                void setSetting("mealGoalKcal", "");
                return;
              }
              const n = Number(v);
              if (Number.isFinite(n) && n >= 0 && n <= 20000) {
                void setSetting("mealGoalKcal", n === 0 ? "" : String(n));
              }
            }}
          />
        </Field>
        <Field label="목표 단백질 (g, 선택)">
          <NumberInput
            min="0"
            max="1000"
            step="any"
            placeholder="미설정"
            value={goalProtein}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "") {
                void setSetting("mealGoalProtein", "");
                return;
              }
              const n = Number(v);
              if (Number.isFinite(n) && n >= 0 && n <= 1000) {
                void setSetting("mealGoalProtein", n === 0 ? "" : String(n));
              }
            }}
          />
        </Field>
      </div>
      {(goalKcal || goalProtein) && (
        <div className="meal-goal-actions">
          <button
            type="button"
            className="text-button"
            onClick={() => {
              void setSetting("mealGoalKcal", "");
              void setSetting("mealGoalProtein", "");
            }}
          >
            식단 목표 비우기
          </button>
        </div>
      )}
      <p className="muted">
        비워 두면 식단 화면에 목표를 표시하지 않아요. 모든 숫자는 어림값
        기준이며, 넘거나 모자라도 경고하지 않아요.
      </p>
    </>
  );
}

export default function MealGoalSettings() {
  return (
    <Card>
      <h2>식단 목표 (선택)</h2>
      <MealGoalFields />
    </Card>
  );
}
