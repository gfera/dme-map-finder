import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMainStore } from "../src/store";
import { alignPlots } from "../src/utils/map-interpolation";
import { readRom } from "./rom";

const file = (name = "bertone.bin") => ({
  name,
  buffer: readRom(name).buffer.slice().buffer,
});

describe("calibration adjustments", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("adjusts a row and a column using column-major storage and one undo per action", () => {
    const store = useMainStore();
    store.loadFile(file());
    const map = store.maps.find((map) => map.dataAddress === 0x5743)!;
    const before = [...map.rawValues];
    const row = {
      dataAddress: map.dataAddress,
      scope: "row",
      index: 2,
      format: "converted",
      operation: "offset",
      value: 1.5,
    } as const;
    expect(store.previewRangeEdit(row).count).toBe(12);
    expect(map.rawValues).toEqual(before);
    store.applyRangeEdit(row);
    expect(map.rawValues).toEqual(
      before.map((byte, i) => (i % 7 === 2 ? byte + 2 : byte))
    );
    const afterRow = [...map.rawValues];
    store.applyRangeEdit({
      ...row,
      scope: "column",
      index: 1,
      operation: "percent",
      format: "raw",
      value: -10,
    });
    expect(map.rawValues).toEqual(
      afterRow.map((byte, i) =>
        i >= 7 && i < 14 ? Math.round(byte * 0.9) : byte
      )
    );
    store.undo();
    expect(map.rawValues).toEqual(afterRow);
    store.undo();
    expect(map.rawValues).toEqual(before);
    expect(store.changes).toHaveLength(0);
  });

  it("rejects a whole table adjustment atomically when any cell exceeds the byte range", () => {
    const store = useMainStore();
    store.loadFile(file());
    const request = {
      dataAddress: 0x5743,
      scope: "table",
      format: "raw",
      operation: "offset",
      value: 185,
    } as const;
    expect(() => store.applyRangeEdit(request)).toThrow(/255/);
    expect(store.changes).toHaveLength(0);
    expect(store.canUndo).toBe(false);
  });

  it("combines the signed AFM exponents and updates the working curve on edit and undo", () => {
    const store = useMainStore();
    store.loadFile(file());
    store.loadReference(file("m42b18_070.bin"));
    expect(store.workingAfmCurve).toHaveLength(256);
    expect(store.workingAfmCurve?.[0]).toBe((129 * 165) / 16);
    expect(store.workingAfmCurve?.[32]).toBe((129 * 147) / 8);
    expect(store.reference?.afmCurve?.[0]).toBe((129 * 164) / 16);
    store.applyRangeEdit({
      dataAddress: 0x4720,
      scope: "table",
      format: "raw",
      operation: "offset",
      value: -1,
    });
    expect(store.workingAfmCurve).toEqual(store.reference?.afmCurve);
    store.undo();
    expect(store.workingAfmCurve?.[0]).toBe((129 * 165) / 16);
  });
});

describe("plot alignment", () => {
  it("samples on the shared domain and interpolates from both axes with different grid sizes", () => {
    // The working grid is z = x + 2*y; the reference is z = 10 + x + 2*y.
    const curve = alignPlots(
      { x: [0, 4], y: [0, 6], values: [0, 12, 4, 16] },
      { x: [1, 3, 5], y: [2, 4], values: [15, 19, 17, 21, 19, 23] }
    );
    expect(curve).toEqual({
      x: [1, 3, 4],
      y: [2, 4],
      working: [5, 9, 7, 11, 8, 12],
      reference: [15, 19, 17, 21, 18, 22],
      interpolated: true,
    });
  });

  it("does not extrapolate over disjoint axes or guess which repeated breakpoint to interpolate", () => {
    const a = { x: [1, 2], y: [0], values: [1, 2] };
    expect(alignPlots(a, { ...a, x: [3, 4] })).toBeUndefined();
    expect(alignPlots(a, { ...a, x: [1, 1] })).toBeUndefined();
  });
});
