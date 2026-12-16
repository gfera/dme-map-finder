import { describe, expect, it } from "vitest";
import { MapCategories } from "../src/models/map";
import { analyze, ROMS } from "./rom";

describe.each(ROMS)("$file", ({ file }) => {
  const { addresses, maps, all } = analyze(file);
  const base = maps.filter((m) => !m.isAxis);

  it("sizes every map to exactly the space up to the next one", () => {
    // The strongest sign that a map was read correctly. The last one has no next map.
    base.slice(0, -1).forEach((map, i) => {
      const { xAxis, yAxis } = map;
      const size =
        xAxis.totalSize + yAxis.totalSize + xAxis.count * yAxis.count;
      expect(size, `${map.addressString} ${map.name}`).toBe(
        addresses[i + 1] - map.address
      );
    });
  });

  it("gives every map its own data address", () => {
    const seen = new Map<number, string>();
    for (const map of all) {
      const other = seen.get(map.dataAddress);
      expect(
        other,
        `${map.name} repeats the address of ${other}`
      ).toBeUndefined();
      seen.set(map.dataAddress, map.name);
    }
  });

  it("never gives a name that depends on garbage", () => {
    for (const map of all) {
      expect(map.name).not.toMatch(/\s{2,}/);
      expect(map.xAxis.count).toBeGreaterThan(0);
      expect(map.rawValues.length).toBeGreaterThan(0);
    }
  });

  it("puts every axis table in the category of its map", () => {
    for (const axis of maps.filter((m) => m.isAxis)) {
      const owner = base.find((m) => m.address === axis.address)!;
      expect(axis.name.startsWith(`[AXIS] ${owner.name} - `)).toBe(true);
      expect(axis.category).toBe(owner.category);
    }
  });
});

describe("bertone.bin", () => {
  const { maps } = analyze("bertone.bin");
  const find = (address: number) =>
    maps.find((m) => m.address === address && !m.isAxis)!;

  it("reads a 2D map completely (Advance High at 0x572c)", () => {
    const map = find(0x572c);
    expect(map.name).toBe("Advance High (BTDC)");
    expect(map.dataAddress).toBe(0x5743);
    expect([map.xAxis.count, map.yAxis.count]).toEqual([12, 7]);
    expect(map.xAxis.values).toEqual([
      720, 1000, 1520, 2000, 2520, 3000, 3920, 4120, 4320, 5000, 5520, 6000,
    ]);
    expect(map.yAxis.values).toEqual([4, 4.5, 5, 5.5, 6, 6.5, 7]);
    // Data is stored by columns: the first column is the first 7 values
    expect(map.values.slice(0, 7)).toEqual([
      12.75, 5.25, 2.25, 0.75, -0.75, -0.75, -1.5,
    ]);
    expect(map.category).toBe(MapCategories.Ignition);
  });

  it("makes an axis table that shares the address of its map", () => {
    const axes = maps.filter((m) => m.isAxis && m.address === 0x572c);
    expect(axes.map((a) => a.name)).toEqual([
      "[AXIS] Advance High (BTDC) - RPM",
      "[AXIS] Advance High (BTDC) - Load",
    ]);
    const [rpm] = axes;
    expect(rpm.dataAddress).toBe(0x572e);
    expect(rpm.xAxis.values).toEqual(
      Array.from({ length: 12 }, (_, i) => i + 1)
    );
    expect(rpm.values).toEqual(find(0x572c).xAxis.values);
  });

  it("keeps maps with a descriptor we cannot name", () => {
    const unnamed = maps.filter((m) => m.name.includes("Unknown 0x"));
    expect(unnamed.length).toBeGreaterThan(0);
    for (const map of unnamed) expect(map.category).toBe(MapCategories.Unknown);
  });
});

describe("m43b18_661.bin (64K)", () => {
  const { maps } = analyze("m43b18_661.bin");

  it("reads Y axes with more than 12 values", () => {
    const map = maps.find((m) => m.address === 0x5d52 && !m.isAxis)!;
    expect(map.yAxis.count).toBe(14);
    expect(map.yAxis.values).toEqual([
      1.5, 2, 2.5, 3, 3.5, 4, 4.8, 5.5, 6, 6.5, 7, 7.5, 8, 8.8,
    ]);
  });

  it("does not take a 4x1 map for a 4x24 one", () => {
    const map = maps.find((m) => m.address === 0x59df && !m.isAxis)!;
    expect([map.xAxis.count, map.yAxis.count]).toEqual([4, 1]);
  });
});
