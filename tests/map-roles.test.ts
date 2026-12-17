import { describe, expect, it } from "vitest";
import { analyze, readRom, ROMS } from "./rom";
import { attachMapUsage } from "../src/utils/map-usage";
import { extractMaps, findPointerTables } from "../src/utils/map-base";
import { ignitionConverter, roleAt } from "../src/utils/map-roles";
import { getMapInfo } from "../src/utils/map-info";
import { buildXdf } from "../src/utils/xdf";

const mapAt = (file: string) => {
  const { maps } = analyze(file);
  return (address: number) =>
    maps.find((map) => map.address === address && !map.isAxis)!;
};
const M318I = "318i_175_soft1267356378.bin";

describe("map roles", () => {
  // The same consumer in five programs, at unrelated addresses.
  it.each([
    [M318I, 0x50d4, 0x3713],
    ["bertone.bin", 0x4ca9, 0x358d],
    ["m42b18_070.bin", 0x50b2, 0x368e],
    ["m43b18_982.bin", 0x5097, 0x3698],
    ["m43b18_661.bin", 0x519b, 0x3950],
  ])("recognizes the dwell map of %s", (file, address, call) => {
    const { buffer } = readRom(file);
    expect(roleAt(buffer, call)?.name).toBe("Ignition Dwell");
    const map = mapAt(file)(address);
    expect(map.name).toBe("Ignition Dwell");
    expect(Math.min(...map.values)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...map.values)).toBeLessThanOrEqual(168);
  });

  it.each(ROMS)("gives $file a role for most of the maps it reads", (rom) => {
    const maps = analyze(rom.file).maps.filter((map) => !map.isAxis);
    const called = maps.filter((map) => map.usage?.selection.called);
    const named = called.filter((map) => map.interpretation);
    expect(named.length / called.length).toBeGreaterThan(0.5);
    for (const map of named) expect(getMapInfo(map).activation).not.toBe("");
  });

  it("corrects maps that the value ranges misread", () => {
    const m982 = mapAt("m43b18_982.bin");
    expect(m982(0x5dc8).name).toBe("Advance Low (BTDC)"); // was Fuel Low
    expect(m982(0x51e3).name).toBe("Temperature retard weight WOT"); // was Fuel WOT
    expect(mapAt(M318I)(0x5248).name).toBe("Temperature retard weight WOT");
    const m661 = mapAt("m43b18_661.bin");
    expect(m661(0x6058).name).toBe("Advance Low (BTDC)"); // was unknown
    expect(m661(0x5f56).name).toBe("Advance Low Hot Intake (BTDC)");
    expect(m661(0x4ffb).name).toBe("Advance Fallback (BTDC)");
  });

  it("keeps axis tables named after their map", () => {
    const { maps } = analyze("m43b18_982.bin");
    expect(
      maps.filter((map) => map.isAxis && map.address === 0x5dc8)
    ).toMatchObject([
      { name: "[AXIS] Advance Low (BTDC) - RPM" },
      { name: "[AXIS] Advance Low (BTDC) - Load" },
    ]);
  });

  it("does not name a map when the code that reads it is not recognized", () => {
    const { buffer } = readRom("bertone.bin");
    buffer[0x3590] ^= 0xff; // instruction after the dwell lookup
    const table = findPointerTables(buffer)[0];
    const maps = extractMaps(Array.from(buffer), table.addresses);
    attachMapUsage(maps, buffer, table);
    const dwell = maps.find((map) => map.address === 0x4ca9 && !map.isAxis)!;
    expect(dwell.interpretation).toBeUndefined();
  });
});

describe("scales", () => {
  it.each([
    [M318I, -22.5],
    ["bertone.bin", -22.5],
    ["m42b18_070.bin", -22.5],
    ["m43b18_982.bin", -45],
    ["m43b18_661.bin", -45],
  ])("reads the ignition zero of %s", (file, offset) => {
    expect(ignitionConverter(readRom(file).buffer).converter(0)).toBe(offset);
  });

  it("exports the M43 ignition scale", () => {
    const { all, buffer } = analyze("m43b18_982.bin");
    const map = all.find((m) => m.address === 0x5d1b && !m.isAxis)!;
    expect(Math.max(...map.values)).toBe(36.75);
    const xdf = buildXdf({ maps: [map], groups: [], romSize: buffer.length });
    expect(xdf).toContain("(X*0.75)-45");
  });

  it("puts the 64K voltage breakpoints where the 32K programs have them", () => {
    // Dwell map: only the breakpoints beyond the normal range differ.
    const volts = (file: string, address: number) =>
      mapAt(file)(address).yAxis.values.slice(0, 6);
    expect(volts("m43b18_982.bin", 0x5097)).toEqual([6, 8, 10, 12, 14, 16]);
    expect(volts("m43b18_661.bin", 0x519b)).toEqual([6, 8, 10, 12, 14, 16]);
  });
});
