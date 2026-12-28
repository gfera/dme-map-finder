import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { readRom, ROMS } from "./rom";
import { useMainStore } from "../src/store";
import { gridRows, type GridTarget } from "../src/utils/combined-map";
import {
  calcChecksum8Bit,
  getChecksum,
  getMapTablesAddress,
} from "../src/utils/map-base";

beforeEach(() => setActivePinia(createPinia()));

function load(file = "bertone.bin") {
  const store = useMainStore();
  const { buffer } = readRom(file);
  expect(store.loadFile({ name: file, buffer: buffer.slice().buffer })).toBe(
    true
  );
  return store;
}

const edit = ({ map, index, linked }: GridTarget, value: number) => ({
  dataAddress: map.dataAddress,
  index,
  format: "raw" as const,
  combined: true,
  linked: linked && {
    dataAddress: linked.map.dataAddress,
    index: linked.index,
  },
  value,
});

describe("LOW + HIGH views", () => {
  it.each(ROMS)(
    "maps each cell back to its bank in $file",
    ({ file, total }) => {
      const store = load(file);
      expect(store.maps).toHaveLength(total);
      const active = store.pairs.filter((p) => p.active);
      if (file.includes("661")) {
        expect(store.pairs).toHaveLength(0);
        return;
      }
      expect(active.map((p) => p.name).sort()).toEqual([
        "Ignition",
        "Injection",
      ]);
      for (const pair of active) {
        const { low, high } = pair;
        const grid = gridRows(high, pair);
        expect(grid.length).toBe(low.yAxis.count + high.yAxis.count - 1);
        expect(grid.map((r) => r.load)).toEqual([
          ...low.yAxis.values,
          ...high.yAxis.values.slice(1),
        ]);
        const addresses = grid.flatMap((row) =>
          row.cells.flatMap((cell) =>
            cell.flatMap(({ map, index, linked }) => [
              map.dataAddress + index,
              ...(linked ? [linked.map.dataAddress + linked.index] : []),
            ])
          )
        );
        expect(addresses.sort()).toEqual(
          [low, high]
            .flatMap((m) => m.rawValues.map((_, i) => m.dataAddress + i))
            .sort()
        );
      }
    }
  );

  it.each([
    ["Ignition", 0x5ad1, 0x5a67],
    ["Injection", 0x56e4, 0x567a],
  ] as const)(
    "edits %s in one transaction and preserves the original layout",
    (name, low, high) => {
      const store = load();
      const pair = store.pairs.find((p) => p.active && p.name === name)!;
      expect(pair.low.dataAddress).toBe(low);
      expect(pair.high.dataAddress).toBe(high);
      const grid = gridRows(pair.low, pair);
      const original = store.loadedBin!.buffer8Bit.slice();
      const target = grid[5].cells[2][0];
      const value = original[low + 17] + 1;
      const request = edit(target, value);
      expect(store.previewEdit(request).changes.map((c) => c.address)).toEqual([
        low + 17,
        high + 14,
      ]);
      expect(store.changes).toHaveLength(0);
      store.applyEdit(request);
      expect(pair.low.rawValues[17]).toBe(value);
      expect(pair.high.rawValues[14]).toBe(value);
      store.undo();
      expect(store.changes).toHaveLength(0);
      store.redo();
      expect(store.changes).toHaveLength(2);
      store.applyEdit(edit(grid[1].cells[1][0], original[low + 7] + 1));
      store.applyEdit(edit(grid[8].cells[1][0], original[high + 10] + 1));

      const output = new Uint8Array(store.exportRom());
      const expected = original.slice();
      for (const i of [low + 17, high + 14, low + 7, high + 10]) expected[i]++;
      expected.set(output.slice(0x1f00, 0x1f02), 0x1f00);
      expect(output).toEqual(expected);
      expect(getChecksum(output)).toBe(calcChecksum8Bit(output));
      expect(getMapTablesAddress(output)).toEqual(store.addresses);
      expect(store.loadedBin!.buffer8Bit).toEqual(original);
      expect(
        store.loadFile({ name: "edited.bin", buffer: output.buffer })
      ).toBe(true);
      expect(
        store.pairs.find((p) => p.low.dataAddress === low)?.high.rawValues[14]
      ).toBe(value);
      expect(store.changes).toHaveLength(0);
    }
  );

  it("keeps conflicting edge values independent and rejects stale linked edits", () => {
    const store = load();
    const pair = store.pairs.find((p) => p.high.dataAddress === 0x5743)!;
    expect(pair.active).toBe(false);
    expect(pair.low.dataAddress).toBe(0x57ad);
    const edge = () => gridRows(pair.high, pair)[5].cells[0];
    const linked = edit(edge()[0], 55);
    const before = pair.high.rawValues[0];
    store.applyEdit({ ...linked, linked: undefined, value: before + 1 });
    expect(edge()).toHaveLength(2);
    expect(() => store.applyEdit(linked)).toThrow(/separate/);
    expect(pair.high.rawValues[0]).toBe(before);
    store.applyEdit(edit(edge()[1], before + 2));
    expect(pair.low.rawValues[5]).toBe(before + 1);
    expect(pair.high.rawValues[0]).toBe(before + 2);
    store.resetEdits();
    expect(edge()).toHaveLength(1);
    expect(() =>
      store.applyEdit({ ...linked, linked: { dataAddress: 0x5a67, index: 0 } })
    ).toThrow();
    expect(store.changes).toHaveLength(0);
  });

  it("edits shared breakpoints atomically and drops a pair when individual axes diverge", () => {
    const store = load();
    const pair = store.pairs.find((p) => p.high.dataAddress === 0x5a67)!;
    const { low, high } = pair;
    const x = {
      axis: "x" as const,
      format: "converted" as const,
      value: 1040,
      dataAddress: low.dataAddress,
      index: 1,
      linked: { dataAddress: high.dataAddress, index: 1 },
    };
    expect(() => store.applyEdit({ ...x, value: 720 })).toThrow(/strictly/);
    store.applyEdit(x);
    expect(store.changes).toHaveLength(4);
    expect(low.xAxis.values[1]).toBe(1040);
    expect(high.xAxis.values[1]).toBe(1040);
    store.undo();
    expect(store.changes).toHaveLength(0);
    const y = {
      ...edit(gridRows(low, pair)[5].axis, 4.2),
      axis: "y" as const,
      format: "converted" as const,
    };
    expect(() => store.applyEdit({ ...y, value: 5 })).toThrow();
    expect(store.changes).toHaveLength(0);
    store.applyEdit(y);
    expect(low.yAxis.values.at(-1)).toBe(4.2);
    expect(high.yAxis.values[0]).toBe(4.2);
    store.undo();
    store.applyEdit({ ...x, linked: undefined });
    expect(store.pairs.some((p) => p.low === low)).toBe(false);
    store.undo();
    expect(store.pairs.some((p) => p.low === low)).toBe(true);
  });
});
