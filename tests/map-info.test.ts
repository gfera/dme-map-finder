import { describe, expect, it } from "vitest";
import { analyze, ROMS } from "./rom";
import { getMapInfo, temperatureInputs } from "../src/utils/map-info";
import { buildXdf } from "../src/utils/xdf";

describe("map interpretations", () => {
  it("names the ignition temperature factors from their consumer", () => {
    const { all } = analyze("bertone.bin");
    for (const address of [0x4bca, 0x4d98]) {
      const map = all.find((m) => m.address === address && !m.isAxis)!;
      const info = getMapInfo(map);
      expect(map.name).toBe("Temperature ignition retard (CTS × IAT)");
      expect(info.confidence).toBe("Firmware-linked");
      expect(info.temperatures).toEqual([
        "Coolant temperature",
        "Intake air temperature",
      ]);
      expect(info.purpose).toContain("larger values retard more");
      expect(info.evidence).toContain("0x353a");
    }
    // Same axes, another consumer: no role is transferred by shape.
    expect(
      getMapInfo(all.find((m) => m.address === 0x500d && !m.isAxis)!).confidence
    ).toBe("Unknown");
  });

  it("exposes temperature inputs and uncertainty for every ROM without discarding duplicate tables", () => {
    for (const { file, total } of ROMS) {
      const { all } = analyze(file);
      expect(all).toHaveLength(total);
      expect(
        all.filter((m) => temperatureInputs(m).length).length
      ).toBeGreaterThan(5);
      for (const map of all)
        expect(getMapInfo(map).activation.length).toBeGreaterThan(5);
    }
  });

  it("retains caveats and output units in XDF exports", () => {
    const { all, buffer } = analyze("bertone.bin");
    const xdf = buildXdf({ maps: all, groups: [], romSize: buffer.length });
    expect(xdf).toContain("Firmware-linked");
    expect(xdf).toContain("not a confirmed cut/restart pair");
    expect(xdf).toContain("AFR-equivalent (estimated)");
    expect(xdf).toContain("<description>");
  });
});
