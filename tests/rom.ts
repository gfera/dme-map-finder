import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  extractMaps,
  findPointerTables,
  getMapTablesAddress,
} from "../src/utils/map-base";
import { attachMapUsage } from "../src/utils/map-usage";
import { findRevLimiter } from "../src/utils/rev-limiter";
import { findAFMMaps } from "../src/utils/afm";
import { findIdleOverrides } from "../src/utils/idle-overrides";

export const readRom = (file: string) => {
  const path = fileURLToPath(new URL(`./fixtures/${file}`, import.meta.url));
  const data = readFileSync(path);
  const buffer = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return { buffer, bytes: Array.from(buffer) };
};

/** Everything the app finds in a ROM, in the order the store does. */
export const analyze = (file: string) => {
  const { buffer, bytes } = readRom(file);
  const addresses = getMapTablesAddress(bytes);
  const maps = extractMaps(bytes, addresses);
  attachMapUsage(maps, buffer, findPointerTables(buffer)[0]);
  const revLimiters = findRevLimiter(buffer);
  const afm = findAFMMaps(buffer);
  return {
    buffer,
    bytes,
    addresses,
    maps,
    revLimiters,
    afm,
    all: [...maps, ...revLimiters, ...afm, ...findIdleOverrides(buffer)],
  };
};

/**
 * What each sample ROM must produce. If you change the detection on purpose, update these
 * numbers in the same commit and say why in the message.
 */
export const ROMS = [
  {
    file: "318i_175_soft1267356378.bin",
    partNumber: "0261200175",
    checksum: "7f2f",
    pointerTable: [0x45c0, 0x46ec],
    pointers: 145,
    axisMaps: 52,
    revLimiter: 6510,
    total: 202,
  },
  {
    file: "bertone.bin",
    partNumber: "0261200987",
    checksum: "2bdb",
    pointerTable: [0x45d0, 0x471a],
    pointers: 159,
    axisMaps: 50,
    revLimiter: 6209,
    total: 216, // Includes the two idle override scalars.
  },
  {
    file: "m42b18_070.bin",
    partNumber: "0261200990",
    checksum: "56a3",
    pointerTable: [0x4600, 0x475c],
    pointers: 168,
    axisMaps: 40,
    revLimiter: 6602,
    total: 213,
  },
  {
    file: "m43b18_661.bin",
    partNumber: "0261203661",
    checksum: "d2cf",
    pointerTable: [0x4510, 0x46be],
    pointers: 210,
    axisMaps: 34,
    revLimiter: undefined, // 64K layout: the limiter is not located yet
    total: 247,
  },
  {
    file: "m43b18_982.bin",
    partNumber: "0261203277",
    checksum: "8a66",
    pointerTable: [0x4590, 0x46f8],
    pointers: 174,
    axisMaps: 36,
    revLimiter: 6209,
    total: 215,
  },
];
