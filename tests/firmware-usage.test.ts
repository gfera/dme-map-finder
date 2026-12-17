import { describe, expect, it } from "vitest";
import { analyze, readRom, ROMS } from "./rom";
import {
  analyzeFirmwareUsage,
  readFirmwareCoding,
} from "../src/utils/firmware-usage";
import { attachMapUsage, describeUsage } from "../src/utils/map-usage";
import { findPointerTables } from "../src/utils/map-base";
import { getMapInfo } from "../src/utils/map-info";

const inspect = (bytes: Uint8Array) =>
  analyzeFirmwareUsage(bytes, findPointerTables(bytes)[0]);

describe("firmware selector research", () => {
  it.each(ROMS)(
    "recovers structurally consistent selectors for $file",
    ({ file, pointers }) => {
      const { buffer } = readRom(file);
      const result = inspect(buffer)!;
      expect(result).not.toBeNull();
      expect(result.uses.size).toBe(pointers);
      expect(result.lookupSites).toBeGreaterThan(20);
      expect(result.lists.some((list) => list.active)).toBe(true);
      // Independent direct resolution: every reported slot must point to its map.
      for (const [address, use] of result.uses) {
        for (const slot of use.slots) {
          const selector = buffer[slot.list + slot.slot];
          expect(selector).not.toBe(255);
          const at = slot.pointerBase + (selector & 254);
          expect((buffer[at] << 8) | buffer[at + 1]).toBe(address);
          for (const call of slot.callSites) {
            expect(buffer[call]).toBe(0x12);
            const target = (buffer[call + 1] << 8) | buffer[call + 2];
            if (buffer.length === 0x8000) expect(target).toBe(0x400);
            else
              expect(Array.from(buffer.slice(target, target + 8))).toEqual([
                0xc0, 0xd0, 0xc0, 0xf0, 0xc0, 0x83, 0xc0, 0x82,
              ]);
          }
        }
      }
    }
  );

  it("matches the manually traced Bertone banks and runtime branches", () => {
    const { buffer, maps } = analyze("bertone.bin");
    const result = attachMapUsage(maps, buffer, findPointerTables(buffer)[0])!;
    expect(result.coding).toMatchObject({
      readerAddress: 0x7a8c,
      recordAddress: 0x1f54,
      variant: 0xc0,
      options: 0x1e,
    });
    expect(
      result.lists
        .filter(
          (list) => list.active && [0x4632, 0x46c8].includes(list.pointerBase)
        )
        .map((list) => list.address)
    ).toEqual(expect.arrayContaining([0x40f0, 0x418f, 0x419f, 0x41b1]));
    const find = (at: number) =>
      maps.find((map) => map.address === at && !map.isAxis)!;
    for (const at of [
      0x4aa2, 0x4d98, 0x52d0, 0x531d, 0x5663, 0x56ce, 0x5a50, 0x5abb,
    ])
      expect(find(at).usage?.selection.status).toBe("active");
    for (const at of [
      0x496b, 0x4bca, 0x51ec, 0x5239, 0x533f, 0x53aa, 0x572c, 0x5797,
    ])
      expect(find(at).usage?.selection.status).toBe("inactive-variant");
    expect(find(0x572c).usage?.selection.siblings).toContain(0x5a50);
    expect(getMapInfo(find(0x5a50)).activation).toContain(
      "greater than 80 (constant at 0x4374)"
    );
    expect(getMapInfo(find(0x5abb)).activation).toContain(
      "less than or equal to 80"
    );
    expect(getMapInfo(find(0x5663)).activation).toContain(
      "greater than 72 (constant at 0x436c)"
    );
    expect(getMapInfo(find(0x56ce)).activation).toContain(
      "less than or equal to 72"
    );
    expect(getMapInfo(find(0x531d)).activation).toContain(
      "bit45=0, bit44=1 and bit4D=0"
    );
    expect(getMapInfo(find(0x572c)).activation).toContain(
      "another recovered coding branch"
    );
    expect(describeUsage(find(0x5a50).usage)).toContain(
      "not establish that the map is currently running"
    );
    expect(describeUsage(find(0x572c).usage)).toContain("not proof");
    expect(
      maps.find((map) => map.dataAddress === 0x572e)!.usage?.selection
    ).toBe(find(0x572c).usage?.selection);
  });

  it("follows changed stored coding instead of trusting the file name or ECU number", () => {
    const { buffer } = readRom("bertone.bin");
    const recoded = buffer.slice();
    recoded.fill(0xd0, 0x1f54, 0x1f57);
    const result = inspect(recoded)!;
    expect(result.coding.variant).toBe(0xd0);
    expect(result.lists.find((list) => list.address === 0x40ac)?.active).toBe(
      true
    );
    expect(result.lists.find((list) => list.address === 0x40f0)?.active).toBe(
      false
    );
    expect(result.uses.get(0x4bca)?.status).toBe("active");
    expect(result.uses.get(0x4d98)?.status).toBe("inactive-variant");
  });

  it("keeps both selector outcomes when another coding branch depends on live hysteresis state", () => {
    const { buffer } = readRom("bertone.bin");
    buffer.fill(0xd2, 0x1f54, 0x1f57);
    const result = inspect(buffer)!;
    // In the reviewed 7CB6 helper, this coding reaches the bit75/@R1 branch.
    for (const base of [0x4197, 0x4199])
      expect(result.lists.find((list) => list.address === base)?.active).toBe(
        true
      );
    expect(result.lists.find((list) => list.address === 0x419f)?.active).toBe(
      false
    );
  });

  it("clears stale metadata if a previously analyzed set is inspected with unsupported code", () => {
    const { buffer, maps } = analyze("bertone.bin");
    const table = findPointerTables(buffer)[0];
    expect(attachMapUsage(maps, buffer, table)).not.toBeNull();
    buffer[0x7a8c] = 0;
    expect(attachMapUsage(maps, buffer, table)).toBeNull();
    expect(maps.some((map) => map.usage || map.runtimeUse)).toBe(false);
  });

  it("requires valid coding votes, reader code and selector targets", () => {
    const { buffer } = readRom("bertone.bin");
    const disagreement = buffer.slice();
    disagreement.set([1, 2, 3], 0x1f54);
    expect(readFirmwareCoding(disagreement)).toBeNull();
    const singleError = buffer.slice();
    singleError[0x1f54] = 0;
    expect(readFirmwareCoding(singleError)?.variant).toBe(0xc0);
    const code = buffer.slice();
    code[0x7a8c] = 0;
    expect(inspect(code)).toBeNull();
    const selector = buffer.slice();
    selector[0x40ac + 9] = 0xfe;
    expect(inspect(selector)).toBeNull();
  });

  it("keeps selection after payload edits but drops specific conditions if their code changes", () => {
    const { buffer, maps } = analyze("bertone.bin");
    buffer[0x5743] = 48;
    const result = attachMapUsage(maps, buffer, findPointerTables(buffer)[0])!;
    expect(result.uses.get(0x5a50)?.status).toBe("active");
    const { buffer: altered, maps: fresh } = analyze("bertone.bin");
    altered[0x3694] = 0;
    attachMapUsage(fresh, altered, findPointerTables(altered)[0]);
    expect(fresh.some((map) => map.runtimeUse)).toBe(false);
  });

  it("keeps unsupported analysis optional and never calls an unlisted map unused", () => {
    const { buffer, maps } = analyze("bertone.bin");
    const broken = buffer.slice();
    broken[0x7a8c] = 0;
    expect(
      attachMapUsage(maps, broken, findPointerTables(broken)[0])
    ).toBeNull();
    expect(maps.every((map) => !map.usage)).toBe(true);
    expect(maps).toHaveLength(209); // 159 base maps + 50 axes; constants are separate.
    const result = inspect(buffer)!;
    const unlisted = [...result.uses.values()].find(
      (use) => use.status === "unlisted"
    )!;
    expect(
      describeUsage({ coding: result.coding, selection: unlisted })
    ).toContain("can still use");
  });
});
