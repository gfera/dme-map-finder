import { EcuMap, MapAxis } from "../models/map";
import { readMapLayout } from "./map-structure";
import { CBase } from "./unit-converters";
import {
  calcChecksum8Bit,
  checksumLocation,
  getMapTablesAddress,
} from "./map-base";
import { findAFMMaps } from "./afm";
import { findRevLimiter } from "./rev-limiter";
import { transmissionChanges } from "./transmission";

export interface ByteChange {
  address: number;
  before: number;
  after: number;
}
export interface EditRequest {
  dataAddress: number;
  index: number;
  value: number;
  format: "raw" | "converted";
  axis?: "x" | "y";
  operation?: "set" | "offset" | "percent";
}
export interface EditPreview {
  changes: ByteChange[];
  storedValue: number;
  rounded: boolean;
  label: string;
}

const nearestCode = (
  value: number,
  convert: (raw: number) => number,
  current: number,
  max = 255
) => {
  const codes = Array.from({ length: max + 1 }, (_, code) => ({
    code,
    value: convert(code),
  })).filter((v) => Number.isFinite(v.value));
  const values = codes.map((v) => v.value);
  if (value < Math.min(...values) || value > Math.max(...values))
    throw new Error(
      `Value is outside the representable range (${Math.min(
        ...values
      )}–${Math.max(...values)}).`
    );
  return codes.reduce((best, next) => {
    const difference =
      Math.abs(next.value - value) - Math.abs(best.value - value);
    return difference < 0 || (difference === 0 && next.code === current)
      ? next
      : best;
  }).code;
};
const decoded = (deltas: number[]) =>
  deltas.map((_, i) => 256 - deltas.slice(i).reduce((a, b) => a + b, 0));

/** Only map payloads or real axis deltas can be addressed by an edit request. */
export const previewEdit = (
  bytes: Uint8Array,
  map: EcuMap,
  request: EditRequest
): EditPreview => {
  const result = previewValues(bytes, map, [request.index], request);
  return {
    changes: result.changes,
    storedValue: result.stored[0],
    rounded: result.rounded,
    label: `${map.name}${
      request.axis ? ` / ${request.axis.toUpperCase()} axis` : ""
    } / cell ${request.index + 1}`,
  };
};

/** Encode a selection against one snapshot, including simultaneous axis edits. */
export const previewValues = (
  bytes: Uint8Array,
  map: EcuMap,
  indices: number[],
  {
    value,
    format,
    axis: axisKey,
    operation = "set",
  }: Omit<EditRequest, "index" | "dataAddress">
) => {
  if (!Number.isFinite(value)) throw new Error("Enter a finite number.");
  const axis: MapAxis | null = axisKey
    ? axisKey === "x"
      ? map.xAxis
      : map.yAxis
    : map.baseAxisMap;
  if (axisKey && (!axis?.rawValues.length || map.isAxis))
    throw new Error("This axis has no stored breakpoints.");
  const address = axis ? axis.address + 2 : map.dataAddress;
  const count = axis ? axis.count : map.rawValues.length;
  if (
    indices.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= count
    )
  )
    throw new Error("Cell index is outside the table.");
  const raw = Array.from(bytes.slice(address, address + count));
  const converter =
    axis?.descriptor?.converter ?? (axis ? CBase : map.converter);
  const converted = format === "converted";
  if (converted && converter.name === "Unknown")
    throw new Error("Physical units are unknown. Edit raw bytes instead.");
  const points = axis && converted ? decoded(raw) : raw;
  let rounded = false;
  const stored = indices.map((index) => {
    const code = points[index];
    const current = converted ? converter.converter(code) : code;
    let requested = value;
    if (operation === "offset") requested = current + value;
    if (operation === "percent") requested = current * (1 + value / 100);
    if (!Number.isFinite(requested))
      throw new Error("The adjustment must produce a finite value.");
    if (!converted) {
      if (
        requested < 0 ||
        requested > 255 ||
        (operation === "set" && !Number.isInteger(requested))
      )
        throw new Error("A raw byte must be an integer from 0 to 255.");
      points[index] = Math.round(requested);
    } else {
      points[index] = nearestCode(
        requested,
        converter.converter,
        code,
        axis ? 256 : 255
      );
    }
    if (!axis && !Number.isFinite(converter.converter(points[index])))
      throw new Error("This raw byte has no finite converted value.");
    const result = converted
      ? converter.converter(points[index])
      : points[index];
    rounded ||= result !== requested;
    return result;
  });
  if (axis && converted)
    for (let i = 0; i < count; i++)
      raw[i] = (i + 1 < count ? points[i + 1] : 256) - points[i];
  if (raw.some((v) => !Number.isInteger(v) || v < 0 || v > 255))
    throw new Error(
      "Axis breakpoints must stay in ascending order and fit unsigned byte deltas."
    );
  if (axis) {
    const sum = raw.reduce((a, b) => a + b, 0);
    if (sum <= 0 || sum > 256)
      throw new Error("Axis delta sum must be between 1 and 256.");
  }
  return {
    changes: raw.flatMap((after, i) =>
      after === bytes[address + i]
        ? []
        : [{ address: address + i, before: bytes[address + i], after }]
    ),
    stored,
    rounded,
  };
};

export const validateEditedRom = (
  original: Uint8Array,
  candidate: Uint8Array,
  maps: EcuMap[],
  mode: "draft" | "export" = "export"
) => {
  if (original.length !== candidate.length)
    throw new Error("ROM size changed.");
  const allowed = new Set<number>();
  for (const map of maps) {
    for (let i = 0; i < map.rawValues.length; i++)
      allowed.add(map.dataAddress + i);
    for (const axis of [map.xAxis, map.yAxis]) {
      for (let i = 0; i < axis.rawValues.length; i++)
        allowed.add(axis.address + 2 + i);
    }
  }
  // Only allow an atomic toggle of all three copies in the active record.
  const checksum = checksumLocation(original);
  if (
    candidate
      .subarray(checksum + 2, checksum + 256)
      .some((b, i) => b !== original[checksum + 2 + i])
  ) {
    const changes = transmissionChanges(original);
    if (changes.every(({ address, after }) => candidate[address] === after))
      changes.forEach(({ address }) => allowed.add(address));
  }
  for (let i = 0; i < original.length; i++) {
    if (original[i] !== candidate[i] && !allowed.has(i))
      throw new Error(
        `Change outside calibration data at 0x${i.toString(16)}.`
      );
  }
  const before = getMapTablesAddress(original);
  const after = getMapTablesAddress(candidate);
  if (!before.length || before.join() !== after.join())
    throw new Error(
      "The edit would invalidate map boundaries or pointer-table detection."
    );
  for (const map of maps.filter((map) => map.structureEvidence)) {
    const i = before.indexOf(map.address);
    const layout = readMapLayout(
      candidate,
      map.address,
      i + 1 < before.length ? before[i + 1] - map.address : Infinity
    );
    if (
      !layout ||
      layout.xCount !== map.xAxis.count ||
      layout.yCount !== map.yAxis.count
    ) {
      throw new Error(
        "The edit would change the inferred dimensions of a calibration table."
      );
    }
  }
  // AFM components may be edited separately but must reopen as one valid block.
  const detectors =
    mode === "draft" ? [findRevLimiter] : [findAFMMaps, findRevLimiter];
  for (const detect of detectors) {
    if (
      detect(original)
        .map((m) => m.dataAddress)
        .join() !==
      detect(candidate)
        .map((m) => m.dataAddress)
        .join()
    )
      throw new Error(
        detect === findAFMMaps
          ? "Cannot save until the AFM curve is valid and uniquely identifiable."
          : "The edit would invalidate an RPM threshold."
      );
  }
};

/** A new file, with the supported checksum written big-endian. Never mutates input. */
export const exportEditedRom = (
  original: Uint8Array,
  working: Uint8Array,
  maps: EcuMap[]
): ArrayBuffer => {
  validateEditedRom(original, working, maps);
  const result = new Uint8Array(working);
  const checksum = parseInt(calcChecksum8Bit(result), 16);
  const at = checksumLocation(result);
  result[at] = checksum >> 8;
  result[at + 1] = checksum & 255;
  return result.buffer;
};
