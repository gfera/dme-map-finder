import { describe, expect, it } from "vitest";
import * as converters from "../src/utils/unit-converters";

const all = Object.entries(converters).filter(
  (entry): entry is [string, converters.UnitConverter] =>
    entry[1] instanceof converters.UnitConverter
);

// Evaluates a TunerPro equation (only X, numbers and arithmetic)
const evaluate = (equation: string, x: number) =>
  new Function("X", `return ${equation}`)(x) as number;

// The screen rounds to 1 or 2 decimals
const ROUNDING = 0.051;

describe.each(all)("%s", (_name, converter) => {
  it("gives the same value on screen and in the XDF", () => {
    for (let raw = 1; raw <= 255; raw++) {
      const screen = converter.converter(raw);
      const xdf = evaluate(converter.xdfconverter, raw);
      expect(Math.abs(screen - xdf)).toBeLessThanOrEqual(ROUNDING);
    }
  });
});

// Axis tables are stored as deltas, so their converter has to work on a difference.
// Not for AFR, which is never an axis (1881.6 / X is not linear).
const linear = all.filter(([name]) => name !== "CAFR");

describe.each(linear)("%s as an axis", (_name, converter) => {
  it("converts a delta without the offset", () => {
    // value(a - b) = value(a) - delta(b)
    for (const [a, b] of [
      [200, 30],
      [255, 1],
      [100, 100],
    ]) {
      const expected = converter.converter(a - b);
      const actual = converter.converter(a) - evaluate(converter.xdfdelta, b);
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(ROUNDING * 3);
    }
  });
});

describe("range", () => {
  it("is what a byte can represent, and finite", () => {
    expect(converters.CRPM.range).toEqual({ min: 0, max: 10200 });
    expect(converters.CBase.range).toEqual({ min: 0, max: 255 });
    const afr = converters.CAFR.range; // 1881.6 / 0 is not a value
    expect(Number.isFinite(afr.min) && Number.isFinite(afr.max)).toBe(true);
  });
});
