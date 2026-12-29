import { describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMainStore } from "../src/store";
import { readRom, ROMS } from "./rom";
import {
  transmissionCoding,
  transmissionRows,
  codingText,
} from "../src/utils/transmission";
import { validateEditedRom } from "../src/utils/rom-editor";
import { idleCondition } from "../src/utils/map-roles";
import { getChecksum, calcChecksum8Bit } from "../src/utils/map-base";

describe("Transmission coding", () => {
  it.each(ROMS)(
    "round trips only the three active variant bytes in $file",
    ({ file }) => {
      setActivePinia(createPinia());
      const store = useMainStore();
      const original = readRom(file).buffer.slice();
      store.loadFile({ name: file, buffer: original.buffer });
      const coding = store.coding!;
      expect(coding).toBeTruthy();
      const at = coding.recordAddress;
      store.switchTransmission();
      expect(store.changes.map((c) => c.address)).toEqual([at, at + 1, at + 2]);
      const copy = new Uint8Array(store.exportRom());
      expect(transmissionCoding(copy)?.variant).toBe(coding.variant ^ 2);
      expect(getChecksum(copy)).toBe(calcChecksum8Bit(copy));
      expect(getChecksum(copy)).toBe(getChecksum(original));
      expect(store.loadedBin!.buffer8Bit).toEqual(original);
      store.undo();
      expect(store.changes).toEqual([]);
      expect(store.coding).toEqual(coding);
      store.redo();
      expect(store.coding?.variant).toBe(coding.variant ^ 2);
      store.resetEdits();
      expect(store.coding).toEqual(coding);
    },
    20000
  );

  it("pairs alternative selectors and retains open tables and edits", () => {
    setActivePinia(createPinia());
    const store = useMainStore();
    store.loadFile({
      name: "bertone.bin",
      buffer: readRom("bertone.bin").buffer.slice().buffer,
    });
    store.prepareComparison();
    const rows = transmissionRows(store.maps, store.comparison!);
    expect(rows).toHaveLength(7);
    expect(rows.every((r) => r.manual && r.automatic)).toBe(true);
    expect(store.maps.filter(idleCondition).map((m) => m.address)).toEqual([
      0x4f93, 0x4f9d, 0x4fa7,
    ]);
    const item = store.mapGroups
      .flatMap((g) => g.items)
      .find((i) => i.map.address === 0x49d3 && !i.map.isAxis)!;
    store.toggleMap(item);
    store.applyEdit({
      dataAddress: 0x5743,
      index: 0,
      format: "raw",
      value: 100,
    });
    store.switchTransmission();
    expect(codingText(store.coding!)).toBe("C21E");
    expect(store.openedMaps[0]).toBe(item.map);
    expect(item.map.usage?.selection.status).toBe("inactive-variant");
    expect(new Uint8Array(store.exportRom())[0x5743]).toBe(100);
    store.undo();
    expect(item.map.usage?.selection.status).toBe("active");
    expect(store.changes).toHaveLength(1);
  }, 20000);

  it("rejects partial writes, unrelated bits and inconsistent copies", () => {
    const original = readRom("bertone.bin").buffer.slice();
    const candidate = original.slice();
    candidate[0x1f54] ^= 2;
    expect(transmissionCoding(candidate)).toBeNull();
    expect(() => validateEditedRom(original, candidate, [])).toThrow();
    candidate.fill(0xc4, 0x1f54, 0x1f57);
    expect(() => validateEditedRom(original, candidate, [])).toThrow();
  });
});
