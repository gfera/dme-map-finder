import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMainStore } from "../src/store";
import { readRom, ROMS } from "./rom";
import { calcChecksum8Bit, getChecksum } from "../src/utils/map-base";
import { matchTables } from "../src/utils/rom-comparison";
import { CIgnitionBTDC45 } from "../src/utils/unit-converters";

const file = (name = "bertone.bin") => ({
  name,
  buffer: readRom(name).buffer.slice().buffer,
});
const address = 0x5743;

describe("ROM comparison", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it("compares the live edit, preserves tabs and history, and validates bulk copies", () => {
    const store = useMainStore();
    store.loadFile(file());
    const item = store.mapGroups
      .flatMap((g) => g.items)
      .find((i) => i.map.dataAddress === address)!;
    store.toggleMap(item);
    store.applyEdit({
      dataAddress: address,
      index: 0,
      value: 48,
      format: "raw",
    });
    const other = file();
    const bytes = new Uint8Array(other.buffer);
    bytes[address + 7]++;
    store.loadReference(other);
    bytes[address] = 0;
    expect(store.comparisons.size).toBe(
      ROMS.find((rom) => rom.file === "bertone.bin")!.total
    );
    expect(store.comparisons.get(address)?.dataCount).toBe(2);
    expect(store.openedMaps[0]).toBe(item.map);
    expect(
      store.loadReference({ name: "bad", buffer: new ArrayBuffer(32768) })
    ).toBe(false);
    expect(store.comparisons.get(address)?.source.values[0]).toBe(12.75);
    store.copyTable(address);
    expect(store.comparisons.get(address)?.changes).toEqual([]);
    expect(store.changes.map((c) => c.address)).toEqual([address + 7]);
    expect(item.map.values[0]).toBe(12.75);
    const exported = new Uint8Array(store.exportRom());
    expect(getChecksum(exported)).toBe(calcChecksum8Bit(exported));
    store.undo();
    expect(item.map.values[0]).toBe(13.5);
    store.redo();
    expect(store.comparisons.get(address)?.changes).toEqual([]);
    store.clearReference();
    expect(store.comparisons.size).toBe(0);
    expect(store.changes).toHaveLength(1);
    store.undo();
    store.undo();
    expect(store.changes).toHaveLength(0);
  });

  it("requires explicit axes when grids differ, and undoes all bytes together", () => {
    const store = useMainStore();
    store.loadFile(file());
    const other = file();
    const bytes = new Uint8Array(other.buffer);
    bytes[0x572e]++;
    bytes[address]++;
    store.loadReference(other);
    expect(store.comparisons.get(address)?.axesDiffer).toBe(true);
    expect(() => store.copyTable(address)).toThrow(/breakpoints/);
    expect(store.changes).toHaveLength(0);
    store.copyTable(address, true);
    expect(store.comparisons.get(0x572e)?.changes).toHaveLength(0);
    expect(store.changes).toHaveLength(2);
    store.undo();
    expect(store.changes).toHaveLength(0);
    expect(store.comparisons.get(0x572e)?.dataCount).toBe(1);
  });

  it("does not guess among coding branches or match unrelated maps at the same offset", () => {
    const store = useMainStore();
    store.loadFile(file());
    store.loadReference(file(ROMS[0].file));
    expect(store.comparisons.has(address)).toBe(false);
    expect(() => store.copyTable(address)).toThrow();
    store.selectReference(address, address);
    expect(store.comparisons.has(address)).toBe(false);
    store.selectReference(address, 0x52c2);
    expect(store.comparisons.get(address)?.source.values[0]).toBe(12);
    store.copyTable(address, true);
    expect(store.comparisons.get(address)?.changes).toHaveLength(0);
    expect(
      store.changes.every(
        (c) => c.address < address + 84 && c.address >= 0x572e
      )
    ).toBe(true);
    store.loadFile(file());
    expect(store.reference).toBeNull();
  });

  it("rejects a different ignition zero even with the same name and dimensions", () => {
    const store = useMainStore();
    store.loadFile(file());
    store.loadReference(file());
    const other = store.comparisons.get(address)!.source;
    other.relabel(other.name, other.category, CIgnitionBTDC45);
    expect(
      matchTables(store.maps, [other], true).get(address)?.candidates
    ).toHaveLength(0);
  });

  it("accepts resolved tables with different dimensions for plots and blocks copying by index", () => {
    const store = useMainStore();
    store.loadFile(file());
    store.loadReference(file("m42b18_070.bin"));
    store.selectReference(0x4891, 0x4be6);
    const match = store.comparisons.get(0x4891);
    expect(match?.source.xAxis.count).toBe(6);
    expect(match?.sameShape).toBe(false);
    expect(match?.different).toBe(true);
    expect(() => store.copyTable(0x4891, true)).toThrow(/dimensions/);
    expect(store.changes).toHaveLength(0);
  });

  it("rejects a partial AFM transfer that breaks the combined curve without clearing redo", () => {
    const store = useMainStore();
    store.loadFile(file());
    store.applyEdit({
      dataAddress: address,
      index: 0,
      value: 48,
      format: "raw",
    });
    store.undo();
    store.loadReference(file("m43b18_661.bin"));
    const scale = store.maps.find((map) => map.name === "AFM Scale Factor")!;
    expect(store.comparisons.get(scale.dataAddress)?.dataCount).toBe(8);
    expect(() => store.copyTable(scale.dataAddress)).toThrow(/AFM curve/);
    expect(store.changes).toHaveLength(0);
    expect(store.canRedo).toBe(true);
    expect(store.canUndo).toBe(false);
  });
});
