import { describe, expect, it } from "vitest";
import { findIdleOverrides } from "../src/utils/idle-overrides";
import { previewEdit } from "../src/utils/rom-editor";
import { buildXdf } from "../src/utils/xdf";
import { MapCategories } from "../src/models/map";

const fixture = () => {
  const bytes = new Uint8Array(0x8000);
  const write = (at: number, hex: string) =>
    bytes.set(
      Array.from({ length: hex.length / 2 }, (_, i) =>
        parseInt(hex.slice(i * 2, i * 2 + 2), 16)
      ),
      at
    );
  write(0x217e, "127e98026ca4");
  write(0x7e98, "75734675748e78ba9043cc");
  write(
    0x6cbd,
    "7a043004077a023006027a03120400fd20040c300609740293b505004001fd740493b53600500cf5f074059325f0b536005003b3927630760c740093b5050072044002f505"
  );
  bytes[0x43cc] = 0x5a;
  bytes[0x43ce] = 0x5a;
  return bytes;
};

describe("idle override scalar detection", () => {
  it("exposes both independent calibrations and distinguishes evidence", () => {
    const maps = findIdleOverrides(fixture());
    expect(maps.map((map) => map.dataAddress)).toEqual([0x43cc, 0x43ce]);
    expect(maps.map((map) => map.values)).toEqual([[900], [900]]);
    expect(maps.every((map) => map.category === MapCategories.Idle)).toBe(true);
    expect(maps.map((map) => map.interpretation?.confidence)).toEqual([
      "Firmware-linked",
      "Estimated",
    ]);
  });

  it("does not require factory calibration values", () => {
    const bytes = fixture();
    bytes[0x43cc] = 85;
    bytes[0x43ce] = 100;
    expect(findIdleOverrides(bytes).map((map) => map.values)).toEqual([
      [850],
      [1000],
    ]);
  });

  it("rejects unsupported sizes and unmatched firmware", () => {
    expect(findIdleOverrides(new Uint8Array(0x10000))).toEqual([]);
    expect(findIdleOverrides(new Uint8Array(0x8000))).toEqual([]);
    for (const address of [0x217e, 0x7e98, 0x6cbd]) {
      const bytes = fixture();
      bytes[address] ^= 1;
      expect(findIdleOverrides(bytes)).toEqual([]);
    }
  });

  it("edits exactly one byte with the RPM conversion and refreshes", () => {
    const bytes = fixture();
    const [minimum, threshold] = findIdleOverrides(bytes);
    const edit = previewEdit(bytes, minimum, {
      dataAddress: minimum.dataAddress,
      index: 0,
      format: "converted",
      value: 850,
    });
    expect(edit.changes).toEqual([{ address: 0x43cc, before: 90, after: 85 }]);
    expect(edit.storedValue).toBe(850);
    bytes[0x43cc] = 85;
    minimum.refresh(bytes);
    threshold.refresh(bytes);
    expect(minimum.values).toEqual([850]);
    expect(threshold.values).toEqual([900]);
  });

  it("exports both scalar addresses and the RPM equation in XDF", () => {
    const maps = findIdleOverrides(fixture());
    const xdf = buildXdf({
      maps,
      groups: [{ name: "Idle", category: MapCategories.Idle }],
      romSize: 0x8000,
    });
    expect(xdf).toContain('mmedaddress="0x43cc"');
    expect(xdf).toContain('mmedaddress="0x43ce"');
    expect(xdf).toContain('equation="X*10"');
  });
});
