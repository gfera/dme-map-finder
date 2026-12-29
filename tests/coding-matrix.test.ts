import { describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMainStore } from "../src/store";
import {
  bertoneProfiles,
  codingRows,
  analyzeFirmwareUsage,
} from "../src/utils/firmware-usage";
import { findPointerTables } from "../src/utils/map-base";
import { readRom } from "./rom";

describe("Bertone coding matrix", () => {
  it("matches the full trace for every mask and all base maps", () => {
    const { buffer } = readRom("bertone.bin");
    const table = findPointerTables(buffer)[0];
    const original = analyzeFirmwareUsage(buffer, table)!;
    const profiles = bertoneProfiles(buffer, original.coding)!;
    expect(profiles).toHaveLength(10);
    for (let mask = 0; mask < 32; mask += 2) {
      const copy = buffer.slice();
      copy.fill(0xc0 | mask, 0x1f54, 0x1f57);
      const result = analyzeFirmwareUsage(copy, table)!;
      const profile = profiles.find((p) => p.masks.includes(mask))!;
      expect(profile.lists).toEqual(
        new Set(result.lists.filter((l) => l.active).map((l) => l.address))
      );
      for (const [address, selection] of original.uses) {
        const row = codingRows(profiles, {
          coding: original.coding,
          selection,
        })!.rows.find((r) => r.id === profile.id)!;
        expect(row.compatible).toBe(
          result.uses.get(address)!.status === "active"
        );
      }
    }
    const changed = buffer.slice();
    changed[0x7c16] ^= 1;
    expect(bertoneProfiles(changed, original.coding)).toBeNull();
  }, 30000);

  it("tracks coding changes, undo and ROM replacement", () => {
    setActivePinia(createPinia());
    const store = useMainStore();
    const load = (name: string) =>
      store.loadFile({ name, buffer: readRom(name).buffer.slice().buffer });
    load("bertone.bin");
    const matrix = (address: number) =>
      codingRows(
        store.profiles,
        store.maps.find((m) => m.dataAddress === address)!.usage!
      )!;
    expect(matrix(0x5743).bits).toEqual([1, 4]);
    expect(
      matrix(0x5743)
        .rows.filter((r) => r.compatible)
        .map((r) => r.id)
    ).toEqual(["P9"]);
    expect(matrix(0x4870).rows.some((r) => r.compatible)).toBe(false);
    const current = () => matrix(0x567a).rows.find((r) => r.current)?.id;
    expect(current()).toBe("P1");
    store.prepareComparison();
    store.switchTransmission();
    expect(current()).toBe("P2");
    store.undo();
    expect(current()).toBe("P1");
    load("m42b18_070.bin");
    expect(store.profiles).toBeNull();
  }, 20000);
});
