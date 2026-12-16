import { Ref, computed, ref, shallowRef } from "vue";
import { defineStore } from "pinia";
import { AsideMap, EcuMap, MapGroup } from "../models/map";
import {
  calcChecksum8Bit,
  createMapGroups,
  extractMaps,
  findPartNumber,
  getChecksum,
  getMapTablesAddress,
  isSupportedSize,
} from "../utils/map-base";
import { findRevLimiter } from "../utils/rev-limiter";
import { findAFMMaps } from "../utils/afm";

interface LoadedFile {
  name: string;
  buffer: ArrayBuffer;
  buffer8Bit: Uint8Array;
  bytes: number[];
}

export const useMainStore = defineStore("main", () => {
  const loadedBin = shallowRef<LoadedFile | null>(null);
  const loadError = ref("");
  const ecuNumber = ref("");
  const checksumCurrent = ref("");
  const checksumNew = ref("");
  const openedMaps = shallowRef<EcuMap[]>([]);
  const maps = shallowRef<EcuMap[]>([]);
  const addresses = ref<number[]>([]);
  // ref() would unwrap EcuMap into a type that lacks its private members.
  const mapGroups = ref(createMapGroups()) as unknown as Ref<MapGroup[]>;

  const fileName = computed(() => loadedBin.value?.name ?? "");

  /** Reads a ROM. On failure the previous ROM stays loaded and `loadError` says why. */
  const loadFile = (payload: { name: string; buffer: ArrayBuffer }) => {
    const size = payload.buffer.byteLength;
    if (!isSupportedSize(size)) {
      loadError.value = `${payload.name}: unsupported size (${size} bytes). Expected a 32 KB or 64 KB ROM.`;
      return false;
    }

    const buffer8Bit = new Uint8Array(payload.buffer);
    const bytes = Array.from(buffer8Bit);
    const found = getMapTablesAddress(bytes);
    if (found.length === 0) {
      loadError.value = `${payload.name}: no map table could be validated unambiguously. The ROM may be damaged or use an unsupported Motronic layout.`;
      return false;
    }

    loadError.value = "";
    loadedBin.value = Object.freeze({
      buffer: payload.buffer,
      buffer8Bit,
      bytes,
      name: payload.name,
    });
    ecuNumber.value = findPartNumber(buffer8Bit);
    checksumCurrent.value = getChecksum(buffer8Bit);
    checksumNew.value = calcChecksum8Bit(buffer8Bit);
    addresses.value = found;

    const all = extractMaps(bytes, found);
    all.push(...findRevLimiter(buffer8Bit));
    all.push(...findAFMMaps(buffer8Bit));
    maps.value = all;
    openedMaps.value = [];
    mapGroups.value.forEach((group) => {
      group.items = all
        .filter((map) => map.category === group.category)
        .map((map) => ({ opened: false, map }));
    });
    return true;
  };

  const toggleMap = (item: AsideMap) => {
    const list = openedMaps.value.concat();
    item.opened = !item.opened;
    const idx = list.indexOf(item.map);
    if (idx === -1) {
      list.unshift(item.map);
    } else {
      list.splice(idx, 1);
    }
    openedMaps.value = list;
  };

  return {
    // State
    loadedBin,
    loadError,
    fileName,
    ecuNumber,
    checksumCurrent,
    checksumNew,
    openedMaps,
    maps,
    addresses,
    mapGroups,

    // Actions
    toggleMap,
    loadFile,
  };
});
