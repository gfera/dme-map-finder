import { describe, expect, it } from "vitest";
import { analyze, ROMS } from "./rom";
import { getMapInfo, temperatureInputs } from "../src/utils/map-info";
import { extractMaps, getMapTablesAddress } from "../src/utils/map-base";
import { buildXdf } from "../src/utils/xdf";

describe("map interpretations", () => {
  it("labels only the two selector-linked ignition temperature factors", () => {
    const { all } = analyze("bertone.bin");
    const linked = all.filter(
      (m) => getMapInfo(m).confidence === "Firmware-linked"
    );
    expect(linked.map((m) => m.address)).toEqual([0x4bca, 0x4d98]);
    for (const map of linked) {
      const info = getMapInfo(map);
      expect(info.temperatures).toEqual([
        "Coolant temperature",
        "Intake air temperature",
      ]);
      expect(info.unit).toContain("Unknown");
      expect(info.activation).toContain("unresolved");
      expect(info.evidence).toContain("0x3538");
    }
    expect(
      getMapInfo(all.find((m) => m.address === 0x500d && !m.isAxis)!).confidence
    ).toBe("Unknown");
  });

  it.each(ROMS.filter((r) => r.file !== "bertone.bin"))(
    "does not transfer a profile to $file",
    ({ file }) => {
      expect(analyze(file).all.some((m) => m.interpretation)).toBe(false);
    }
  );

  it("requires code and selectors, while allowing edited calibration bytes", () => {
    const { bytes, addresses } = analyze("bertone.bin");
    const alteredCode = [...bytes];
    alteredCode[0x3538] = 0;
    expect(
      extractMaps(alteredCode, addresses).some((m) => m.interpretation)
    ).toBe(false);
    const alteredSelectors = [...bytes];
    for (const base of [0x40ac, 0x40bd, 0x40ce, 0x40df, 0x40f0, 0x4101])
      alteredSelectors[base + 9] = 0xff;
    expect(
      extractMaps(alteredSelectors, addresses).some((m) => m.interpretation)
    ).toBe(false);
    bytes[0x4bd5] = 17;
    expect(
      extractMaps(bytes, getMapTablesAddress(bytes)).filter(
        (m) => m.interpretation
      )
    ).toHaveLength(2);
  });

  it("exposes temperature inputs and uncertainty for every ROM without discarding duplicate tables", () => {
    for (const { file, total } of ROMS) {
      const { all } = analyze(file);
      expect(all).toHaveLength(total);
      expect(
        all.filter((m) => temperatureInputs(m).length).length
      ).toBeGreaterThan(5);
      for (const map of all)
        expect(getMapInfo(map).activation.length).toBeGreaterThan(20);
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
