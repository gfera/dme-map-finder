import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useMainStore } from "../src/store";
import { readRom, ROMS } from "./rom";
import { findPointerTables } from "../src/utils/map-base";

const load = (store: ReturnType<typeof useMainStore>, file: string) => {
  const { buffer } = readRom(file);
  return store.loadFile({
    name: file,
    buffer: buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    ) as ArrayBuffer,
  });
};

describe("main store", () => {
  beforeEach(() => setActivePinia(createPinia()));

  it.each(ROMS)("loads $file", ({ file, total, partNumber }) => {
    const store = useMainStore();
    expect(load(store, file)).toBe(true);
    expect(store.maps).toHaveLength(total);
    expect(store.ecuNumber).toBe(partNumber);
    expect(store.loadError).toBe("");
    const grouped = store.mapGroups.flatMap((g) => g.items);
    expect(grouped).toHaveLength(total);
  });

  it("starts clean when a second ROM is loaded", () => {
    const store = useMainStore();
    load(store, ROMS[0].file);
    store.toggleMap(store.mapGroups[2].items[0]);
    expect(store.openedMaps).toHaveLength(1);
    load(store, ROMS[1].file);
    expect(store.openedMaps).toHaveLength(0);
    expect(store.maps).toHaveLength(ROMS[1].total);
    expect(store.mapGroups.flatMap((g) => g.items)).toHaveLength(ROMS[1].total);
  });

  it("opens and closes maps", () => {
    const store = useMainStore();
    load(store, ROMS[1].file);
    const [a, b] = store.mapGroups[2].items;
    store.toggleMap(a);
    store.toggleMap(b);
    expect(store.openedMaps).toEqual([b.map, a.map]);
    store.toggleMap(a);
    expect(store.openedMaps).toEqual([b.map]);
    expect(a.opened).toBe(false);
  });

  it.each(["left", "right", "all"] as const)(
    "closes %s tabs in visual order and can reopen them",
    (side) => {
      const store = useMainStore();
      load(store, "bertone.bin");
      const items = store.mapGroups.flatMap((g) => g.items).slice(0, 4);
      items.forEach((item) => store.toggleMap(item));
      const order = [...store.openedMaps];
      const anchor = order[1];
      store.closeTabs(side, anchor);
      const expected =
        side === "all"
          ? []
          : side === "left"
          ? order.slice(1)
          : order.slice(0, 2);
      expect(store.openedMaps).toEqual(expected);
      items.forEach((item) =>
        expect(item.opened).toBe(expected.includes(item.map))
      );
      const closed = items.find((item) => !item.opened)!;
      store.toggleMap(closed);
      expect(store.openedMaps[0]).toBe(closed.map);
      expect(closed.opened).toBe(true);
    }
  );

  it("ignores a missing anchor and keeps ROM edits when closing all tabs", () => {
    const store = useMainStore();
    load(store, "bertone.bin");
    const item = store.mapGroups.flatMap((g) => g.items)[0];
    store.toggleMap(item);
    store.closeTabs("left");
    expect(store.openedMaps).toHaveLength(1);
    store.applyEdit({
      dataAddress: 0x5743,
      index: 0,
      value: 48,
      format: "raw",
    });
    store.closeTabs("all");
    expect(store.openedMaps).toHaveLength(0);
    expect(store.changes).toHaveLength(1);
    expect(store.canUndo).toBe(true);
  });

  it.each([0, 1024, 0x8001, 2_000_000])(
    "rejects a file of %i bytes and keeps the ROM",
    (size) => {
      const store = useMainStore();
      load(store, ROMS[1].file);
      expect(
        store.loadFile({ name: "x.bin", buffer: new ArrayBuffer(size) })
      ).toBe(false);
      expect(store.loadError).toContain("unsupported size");
      expect(store.maps).toHaveLength(ROMS[1].total);
    }
  );

  it("rejects a file without a map table", () => {
    const store = useMainStore();
    const blank = new Uint8Array(0x8000).fill(0xff);
    expect(store.loadFile({ name: "blank.bin", buffer: blank.buffer })).toBe(
      false
    );
    expect(store.loadError).toContain("no map table");
    expect(store.loadedBin).toBeNull();
  });

  it("preserves the loaded ROM when structural validation fails", () => {
    const store = useMainStore();
    load(store, "bertone.bin");
    const previous = store.maps;
    const { buffer } = readRom("bertone.bin");
    const table = findPointerTables(buffer)[0];
    buffer[table.addresses[20] + 1] = 0;
    expect(
      store.loadFile({ name: "damaged.bin", buffer: buffer.slice().buffer })
    ).toBe(false);
    expect(store.maps).toBe(previous);
    expect(store.fileName).toBe("bertone.bin");
    expect(store.loadError).toContain("validated unambiguously");
  });
});
