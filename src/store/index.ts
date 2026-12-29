import { matchTables, compareTable } from "../utils/rom-comparison";
import { attachMapUsage } from "../utils/map-usage";
import { bertoneProfiles, type FirmwareUsage } from "../utils/firmware-usage";
import { attachRuntimeConditions } from "../utils/map-runtime";
import {
  compareTransmission,
  transmissionChanges,
  transmissionCoding,
  transmissionName,
  type Comparison,
} from "../utils/transmission";
import { findMapPairs, gridRows } from "../utils/combined-map";
import {
  EditRequest,
  EditPreview,
  previewEdit as planEdit,
  previewValues,
  validateEditedRom,
  exportEditedRom,
} from "../utils/rom-editor";
import { Ref, computed, ref, shallowRef } from "vue";
import { defineStore } from "pinia";
import { AsideMap, EcuMap, MapGroup } from "../models/map";
import {
  calcChecksum8Bit,
  findPointerTables,
  createMapGroups,
  extractMaps,
  findPartNumber,
  getChecksum,
  getMapTablesAddress,
  isSupportedSize,
} from "../utils/map-base";
import { findRevLimiter } from "../utils/rev-limiter";
import { afmIssue, afmCurve, findAFMMaps } from "../utils/afm";
import { findIdleOverrides } from "../utils/idle-overrides";

interface LoadedFile {
  name: string;
  buffer: ArrayBuffer;
  buffer8Bit: Uint8Array;
  bytes: number[];
}

type TableEdit = EditRequest & {
  combined?: boolean;
  linked?: Pick<EditRequest, "dataAddress" | "index">;
};

type RangeEdit = Pick<
  TableEdit,
  "dataAddress" | "format" | "operation" | "value" | "combined"
> &
  ({ scope: "row" | "column"; index: number } | { scope: "table" });

export const useMainStore = defineStore("main", () => {
  const loadedBin = shallowRef<LoadedFile | null>(null);
  const loadError = ref("");
  const workingBytes = shallowRef<Uint8Array>(new Uint8Array());
  const coding = shallowRef<ReturnType<typeof transmissionCoding>>(null);
  const comparison = shallowRef<Comparison | null>(null);
  const profiles = computed(() =>
    loadedBin.value && originalUsage
      ? bertoneProfiles(loadedBin.value.buffer8Bit, originalUsage.coding)
      : null
  );
  let originalUsage: FirmwareUsage | null = null;
  const prepareComparison = () => {
    if (!originalUsage || !loadedBin.value || !coding.value) return;
    comparison.value ??= compareTransmission(
      loadedBin.value.buffer8Bit,
      originalUsage
    );
  };
  type Transaction = Pick<EditPreview, "changes" | "label">;
  const history = shallowRef<Transaction[]>([]);
  const future = shallowRef<Transaction[]>([]);
  const changes = computed(() => {
    const original = loadedBin.value?.buffer8Bit;
    return original
      ? Array.from(workingBytes.value).flatMap((after, address) =>
          after === original[address]
            ? []
            : [{ address, before: original[address], after }]
        )
      : [];
  });
  const canUndo = computed(() => history.value.length > 0);
  const canRedo = computed(() => future.value.length > 0);
  const ecuNumber = ref("");
  const checksumCurrent = ref("");
  const checksumNew = ref("");
  const openedMaps = shallowRef<EcuMap[]>([]);
  const maps = shallowRef<EcuMap[]>([]);
  const addresses = ref<number[]>([]);
  // ref() would unwrap EcuMap into a type that lacks its private members.
  const mapGroups = ref(createMapGroups()) as unknown as Ref<MapGroup[]>;
  const pairs = computed(() =>
    loadedBin.value
      ? findMapPairs(
          mapGroups.value.flatMap((group) => group.items.map(({ map }) => map)),
          loadedBin.value.buffer8Bit
        )
      : []
  );

  const fileName = computed(() => loadedBin.value?.name ?? "");
  const afmAddress = shallowRef<number>();
  const afmWarning = computed(() =>
    afmAddress.value === undefined
      ? ""
      : afmIssue(workingBytes.value, afmAddress.value)
  );
  const workingAfmCurve = computed(() =>
    afmAddress.value === undefined
      ? undefined
      : afmCurve(workingBytes.value, afmAddress.value)
  );

  type FileInput = Pick<LoadedFile, "name" | "buffer">;
  const parseFile = (payload: FileInput) => {
    const size = payload.buffer.byteLength;
    if (!isSupportedSize(size)) {
      loadError.value = `${payload.name}: unsupported size (${size} bytes). Expected a 32 KB or 64 KB ROM.`;
      return false;
    }

    const buffer = payload.buffer.slice(0);
    const buffer8Bit = new Uint8Array(buffer);
    const bytes = Array.from(buffer8Bit);
    const found = getMapTablesAddress(bytes);
    if (found.length === 0) {
      loadError.value = `${payload.name}: no map table could be validated unambiguously. The ROM may be damaged or use an unsupported Motronic layout.`;
      return false;
    }

    loadError.value = "";
    const file = Object.freeze({
      buffer,
      buffer8Bit,
      bytes,
      name: payload.name,
    });
    const all = extractMaps(bytes, found);
    all.push(...findRevLimiter(buffer8Bit));
    const afm = findAFMMaps(buffer8Bit);
    all.push(...afm);
    const table = findPointerTables(bytes)[0];
    const usage = table ? attachMapUsage(all, bytes, table) : null;
    all.push(...findIdleOverrides(buffer8Bit));

    return {
      file,
      found,
      all,
      usage,
      ecu: findPartNumber(buffer8Bit),
      afmAddress: afm[0]?.dataAddress,
    };
  };

  const reference = shallowRef<{
    name: string;
    ecu: string;
    matches: ReturnType<typeof matchTables>;
    afmCurve?: number[];
  } | null>(null);
  const clearReference = () => {
    reference.value = null;
    loadError.value = "";
  };
  const loadReference = (payload: FileInput) => {
    if (!loadedBin.value) return false;
    const parsed = parseFile(payload);
    if (!parsed) return false;
    const sameLayout =
      !!parsed.ecu &&
      parsed.ecu === ecuNumber.value &&
      parsed.file.buffer.byteLength === loadedBin.value.buffer.byteLength &&
      parsed.found.join() === addresses.value.join();
    reference.value = {
      name: payload.name,
      ecu: parsed.ecu,
      matches: matchTables(maps.value, parsed.all, sameLayout),
      afmCurve:
        parsed.afmAddress === undefined
          ? undefined
          : afmCurve(parsed.file.buffer8Bit, parsed.afmAddress),
    };
    return true;
  };
  const selectReference = (address: number, sourceAddress: number) => {
    const current = reference.value;
    const match = current?.matches.get(address);
    const selected = match?.candidates.find(
      (m) => m.dataAddress === sourceAddress
    );
    if (!current || !match || !selected) return;
    const matches = new Map(current.matches);
    matches.set(address, { ...match, selected });
    reference.value = { ...current, matches };
  };
  const comparisons = computed(() => {
    const result = new Map<number, ReturnType<typeof compareTable>>();
    const matches = reference.value?.matches;
    if (matches) {
      for (const group of mapGroups.value)
        for (const { map } of group.items) {
          const source = matches.get(map.dataAddress)?.selected;
          if (source) result.set(map.dataAddress, compareTable(map, source));
        }
    }
    return result;
  });

  /** A failed load leaves both ROMs and the edit history intact. */
  const loadFile = (payload: FileInput) => {
    const parsed = parseFile(payload);
    if (!parsed) return false;
    const { file, found, all, ecu } = parsed;
    const { buffer8Bit } = file;
    loadedBin.value = file;
    clearReference();
    workingBytes.value = buffer8Bit.slice();
    afmAddress.value = parsed.afmAddress;
    history.value = [];
    future.value = [];
    ecuNumber.value = ecu;
    checksumCurrent.value = getChecksum(buffer8Bit);
    checksumNew.value = calcChecksum8Bit(buffer8Bit);
    addresses.value = found;

    originalUsage = parsed.usage;
    comparison.value = null;
    coding.value = originalUsage ? transmissionCoding(buffer8Bit) : null;
    maps.value = all;
    openedMaps.value = [];
    mapGroups.value.forEach((group) => {
      group.items = all
        .filter((map) => map.category === group.category)
        .map((map) => ({ opened: false, map }));
    });
    return true;
  };

  const refresh = (bytes: Uint8Array) => {
    workingBytes.value = bytes;
    // Refresh through the same reactive objects used by open tabs and the sidebar.
    mapGroups.value.forEach((group) =>
      group.items.forEach(({ map }) => map.refresh(bytes))
    );
    if (
      coding.value &&
      comparison.value &&
      bytes[coding.value.recordAddress] !== coding.value.variant
    ) {
      const { manual, automatic } = comparison.value;
      const usage =
        bytes[coding.value.recordAddress] === manual.coding.variant
          ? manual
          : automatic;
      coding.value = usage.coding;
      const reactiveMaps = mapGroups.value.flatMap((group) =>
        group.items.map((item) => item.map)
      );
      for (const map of reactiveMaps) {
        const selection = usage.uses.get(map.address);
        if (map.usage && selection)
          map.usage = { coding: usage.coding, selection };
        map.runtimeUse = undefined;
      }
      attachRuntimeConditions(reactiveMaps, bytes);
    }
    checksumNew.value = calcChecksum8Bit(bytes);
  };
  const planTransaction = (request: TableEdit) => {
    const map = maps.value.find(
      (map) => map.dataAddress === request.dataAddress
    );
    if (!map || !loadedBin.value)
      throw new Error("Select a map from the loaded ROM.");
    const preview = planEdit(workingBytes.value, map, request);
    if (request.linked) {
      const linked = request.linked;
      const pair = pairs.value.find(
        ({ low, high }) =>
          low.dataAddress === request.dataAddress &&
          high.dataAddress === linked.dataAddress
      );
      if (!pair) throw new Error("These maps no longer share a grid.");
      const { low, high } = pair;
      const { axis, index, format } = request;
      const last = low.yAxis.count - 1;
      const shared =
        axis === "x"
          ? index === linked.index
          : axis === "y"
          ? index === last && linked.index === 0
          : index % low.yAxis.count === last &&
            Math.floor(index / low.yAxis.count) * high.yAxis.count ===
              linked.index &&
            low.rawValues[index] === high.rawValues[linked.index];
      if (!shared || (axis && format === "raw"))
        throw new Error("Edit separate values in their source maps.");
      const second = planEdit(workingBytes.value, high, {
        ...request,
        ...linked,
      });
      preview.changes.push(...second.changes);
      preview.label =
        pair.name +
        " LOW + HIGH / " +
        (request.axis ?? "cell") +
        " " +
        (index + 1);
    }
    if (
      request.axis &&
      (request.combined || request.linked) &&
      preview.changes.some(({ after }) => after === 0)
    )
      throw new Error("Combined maps require strictly increasing breakpoints.");
    return preview;
  };
  const previewEdit = (request: TableEdit) => {
    const preview = planTransaction(request);
    validateTransaction(preview);
    return preview;
  };
  const validateTransaction = (preview: Transaction) => {
    if (!loadedBin.value) throw new Error("Open a ROM first.");
    const candidate = workingBytes.value.slice();
    preview.changes.forEach(({ address, after }) => {
      candidate[address] = after;
    });
    validateEditedRom(
      loadedBin.value.buffer8Bit,
      candidate,
      maps.value,
      "draft"
    );
    return candidate;
  };
  const commit = (preview: Transaction) => {
    if (!preview.changes.length) return;
    const bytes = validateTransaction(preview);
    history.value = [...history.value, preview];
    future.value = [];
    refresh(bytes);
  };
  const switchTransmission = () => {
    prepareComparison();
    if (!comparison.value)
      throw new Error("Transmission comparison unavailable.");
    const changes = transmissionChanges(workingBytes.value);
    // commit validates the edited ROM before applying it.
    commit({
      changes,
      label: transmissionName(changes[0].after) + " transmission",
    });
  };
  const applyEdit = (request: TableEdit) => {
    commit(planTransaction(request));
  };
  const planRangeEdit = (request: RangeEdit) => {
    const map = maps.value.find(
      (map) => map.dataAddress === request.dataAddress
    );
    if (!map) throw new Error("Select a map from the loaded ROM.");
    const pair = request.combined
      ? pairs.value.find(
          ({ low, high }) =>
            low.dataAddress === map.dataAddress ||
            high.dataAddress === map.dataAddress
        )
      : undefined;
    if (request.combined && !pair)
      throw new Error("These maps no longer share a grid.");
    const grid = gridRows(map, pair);
    const cells =
      request.scope === "row"
        ? grid[request.index]?.cells
        : request.scope === "column"
        ? grid.flatMap(({ cells }) =>
            cells[request.index] ? [cells[request.index]] : []
          )
        : grid.flatMap(({ cells }) => cells);
    if (!cells?.length) throw new Error("Select a row or column in the table.");
    const indices = new Map<EcuMap, Set<number>>();
    for (const target of cells.flat()) {
      for (const { map, index } of target.linked
        ? [target, target.linked]
        : [target]) {
        const selection = indices.get(map) ?? new Set<number>();
        selection.add(index);
        indices.set(map, selection);
      }
    }
    const results = Array.from(indices, ([map, selection]) =>
      previewValues(workingBytes.value, map, [...selection], request)
    );
    const values = results.flatMap(({ stored }) => stored);
    return {
      label: `${pair ? pair.name + " LOW + HIGH" : map.name} / ${
        request.scope
      }`,
      changes: results.flatMap(({ changes }) => changes),
      count: values.length,
      min: Math.min(...values),
      max: Math.max(...values),
      rounded: results.some(({ rounded }) => rounded),
    };
  };
  const previewRangeEdit = (request: RangeEdit) => {
    const preview = planRangeEdit(request);
    validateTransaction(preview);
    return preview;
  };
  const applyRangeEdit = (request: RangeEdit) => commit(planRangeEdit(request));
  const copyTable = (address: number, includeAxes = false) => {
    const comparison = comparisons.value.get(address);
    if (!comparison) throw new Error("Select a compatible reference table.");
    const { source, changes, axesDiffer, sameShape } = comparison;
    if (!sameShape)
      throw new Error(
        "Tables with different dimensions can only be compared in a plot."
      );
    if (axesDiffer && !includeAxes)
      throw new Error("The breakpoints differ. Copy the axes with the table.");
    if (source.values.some((value) => !Number.isFinite(value)))
      throw new Error("The reference contains a non-finite value.");
    commit({ changes, label: "Copy " + source.name });
  };
  const undo = () => {
    const edit = history.value.at(-1);
    if (!edit) return;
    const bytes = workingBytes.value.slice();
    edit.changes.forEach(({ address, before }) => {
      bytes[address] = before;
    });
    history.value = history.value.slice(0, -1);
    future.value = [...future.value, edit];
    refresh(bytes);
  };
  const redo = () => {
    const edit = future.value.at(-1);
    if (!edit) return;
    const bytes = workingBytes.value.slice();
    edit.changes.forEach(({ address, after }) => {
      bytes[address] = after;
    });
    future.value = future.value.slice(0, -1);
    history.value = [...history.value, edit];
    refresh(bytes);
  };
  const resetEdits = () => {
    if (!loadedBin.value) return;
    history.value = [];
    future.value = [];
    refresh(loadedBin.value.buffer8Bit.slice());
  };
  const exportRom = () => {
    if (!loadedBin.value) throw new Error("Open a ROM first.");
    return exportEditedRom(
      loadedBin.value.buffer8Bit,
      workingBytes.value,
      maps.value
    );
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

  /** Close tabs in visual order while preserving the original map identities. */
  const closeTabs = (side: "all" | "left" | "right", anchor?: EcuMap) => {
    const index = anchor ? openedMaps.value.indexOf(anchor) : -1;
    if (side !== "all" && index < 0) return;
    const closing = new Set(
      side === "all"
        ? openedMaps.value
        : side === "left"
        ? openedMaps.value.slice(0, index)
        : openedMaps.value.slice(index + 1)
    );
    mapGroups.value.forEach((group) =>
      group.items.forEach((item) => {
        if (closing.has(item.map)) item.opened = false;
      })
    );
    openedMaps.value = openedMaps.value.filter((map) => !closing.has(map));
  };

  return {
    coding,
    profiles,
    comparison,
    prepareComparison,
    switchTransmission,
    workingAfmCurve,
    afmWarning,
    reference,
    loadReference,
    clearReference,
    selectReference,
    comparisons,
    copyTable,
    pairs,
    closeTabs,
    changes,
    canUndo,
    canRedo,
    previewEdit,
    applyEdit,
    previewRangeEdit,
    applyRangeEdit,
    undo,
    redo,
    resetEdits,
    exportRom,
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
