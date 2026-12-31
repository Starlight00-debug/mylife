import { describe, expect, it } from "vitest";
import {
  completedSetNeedsReps,
  normalizeNumberText,
} from "../src/number-input";
describe("numeric draft text", () => {
  it.each([
    ["020", "20"],
    ["000", "0"],
    ["0.5", "0.5"],
    ["00.50", "0.50"],
    [".5", "0.5"],
    ["0.", "0."],
    ["", ""],
  ])(
    "normalizes %s without turning blank drafts into zero",
    (raw, expected) => {
      expect(normalizeNumberText(raw)).toBe(expected);
    },
  );
  it("retains integer and signed BPM rules without parsing incomplete text", () => {
    expect(normalizeNumberText("-020", true, true)).toBe("-20");
    expect(normalizeNumberText("-", true, true)).toBe("-");
    for (const value of ["1e3", "a", "1.2.3", "-1"])
      expect(normalizeNumberText(value)).toBeNull();
  });
  it.each([
    ["280.", "280."],
    ["280.5", "280."],
    ["280..57", "280."],
    ["00280.5", "280."],
    [".5", "0."],
  ])("drops the fraction of %s in integer fields", (raw, expected) => {
    expect(normalizeNumberText(raw, true)).toBe(expected);
  });
  it("requires positive reps only for completed sets", () => {
    expect(completedSetNeedsReps({ done: true, reps: 0 })).toBe(true);
    expect(completedSetNeedsReps({ done: true, reps: NaN })).toBe(true);
    expect(completedSetNeedsReps({ done: false, reps: 0 })).toBe(false);
    expect(completedSetNeedsReps({ done: true, reps: 1 })).toBe(false);
  });
});
