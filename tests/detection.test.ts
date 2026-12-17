import { describe, expect, it } from "vitest";
import { EcuMap, MapCategories } from "../src/models/map";
import { findAFMBlocks, findAFMMaps } from "../src/utils/afm";
import {
  extractMaps,
  findPointerTable,
  findPointerTables,
  getMapTablesAddress,
} from "../src/utils/map-base";
import { findRevLimiter } from "../src/utils/rev-limiter";
import { readRom, ROMS } from "./rom";

const pointerSetup = (address: number) => [
  0x75,
  0x73,
  address >> 8,
  0x75,
  0x74,
  address & 255,
  0x75,
  0x75,
  0x40,
  0x75,
  0x76,
  0,
  0x22,
];
const addressHelper = (address: number) => [
  0x90,
  address >> 8,
  address & 255,
  0x22,
];

const oneDimensional = (values: number[], descriptor = 0x3b) => [
  descriptor,
  values.length,
  ...values.map(() => 4),
  ...values,
];

describe("map boundaries and classification", () => {
  it.each([5, 7, 8, NaN, -1])("rejects a contradictory span (%s)", (span) => {
    expect(EcuMap.detect(0, oneDimensional([80, 90]), span).isValid).toBe(
      false
    );
  });

  it("rejects incomplete axes and data, even with a matching claimed size", () => {
    const bytes = oneDimensional([80, 90]);
    for (let length = 0; length < bytes.length; length++) {
      expect(EcuMap.detect(0, bytes.slice(0, length), 6).isValid).toBe(false);
      expect(EcuMap.detect(0, bytes.slice(0, length), Infinity).isValid).toBe(
        false
      );
    }
    expect(EcuMap.detect(-1, bytes, 6).isValid).toBe(false);
  });

  it("rejects axes outside their encoded range but permits repeated breakpoints", () => {
    expect(EcuMap.detect(0, [0x3b, 2, 200, 100, 80, 90], 6).isValid).toBe(
      false
    );
    expect(EcuMap.detect(0, [0x3b, 2, 0, 0, 80, 90], 6).isValid).toBe(false);
    expect(EcuMap.detect(0, [0x3b, 2, 0, 100, 80, 90], 6).isValid).toBe(true);
  });

  it("validates the second axis and complete 2D payload", () => {
    const bytes = [0x3b, 2, 10, 100, 0x40, 2, 10, 100, 40, 50, 60, 70];
    expect(EcuMap.detect(0, bytes, 12).isValid).toBe(true);
    expect(EcuMap.detect(0, bytes.slice(0, -1), 12).isValid).toBe(false);
    bytes[6] = 200;
    expect(EcuMap.detect(0, bytes, 12).isValid).toBe(false);
  });

  it("preserves unknown descriptors only when their structure fits exactly", () => {
    const bytes = oneDimensional([80, 90], 0x9d);
    const map = EcuMap.detect(0, bytes, 6);
    expect(map.isValid).toBe(true);
    expect(map.structureEvidence).toBe("exact-span");
    expect(EcuMap.detect(0, bytes, Infinity).isValid).toBe(false);
    expect(
      EcuMap.detect(0, oneDimensional([80, 90]), Infinity).structureEvidence
    ).toBe("terminal-descriptors");
  });

  it("keeps overlapping ignition/fuel interpretations raw and unknown", () => {
    const bytes = oneDimensional(Array(16).fill(90));
    const map = EcuMap.detect(0, bytes, bytes.length);
    expect(map.classificationAmbiguous).toBe(true);
    expect(map.category).toBe(MapCategories.Unknown);
    expect(map.values).toEqual(map.rawValues);
    expect(map.converter.xdfconverter).toBe("X");
    expect(map.name).toBe("16x1 RPM");
  });

  it("does not classify a coolant surface as an idle-speed curve", () => {
    const bytes = [0x38, 4, 10, 10, 10, 100, 0x37, 2, 10, 100];
    bytes.push(...Array(8).fill(120));
    const map = EcuMap.detect(0, bytes, bytes.length);
    expect(map.isValid).toBe(true);
    expect(map.category).toBe(MapCategories.Unknown);
    expect(map.name).toBe("4x2 CTS vs IAT");
  });

  it("keeps ambiguous RPM/IAT values raw instead of asserting AFR", () => {
    const bytes = [0x3b, 2, 10, 100, 0x37, 2, 10, 100, 90, 90, 90, 90];
    const map = EcuMap.detect(0, bytes, bytes.length);
    expect(map.isValid).toBe(true);
    expect(map.classificationAmbiguous).toBe(true);
    expect(map.category).toBe(MapCategories.Unknown);
    expect(map.values).toEqual(map.rawValues);
    expect(map.converter.xdfconverter).toBe("X");
  });

  it.each([0x38, 0x9d])(
    "does not call a non-RPM axis WOT (%i)",
    (descriptor) => {
      const bytes = oneDimensional(Array(16).fill(50), descriptor);
      const map = EcuMap.detect(0, bytes, bytes.length);
      expect(map.category).toBe(MapCategories.Unknown);
      expect(map.name).not.toContain("WOT");
    }
  );

  it.each([
    [50, MapCategories.Ignition],
    [128, MapCategories.Injection],
  ])("retains an exclusive range interpretation (%i)", (value, category) => {
    const bytes = oneDimensional(Array(16).fill(value));
    const map = EcuMap.detect(0, bytes, bytes.length);
    expect(map.category).toBe(category);
    expect(map.classificationAmbiguous).toBe(false);
  });
});

describe("firmware-referenced pointer tables", () => {
  it("rejects an instruction signature embedded in the proposed map data", () => {
    const bytes = new Uint8Array(0x8000).fill(255);
    bytes.set([2, 0, 2, 0x22, 255, 255], 0x100);
    bytes.set(oneDimensional(Array(16).fill(80)), 0x200);
    bytes.set(oneDimensional([80, 90]), 0x222);
    bytes.set(pointerSetup(0x100), 0x212);
    expect(getMapTablesAddress(bytes)).toEqual([]);
    bytes.set(pointerSetup(0x100), 0x300);
    expect(getMapTablesAddress(bytes)).toEqual([0x200, 0x222]);
  });
  it("rejects an address-looking word at the former fixed search location", () => {
    const bytes = new Uint8Array(0x8000).fill(255);
    bytes.set([0x48, 0], 0x45d0);
    expect(getMapTablesAddress(bytes)).toEqual([]);
  });

  it.each(ROMS)(
    "validates the firmware reference in $file",
    ({ file, pointerTable, pointers }) => {
      const { buffer } = readRom(file);
      const tables = findPointerTables(buffer);
      expect(tables).toHaveLength(1);
      expect(tables[0].references).toHaveLength(1);
      expect(tables[0].addresses).toHaveLength(pointers);
      const reference = tables[0].references[0];
      expect(Array.from(buffer.slice(reference, reference + 13))).toEqual(
        pointerSetup(pointerTable[0])
      );
    }
  );

  it.each([0x2000, 0x2001, 0x9001])(
    "follows a relocated table at %i",
    (destination) => {
      const { buffer } = readRom("bertone.bin");
      const original = findPointerTables(buffer)[0];
      const bytes = new Uint8Array(0x10000).fill(255);
      bytes.set(buffer);
      bytes.set(buffer.slice(original.start, original.end + 2), destination);
      bytes.fill(255, original.start, original.end + 2);
      bytes.set(pointerSetup(destination), original.references[0]);
      // Keep maps after the table when moving to the upper bank.
      if (destination > original.addresses[0]) {
        const shift = 0x6000;
        bytes.set(
          buffer.slice(original.addresses[0], 0x6000),
          original.addresses[0] + shift
        );
        for (
          let at = destination;
          at < destination + original.end - original.start;
          at += 2
        ) {
          const target = ((bytes[at] << 8) | bytes[at + 1]) + shift;
          bytes[at] = target >> 8;
          bytes[at + 1] = target & 255;
        }
        expect(getMapTablesAddress(bytes)).toEqual(
          original.addresses.map((a) => a + shift)
        );
      } else expect(getMapTablesAddress(bytes)).toEqual(original.addresses);
      expect(findPointerTable(bytes)).toEqual({
        start: destination,
        end: destination + original.end - original.start,
      });
    }
  );

  it("rejects a referenced table with a broken target instead of rescuing its descriptor", () => {
    const { buffer } = readRom("bertone.bin");
    const table = findPointerTables(buffer)[0];
    buffer[table.addresses[20] + 1] = 32;
    expect(getMapTablesAddress(buffer)).toEqual([]);
    // Direct extraction also refuses the corrupt map, rather than crossing its boundary.
    expect(
      extractMaps(Array.from(buffer), table.addresses).some(
        (m) => m.address === table.addresses[20]
      )
    ).toBe(false);
  });

  it("does not bridge a gap or accept an unterminated table", () => {
    const { buffer } = readRom("bertone.bin");
    const table = findPointerTables(buffer)[0];
    buffer.set([0, 0], table.start + 20);
    expect(getMapTablesAddress(buffer)).toEqual([]);
  });

  it("deduplicates references but refuses two different valid tables", () => {
    const { buffer } = readRom("bertone.bin");
    const table = findPointerTables(buffer)[0];
    buffer.set(pointerSetup(table.start), 0x100);
    expect(findPointerTables(buffer)[0].references).toHaveLength(2);
    buffer.set(buffer.slice(table.start, table.end + 2), 0x2000);
    buffer.set(pointerSetup(0x2000), 0x100);
    expect(findPointerTables(buffer)).toHaveLength(2);
    expect(getMapTablesAddress(buffer)).toEqual([]);
    expect(findPointerTable(buffer)).toEqual({ start: 0, end: 0 });
  });

  it("rejects deterministic random inputs of both supported sizes", () => {
    let seed = 42;
    for (const size of [0x8000, 0x10000]) {
      const bytes = Uint8Array.from({ length: size }, () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 24;
      });
      expect(getMapTablesAddress(bytes)).toEqual([]);
      expect(findAFMMaps(bytes)).toEqual([]);
      expect(findRevLimiter(bytes)).toEqual([]);
    }
  });
});

describe("AFM reference and curve validation", () => {
  it.each(ROMS)("retains the complete AFM block in $file", ({ file }) => {
    const { buffer } = readRom(file);
    const blocks = findAFMBlocks(buffer);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].references).toHaveLength(1);
    expect(findAFMMaps(buffer).map((m) => m.rawValues.length)).toEqual([
      8, 8, 32,
    ]);
  });

  it.each([0, 1, 12, 100])("ignores an earlier signature at %i", (address) => {
    const { buffer } = readRom("bertone.bin");
    buffer.set([0, 1, 2], address);
    expect(findAFMMaps(buffer).map((m) => m.address)).toEqual([
      0x4720, 0x4728, 0x4730,
    ]);
  });

  it("follows a relocated block even without the old 00 01 02 signature", () => {
    const { buffer } = readRom("bertone.bin");
    const block = findAFMBlocks(buffer)[0];
    buffer.set(buffer.slice(block.address, block.address + 48), 0x2000);
    buffer.fill(255, block.address, block.address + 48);
    // Scaling every exponent equally preserves the curve, but changes the signature.
    for (let i = 0x2008; i < 0x2010; i++) buffer[i]++;
    buffer.set(addressHelper(0x2000), block.references[0]);
    expect(findAFMMaps(buffer).map((m) => m.address)).toEqual([
      0x2000, 0x2008, 0x2010,
    ]);
  });

  it("requires both a reference and a plausible full curve", () => {
    const { buffer } = readRom("bertone.bin");
    const block = findAFMBlocks(buffer)[0];
    buffer.fill(255, block.references[0], block.references[0] + 4);
    expect(findAFMMaps(buffer)).toEqual([]);
    buffer.set(addressHelper(block.address), block.references[0]);
    buffer[block.address + 20] = 0;
    expect(findAFMMaps(buffer)).toEqual([]);
  });

  it("rejects a discontinuity between otherwise increasing segments", () => {
    const { buffer } = readRom("bertone.bin");
    buffer[0x4720 + 9] += 2;
    expect(findAFMMaps(buffer)).toEqual([]);
  });

  it("rejects referenced truncated blocks and competing valid blocks", () => {
    const bytes = new Uint8Array(64).fill(255);
    bytes.set(addressHelper(32), 0);
    expect(findAFMMaps(bytes)).toEqual([]);
    const { buffer } = readRom("bertone.bin");
    buffer.set(buffer.slice(0x4720, 0x4750), 0x2000);
    buffer.set(addressHelper(0x2000), 0x100);
    expect(findAFMBlocks(buffer)).toHaveLength(2);
    expect(findAFMMaps(buffer)).toEqual([]);
  });
});

describe("limiter candidates", () => {
  it("searches past invalid early hits and numbers only accepted records", () => {
    const { buffer } = readRom("bertone.bin");
    buffer.set([255, 255, 2, 1, 1, 0, 0, 0, 3], 100);
    buffer.set([255, 255, 2, 1, 1, 0, 0, 0, 3], 200);
    const maps = findRevLimiter(buffer);
    expect(maps.map((m) => m.name)).toEqual(["Rev Limiter 1", "Rev Limiter 2"]);
    expect(maps.map((m) => m.values[0])).toEqual([6209, 6209]);
  });

  it("refuses extra plausible records instead of returning the first two", () => {
    const { buffer } = readRom("bertone.bin");
    buffer.set([255, 255, 2, 1, 1, 68, 80, 151, 3], 100);
    expect(findRevLimiter(buffer)).toEqual([]);
  });

  it("does not infer the 64K layout even when its wrong offsets yield plausible RPM", () => {
    const { buffer } = readRom("m43b18_661.bin");
    for (const hit of [17052, 17117]) buffer.set([151, 3], hit + 7);
    expect(findRevLimiter(buffer)).toEqual([]);
  });

  it("ignores truncated pattern records at the end of a 32K ROM", () => {
    const { buffer } = readRom("bertone.bin");
    buffer.set([255, 255, 2, 1, 1], buffer.length - 5);
    expect(findRevLimiter(buffer)).toHaveLength(2);
  });
});
