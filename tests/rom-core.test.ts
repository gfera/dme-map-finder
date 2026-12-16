import { describe, expect, it } from "vitest";
import {
  calcChecksum8Bit,
  findPartNumber,
  findPointerTable,
  getChecksum,
  getMapTablesAddress,
} from "../src/utils/map-base";
import { analyze, readRom, ROMS } from "./rom";

describe.each(ROMS)("$file", (rom) => {
  const { buffer, bytes, addresses, maps, revLimiters, all } = analyze(
    rom.file
  );

  it("reads the part number", () => {
    expect(findPartNumber(buffer)).toBe(rom.partNumber);
  });

  it("stores the checksum it calculates", () => {
    expect(getChecksum(buffer)).toBe(rom.checksum);
    expect(calcChecksum8Bit(buffer)).toBe(rom.checksum);
  });

  it("finds the pointer table", () => {
    const { start, end } = findPointerTable(bytes);
    expect([start, end]).toEqual(rom.pointerTable);
    expect(addresses).toHaveLength(rom.pointers);
  });

  it("turns every pointer into a map", () => {
    const base = maps.filter((m) => !m.isAxis);
    expect(base.map((m) => m.address)).toEqual(addresses);
    expect(maps.length - base.length).toBe(rom.axisMaps);
    expect(all).toHaveLength(rom.total);
  });

  it("finds the rev limiters", () => {
    expect(revLimiters.map((m) => m.values[0])).toEqual(
      rom.revLimiter ? [rom.revLimiter, rom.revLimiter] : []
    );
    for (const limiter of revLimiters) {
      expect(limiter.dataAddress).toBeGreaterThan(0);
      expect(bytes[limiter.dataAddress]).toBe(limiter.rawValues[0]);
    }
  });
});

describe("what is not a ROM", () => {
  it.each([0, 1024, 0x8000, 0x10000])(
    "finds nothing in %i empty bytes",
    (size) => {
      const empty = new Uint8Array(size).fill(0xff);
      expect(getMapTablesAddress(empty)).toEqual([]);
      expect(findPartNumber(empty)).toBe("");
    }
  );

  it("does not read a part number out of the data", () => {
    const { buffer } = readRom("bertone.bin");
    const copy = buffer.slice();
    copy.fill(0, 0x1f02, 0x1f0c); // erase it
    expect(findPartNumber(copy)).toBe("");
  });
});
