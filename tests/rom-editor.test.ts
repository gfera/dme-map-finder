import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { analyze, readRom, ROMS } from "./rom";
import { useMainStore } from "../src/store";
import {
  previewEdit,
  exportEditedRom,
  validateEditedRom,
} from "../src/utils/rom-editor";
import {
  calcChecksum8Bit,
  checksumLocation,
  getChecksum,
  getMapTablesAddress,
} from "../src/utils/map-base";

const load = (file = "bertone.bin") => {
  const store = useMainStore();
  const { buffer } = readRom(file);
  store.loadFile({ name: file, buffer: buffer.slice().buffer });
  return store;
};
beforeEach(() => setActivePinia(createPinia()));

describe("ROM editing", () => {
  it("quantizes converted cells, preserves tab identity, and supports undo/redo/reset", () => {
    const store = load();
    const item = store.mapGroups
      .flatMap((g) => g.items)
      .find((i) => i.map.dataAddress === 0x5743)!;
    store.toggleMap(item);
    const original = store.loadedBin!.buffer8Bit.slice();
    const request = {
      dataAddress: 0x5743,
      index: 0,
      value: 13.4,
      format: "converted" as const,
    };
    expect(store.previewEdit(request).storedValue).toBe(13.5);
    store.applyEdit(request);
    expect(store.openedMaps[0]).toBe(item.map);
    expect(item.map.values[0]).toBe(13.5);
    expect(store.changes).toEqual([{ address: 0x5743, before: 47, after: 48 }]);
    expect(store.loadedBin!.buffer8Bit).toEqual(original);
    store.undo();
    expect(item.map.values[0]).toBe(12.75);
    expect(store.changes).toHaveLength(0);
    store.redo();
    expect(item.map.values[0]).toBe(13.5);
    store.resetEdits();
    expect(store.canUndo).toBe(false);
    expect(store.canRedo).toBe(false);
    expect(store.changes).toHaveLength(0);
    store.toggleMap(item);
    expect(store.openedMaps).toHaveLength(0);
  });

  it("edits one breakpoint through two deltas and synchronizes the parent and axis map", () => {
    const store = load();
    const map = store.maps.find((m) => m.dataAddress === 0x5743)!;
    const points = [...map.xAxis.values];
    const request = {
      dataAddress: map.dataAddress,
      axis: "x" as const,
      index: 1,
      value: 1040,
      format: "converted" as const,
    };
    expect(store.previewEdit(request).changes.map((c) => c.address)).toEqual([
      0x572e, 0x572f,
    ]);
    store.applyEdit(request);
    expect(map.xAxis.values).toEqual(
      points.map((p, i) => (i === 1 ? 1040 : p))
    );
    expect(store.maps.find((m) => m.dataAddress === 0x572e)!.values).toEqual(
      map.xAxis.values
    );
    expect(() => store.applyEdit({ ...request, value: 6000 })).toThrow(
      /ascending/
    );
    store.undo();
    expect(map.xAxis.values).toEqual(points);
  });

  it("edits axis tables as breakpoints, not as ordinary cell conversions", () => {
    const store = load();
    store.applyEdit({
      dataAddress: 0x572e,
      index: 1,
      value: 1040,
      format: "converted",
    });
    expect(
      store.maps.find((m) => m.dataAddress === 0x5743)!.xAxis.values[1]
    ).toBe(1040);
  });

  it("rejects invalid raw bytes, unknown physical units, invalid axis sums and unaddressable cells", () => {
    const store = load();
    const request = {
      dataAddress: 0x5743,
      index: 0,
      value: -1,
      format: "raw" as const,
    };
    for (const value of [-1, 256, 1.5, NaN, Infinity])
      expect(() => store.applyEdit({ ...request, value })).toThrow();
    expect(() => store.applyEdit({ ...request, index: 84, value: 1 })).toThrow(
      /index/
    );
    expect(() =>
      store.applyEdit({ ...request, dataAddress: 0, value: 1 })
    ).toThrow(/Select/);
    expect(() =>
      store.applyEdit({ ...request, axis: "x", value: 255 })
    ).toThrow(/delta sum/);
    const unknown = store.maps.find(
      (m) => m.converter.name === "Unknown" && !m.isAxis
    )!;
    expect(() =>
      store.applyEdit({
        ...request,
        dataAddress: unknown.dataAddress,
        value: 10,
        format: "converted",
      })
    ).toThrow(/unknown/);
    expect(store.changes).toHaveLength(0);
  });

  it("preserves edits after a failed load and clears redo on a new edit", () => {
    const store = load();
    const request = {
      dataAddress: 0x5743,
      index: 0,
      value: 48,
      format: "raw" as const,
    };
    store.applyEdit(request);
    expect(
      store.loadFile({ name: "bad.bin", buffer: new ArrayBuffer(100) })
    ).toBe(false);
    expect(store.changes).toHaveLength(1);
    store.undo();
    store.applyEdit({ ...request, value: 49 });
    expect(store.canRedo).toBe(false);
    const { buffer } = readRom(ROMS[0].file);
    store.loadFile({ name: "second.bin", buffer: buffer.slice().buffer });
    expect(store.changes).toHaveLength(0);
    expect(store.canUndo).toBe(false);
  });

  it.each(ROMS)(
    "exports $file with only a payload change plus checksum bytes",
    ({ file }) => {
      const { buffer, all } = analyze(file);
      const original = buffer.slice();
      const map = all.find((m) => !m.isAxis && m.structureEvidence)!;
      const edit = previewEdit(buffer, map, {
        dataAddress: map.dataAddress,
        index: 0,
        value: (map.rawValues[0] + 1) % 256,
        format: "raw",
      });
      const candidate = buffer.slice();
      edit.changes.forEach((c) => {
        candidate[c.address] = c.after;
      });
      const result = new Uint8Array(exportEditedRom(buffer, candidate, all));
      expect(getChecksum(result)).toBe(calcChecksum8Bit(result));
      expect(result.length).toBe(buffer.length);
      expect(buffer).toEqual(original);
      const checksumAt = checksumLocation(result);
      const allowed = new Set([map.dataAddress, checksumAt, checksumAt + 1]);
      result.forEach((v, i) => {
        if (!allowed.has(i)) expect(v).toBe(original[i]);
      });
      expect(getMapTablesAddress(result)).toEqual(
        getMapTablesAddress(original)
      );
    }
  );

  it("rejects writes to firmware/header bytes and invalid AFM or limiter data", () => {
    const { buffer, all, afm, revLimiters } = analyze("bertone.bin");
    const candidate = buffer.slice();
    candidate[0x2124] ^= 1;
    expect(() => validateEditedRom(buffer, candidate, all)).toThrow(
      /outside calibration/
    );
    for (const map of [afm[0], revLimiters[0]]) {
      const broken = buffer.slice();
      broken[map.dataAddress] = 0;
      expect(() => validateEditedRom(buffer, broken, all)).toThrow(
        map === afm[0] ? /AFM curve/ : /RPM threshold/
      );
    }
  });

  it("rejects terminal data that would be reinterpreted as another axis", () => {
    const { buffer, all } = analyze("m42b18_070.bin");
    const candidate = buffer.slice();
    candidate.set([0x38, 2, 1, 1], 0x5e69);
    expect(getMapTablesAddress(candidate)).toEqual(getMapTablesAddress(buffer));
    expect(() => validateEditedRom(buffer, candidate, all)).toThrow(
      /inferred dimensions/
    );
  });

  it("rejects a raw fuel byte whose conversion divides by zero", () => {
    const store = load();
    const map = store.maps.find(
      (m) => m.converter.name === "AFR" && !m.isAxis
    )!;
    expect(() =>
      store.applyEdit({
        dataAddress: map.dataAddress,
        index: 0,
        value: 0,
        format: "raw",
      })
    ).toThrow(/finite converted/);
  });

  it("converts RPM thresholds with their stored exponent", () => {
    const store = load();
    const map = store.maps.find((m) => m.converter.name === "Rev Limiter")!;
    const request = {
      dataAddress: map.dataAddress,
      index: 0,
      value: 6300,
      format: "converted" as const,
    };
    expect(store.previewEdit(request).storedValue).toBe(6292);
    store.applyEdit(request);
    expect(map.values[0]).toBe(6292);
  });
});
