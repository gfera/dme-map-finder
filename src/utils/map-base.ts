import { ignitionConverter } from "./map-roles";
import { CIgnitionBTDC } from "./unit-converters";
import { EcuMap, MapCategories, MapGroup } from "../models/map";
import { findPattern } from "./misc";
import { readMapLayout } from "./map-structure";

/** The ROM sizes we understand. */
export const ROM_SIZE_32K = 0x8000;
export const ROM_SIZE_64K = 0x10000;
export const isSupportedSize = (size: number) =>
  size === ROM_SIZE_32K || size === ROM_SIZE_64K;

const word = (bytes: ArrayLike<number>, position: number) =>
  (bytes[position] << 8) | bytes[position + 1];

export interface PointerTable {
  start: number;
  end: number;
  addresses: number[];
  references: number[];
}

/**
 * The supported firmwares initialize their map lookup with these 8051 instructions:
 * MOV 73h,#tableHi; MOV 74h,#tableLo; MOV 75h,#40h; MOV 76h,#00h; RET.
 * Decode the embedded address, then independently validate every target. This is a
 * firmware-family signature, not a general 8051 disassembler or proof of execution.
 */
export const findPointerTables = (bytes: ArrayLike<number>): PointerTable[] => {
  const tables = new Map<number, PointerTable>();
  for (let p = 0; p + 13 <= bytes.length; p++) {
    if (
      bytes[p] !== 0x75 ||
      bytes[p + 1] !== 0x73 ||
      bytes[p + 3] !== 0x75 ||
      bytes[p + 4] !== 0x74 ||
      bytes[p + 6] !== 0x75 ||
      bytes[p + 7] !== 0x75 ||
      bytes[p + 8] !== 0x40 ||
      bytes[p + 9] !== 0x75 ||
      bytes[p + 10] !== 0x76 ||
      bytes[p + 11] !== 0 ||
      bytes[p + 12] !== 0x22
    )
      continue;
    const start = (bytes[p + 2] << 8) | bytes[p + 5];
    const targets = new Set<number>();
    let end = start;
    // All five tables are contiguous and end in FFFF. Do not bridge arbitrary data.
    while (end + 1 < bytes.length && word(bytes, end) !== 0xffff) {
      const target = word(bytes, end);
      if (target <= end + 1 || target >= bytes.length) break;
      targets.add(target);
      end += 2;
    }
    if (end + 1 >= bytes.length || word(bytes, end) !== 0xffff) continue;
    const addresses = [...targets].sort((a, b) => a - b);
    // At least one exact span is needed in addition to the terminal-map heuristic.
    if (addresses.length < 2 || addresses[0] < end + 2) continue;
    if (p < end + 2 && p + 13 > start) continue;
    if (
      !addresses.every((address, i) => {
        const layout = readMapLayout(
          bytes,
          address,
          i + 1 < addresses.length ? addresses[i + 1] - address : Infinity
        );
        // Instruction-shaped bytes inside the proposed data are not a reference.
        return layout && (p + 13 <= address || p >= address + layout.size);
      })
    )
      continue;
    const existing = tables.get(start);
    if (existing) existing.references.push(p);
    else tables.set(start, { start, end, addresses, references: [p] });
  }
  return [...tables.values()];
};

/** Refuse competing valid tables rather than silently selecting the first one. */
export const findPointerTable = (bytes: ArrayLike<number>) => {
  const tables = findPointerTables(bytes);
  return tables.length === 1
    ? { start: tables[0].start, end: tables[0].end }
    : { start: 0, end: 0 };
};

/** Addresses sorted and deduplicated, only from an unambiguous validated table. */
export const getMapTablesAddress = (bytes: ArrayLike<number>) => {
  const tables = findPointerTables(bytes);
  return tables.length === 1 ? tables[0].addresses : [];
};

export const extractMaps = (bytes: number[], addresses: number[]) => {
  const maps: EcuMap[] = [];
  for (let i = 0, total = addresses.length; i < total; i++) {
    const nextMap = i + 1;
    // The space up to the next map is the size of this one.
    const potentialMapSize =
      nextMap < total ? addresses[nextMap] - addresses[i] : Infinity;

    const map = EcuMap.detect(addresses[i], bytes, potentialMapSize);
    if (!map.isValid) continue;

    if (map.createAxisMaps) {
      const axes = [map.xAxis, map.yAxis].filter((axis) => axis.descriptor);
      for (const axis of axes) {
        const axisMap = EcuMap.fromAxis(addresses[i], axis);
        axisMap.name = `[AXIS] ${map.name} - ${axis.label}`;
        axisMap.category = map.category;
        maps.push(axisMap);
      }
    }
    maps.push(map);
  }

  // The shape rules assume the M42 scale; the M43 programs use another zero.
  const ignition = ignitionConverter(bytes);
  if (ignition !== CIgnitionBTDC)
    for (const map of maps)
      if (map.converter === CIgnitionBTDC)
        map.relabel(map.name, map.category, ignition);
  return maps;
};

// Where the 16 bit checksum is stored. The part number follows it.
export const checksumLocation = (buffer: Uint8Array) =>
  buffer.length > ROM_SIZE_32K ? 0xff00 : 0x1f00;

const PART_NUMBER_LENGTH = 10;

/** Part numbers are stored as ASCII, backwards: 0261200175 is 5710021620. */
const decodePartNumber = (bytes: Uint8Array) =>
  String.fromCharCode(...bytes)
    .split("")
    .reverse()
    .join("");

const isPartNumber = (value: string) => /^026\d{7}$/.test(value);

export const findPartNumber = (buffer: Uint8Array) => {
  // Where the known ROMs keep it: right after the checksum.
  const at = checksumLocation(buffer) + 2;
  const expected = decodePartNumber(
    buffer.subarray(at, at + PART_NUMBER_LENGTH)
  );
  if (isPartNumber(expected)) return expected;

  // Anywhere else: look for the end of "026" reversed, which is "620".
  const pattern = [0x36, 0x32, 0x30];
  for (let from = 0; ; ) {
    const location = findPattern(buffer, pattern, from);
    if (location === -1) return "";
    const end = location + pattern.length;
    if (end >= PART_NUMBER_LENGTH) {
      const found = decodePartNumber(
        buffer.subarray(end - PART_NUMBER_LENGTH, end)
      );
      if (isPartNumber(found)) return found;
    }
    from = location + 1;
  }
};

const toHex16 = (value: number) =>
  (value & 0xffff).toString(16).padStart(4, "0");

export const getChecksum = (buffer: Uint8Array) => {
  const at = checksumLocation(buffer);
  return toHex16((buffer[at] << 8) | buffer[at + 1]);
};

const sum = (buffer: Uint8Array, from: number, to: number) =>
  buffer.subarray(from, to + 1).reduce((p, c) => p + c, 0);

export const calcChecksum8Bit = (buffer: Uint8Array) => {
  if (buffer.length > ROM_SIZE_32K) {
    // 64K: every byte before the checksum. The only 64K ROM we have matches this.
    return toHex16(sum(buffer, 0x0000, 0xfeff));
  }
  // 32K: 0x0000-0x1EFF + 0x2000-0x7FFF + 0xB51F (see checksum.txt).
  // The checksum itself is at 0x1F00, between both ranges.
  return toHex16(
    sum(buffer, 0x0000, 0x1eff) + sum(buffer, 0x2000, 0x7fff) + 0xb51f
  );
};

export const createMapGroups = (): MapGroup[] => [
  { name: "Sensors", category: MapCategories.Sensors, items: [] },
  { name: "AFM", category: MapCategories.AFM, items: [] },
  { name: "Ignition", category: MapCategories.Ignition, items: [] },
  { name: "Injection", category: MapCategories.Injection, items: [] },
  { name: "Idle", category: MapCategories.Idle, items: [] },
  { name: "Rev Limiter", category: MapCategories.RevLimiter, items: [] },
  { name: "Map Axis", category: MapCategories.MapAxis, items: [] },
  { name: "Unknown", category: MapCategories.Unknown, items: [] },
];
