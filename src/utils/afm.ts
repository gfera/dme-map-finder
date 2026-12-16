import { EcuMap, MapCategories } from "../models/map";
import { findPattern } from "./misc";

export const findAFMMaps = (buffer: Uint8Array, bytes: number[]): EcuMap[] => {
  // The three AFM tables are together, 13 bytes before the pattern 00 01 02.
  const location = findPattern(buffer, [0x00, 0x01, 0x02]);
  if (location <= 0) return [];

  const first = location - 13;
  const tables = [
    { name: "AFM Scale Factor", address: first, size: 8 },
    { name: "AFM 2", address: first + 8, size: 8 },
    { name: "AFM Voltage Transfer", address: first + 16, size: 32 },
  ];

  return tables.map(({ name, address, size }) => {
    const rawValues = bytes.slice(address, address + size);
    return EcuMap.fromValues({
      name,
      category: MapCategories.AFM,
      address,
      dataAddress: address,
      rawValues,
      values: [...rawValues],
    });
  });
};
