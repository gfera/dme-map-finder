import { EcuMap, MapCategories, MapGroup } from "../models/map";
import { findPattern } from "./misc";

/** The ROM sizes we understand. */
export const ROM_SIZE_32K = 0x8000;
export const ROM_SIZE_64K = 0x10000;
export const isSupportedSize = (size: number) =>
  size === ROM_SIZE_32K || size === ROM_SIZE_64K;

// The pointer table (one 16 bit address per map) starts somewhere around here.
// Its exact position depends on the ROM, so we look for it. See docs/agents/formato-rom.md.
const POINTER_TABLE_REFERENCE = 0x45d0;
// Pointers lead to maps, which live between these addresses.
const MAPS_MIN = 0x4700;
const MAPS_MAX = 0x8000;
// Words that are not pointers we tolerate inside the table before deciding it is over.
const POINTER_TABLE_GAP = 4;

const word = (bytes: ArrayLike<number>, position: number) =>
  (bytes[position] << 8) | bytes[position + 1];

/** Start and end (exclusive) of the pointer table. `start === end` when there is none. */
export const findPointerTable = (bytes: ArrayLike<number>) => {
  const isPointer = (position: number) => {
    const value = word(bytes, position);
    return value >= MAPS_MIN && value < MAPS_MAX;
  };
  const limit = Math.min(bytes.length - 1, MAPS_MIN);

  let start = POINTER_TABLE_REFERENCE;
  while (start < limit && !isPointer(start)) start += 2;
  if (start >= limit) return { start: 0, end: 0 };
  while (start >= 2 && isPointer(start - 2)) start -= 2;

  let end = start;
  for (let p = start, gap = 0; gap <= POINTER_TABLE_GAP; p += 2) {
    if (p + 1 >= bytes.length) break;
    if (isPointer(p)) {
      end = p + 2;
      gap = 0;
    } else {
      gap++;
    }
  }
  return { start, end };
};

/** Address of every map, sorted and without repeats. */
export const getMapTablesAddress = (bytes: ArrayLike<number>) => {
  const { start, end } = findPointerTable(bytes);
  const addresses = new Set<number>();
  for (let p = start; p < end; p += 2) {
    const address = word(bytes, p);
    // A pointer into the table itself is not a map.
    if (address >= end && address < MAPS_MAX) addresses.add(address);
  }
  return [...addresses].sort((a, b) => a - b);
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

  return maps;
};

// Where the 16 bit checksum is stored. The part number follows it.
const checksumLocation = (buffer: Uint8Array) =>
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
