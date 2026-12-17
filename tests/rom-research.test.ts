import { describe, expect, it } from "vitest";
import {
  periodReaders,
  researchPeriodBanks,
  resolveSelectors,
  temperatureMapFamilies,
} from "../scripts/lib/rom-research";
import { analyze, readRom, ROMS } from "./rom";

describe("static ROM research (not automatic semantic classification)", () => {
  it.each(ROMS)(
    "finds the reader and two candidate banks in $file",
    ({ file, revLimiter }) => {
      const results = researchPeriodBanks(readRom(file).buffer);
      expect(results).toHaveLength(1);
      expect(results[0].banks).toHaveLength(2);
      expect(results[0].restartThresholdConfirmed).toBe(false);
      expect(results[0].banks.map((bank) => bank?.primaryRpm)).toEqual([
        revLimiter ?? 6209,
        revLimiter ?? 6209,
      ]);
    }
  );

  it("distinguishes alternate thresholds from unproven restart hysteresis", () => {
    const result = researchPeriodBanks(readRom("m43b18_661.bin").buffer)[0];
    expect(result.reader).toEqual({
      address: 0x32c4,
      mantissaOffset: 0x32,
      alternateOffset: 0x33,
      exponentOffset: 0x34,
      stateBit: 0x4b,
    });
    expect(
      result.banks.map((bank) => [
        bank?.address,
        bank?.alternateAddress,
        bank?.alternateRpm,
      ])
    ).toEqual([
      [0x42a6, 0x42a7, 5787],
      [0x42e7, 0x42e8, 5419],
    ]);
  });

  it("does not produce bank evidence from data signatures alone", () => {
    const { buffer } = readRom("bertone.bin");
    buffer.fill(255, 0x2eb9, 0x2ec7);
    expect(researchPeriodBanks(buffer)).toEqual([]);
    expect(researchPeriodBanks(new Uint8Array(0x8000))).toEqual([]);
    expect(
      periodReaders(Uint8Array.from([0x74, 0x32, 0x93, 0xb5, 0x3e]))
    ).toEqual([]);
  });

  it("requires both bank loaders, complete records and plausible periods", () => {
    for (const [at, value] of [
      [0x7b73, 0],
      [0x42d5, 0],
      [0x42ce, 0],
    ]) {
      const { buffer } = readRom("bertone.bin");
      buffer[at] = value;
      expect(researchPeriodBanks(buffer)).toEqual([]);
    }
  });

  it("resolves selector indirection and dimensionality, not sorted map indices", () => {
    const { buffer } = readRom("bertone.bin");
    const slots = resolveSelectors(buffer, 0x4632, 0x40ac, 17);
    expect(slots[9]).toMatchObject({
      slot: 9,
      selector: 0x15,
      pointerAddress: 0x4646,
      address: 0x4bca,
      dataAddress: 0x4bd5,
      dimensions: [3, 4],
    });
    expect(slots[10]).toMatchObject({ address: 0x4be1, dimensions: [12, 7] });
    expect(slots[11]).toMatchObject({ address: 0x4c4c, dimensions: [16, 1] });
    expect(slots[14]).toMatchObject({ name: "Ignition Dwell" });
  });

  it("handles disabled selectors without inventing a map", () => {
    const { buffer } = readRom("bertone.bin");
    buffer[0x40ac] = 255;
    expect(resolveSelectors(buffer, 0x4632, 0x40ac, 1)[0]).toMatchObject({
      disabled: true,
    });
  });

  it("rejects invalid selector inputs and contradictory dimensionality", () => {
    const { buffer } = readRom("bertone.bin");
    for (const [pointer, selector, count] of [
      [0x4633, 0x40ac, 1],
      [0, 0x40ac, 1],
      [0x4632, -1, 1],
      [0x4632, 0x7fff, 2],
      [0x4632, 0x40ac, 0],
      [0x4632, 0x40ac, NaN],
    ])
      expect(() =>
        resolveSelectors(buffer, pointer, selector, count)
      ).toThrow();
    buffer[0x40ac] = 3; // slot 0 is a curve; bit 0 falsely claims a surface.
    expect(() => resolveSelectors(buffer, 0x4632, 0x40ac, 1)).toThrow(
      /dimensionality/
    );
    buffer[0x40ac] = 254;
    expect(() => resolveSelectors(buffer, 0x4632, 0x40ac, 1)).toThrow(
      /exceeds/
    );
  });

  it("groups exact duplicate temperature tables without deleting them", () => {
    const rom = analyze("bertone.bin");
    const families = temperatureMapFamilies(rom.maps, rom.buffer);
    expect(
      families.find((map) => map.address === 0x4bca)?.identicalTables
    ).toEqual([0x4d98]);
    expect(
      families.find((map) => map.address === 0x4d98)?.identicalTables
    ).toEqual([0x4bca]);
    expect(rom.all).toHaveLength(214);
  });
});
