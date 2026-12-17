import { EcuMap, MapCategories } from "../models/map";

export interface AFMBlock {
  address: number;
  references: number[];
}

/**
 * The observed AFM format is 8 normalized mantissas, 8 signed exponents and
 * 32 fine samples. Its reconstructed 256-sample curve must increase smoothly,
 * including across segment boundaries. These are format checks, not flow calibration.
 */
const isAFMBlock = (buffer: Uint8Array, address: number) => {
  if (address < 0 || address + 48 > buffer.length) return false;
  const mantissas = buffer.subarray(address, address + 8);
  const exponents = Array.from(
    buffer.subarray(address + 8, address + 16),
    (value) => (value < 128 ? value : value - 256)
  );
  const fine = buffer.subarray(address + 16, address + 48);
  if (
    mantissas.some((value) => value < 128) ||
    fine.some((value) => value < 128)
  )
    return false;
  let previous = 0;
  for (let segment = 0; segment < 8; segment++) {
    for (const sample of fine) {
      const value = sample * mantissas[segment] * 2 ** exponents[segment];
      // Fixtures have ~1.8% steps. 10% allows rounding/tuning, not discontinuities.
      if (previous && (value <= previous || value / previous > 1.1))
        return false;
      previous = value;
    }
  }
  return true;
};

/** Decode MOV DPTR,#address; RET helpers, then validate their referenced data. */
export const findAFMBlocks = (buffer: Uint8Array): AFMBlock[] => {
  const blocks = new Map<number, AFMBlock>();
  for (let p = 0; p + 4 <= buffer.length; p++) {
    if (buffer[p] !== 0x90 || buffer[p + 3] !== 0x22) continue;
    const address = (buffer[p + 1] << 8) | buffer[p + 2];
    // A helper embedded in the proposed data is not independent evidence.
    if (p < address + 48 && p + 4 > address) continue;
    if (!isAFMBlock(buffer, address)) continue;
    const existing = blocks.get(address);
    if (existing) existing.references.push(p);
    else blocks.set(address, { address, references: [p] });
  }
  return [...blocks.values()];
};

export const findAFMMaps = (buffer: Uint8Array): EcuMap[] => {
  const blocks = findAFMBlocks(buffer);
  if (blocks.length !== 1) return [];
  const first = blocks[0].address;
  const tables = [
    { name: "AFM Scale Factor", address: first, size: 8 },
    { name: "AFM Segment Exponents", address: first + 8, size: 8 },
    { name: "AFM Voltage Transfer", address: first + 16, size: 32 },
  ];

  return tables.map(({ name, address, size }) => {
    const rawValues = Array.from(buffer.subarray(address, address + size));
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
