import type { EcuMap } from "../models/map";
import {
  analyzeFirmwareUsage,
  readFirmwareCoding,
  type FirmwareCoding,
  type FirmwareUsage,
} from "./firmware-usage";
import { findPointerTables } from "./map-base";

const AUTO = 0x02;
export const transmissionName = (variant: number) =>
  variant & AUTO ? "Automatic" : "Manual";
export const codingText = ({ variant, options }: FirmwareCoding) =>
  [variant, options]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();

// Match the BA.1 branch choosing the input mask, including the longer
// 64 KB helper that sets the selector address before returning.
export function transmissionCoding(bytes: Uint8Array) {
  const coding = readFirmwareCoding(bytes);
  if (!coding) return null;
  const { recordAddress: at, variant, options } = coding;
  if (
    ![0, 1, 2].every(
      (i) => bytes[at + i] === variant && bytes[at + 3 + i] === options
    )
  )
    return null;
  const signatures = [
    [
      0x78, 0xba, 0xe6, 0x20, 0xe1, 5, 0x75, 0x2e, 0xcf, 0x80, 3, 0x75, 0x2e,
      0xdf,
    ],
    [
      0x78, 0xba, 0xe6, 0x20, 0xe1, 10, 0x75, 0x2e, 0xcf, 0x75, 0x75, 0x40,
      0x75, 0x76, 2, 0x22, 0x75, 0x2e, 0xdf,
    ],
  ];
  return bytes.some(
    (v, i) =>
      v === 0x78 &&
      signatures.some((sig) => sig.every((b, j) => bytes[i + j] === b))
  )
    ? coding
    : null;
}

export function transmissionChanges(bytes: Uint8Array) {
  const coding = transmissionCoding(bytes);
  if (!coding) throw new Error("Transmission coding could not be verified.");
  return [0, 1, 2].map((i) => ({
    address: coding.recordAddress + i,
    before: coding.variant,
    after: coding.variant ^ AUTO,
  }));
}

export function compareTransmission(bytes: Uint8Array, current: FirmwareUsage) {
  const copy = bytes.slice();
  for (const { address, after } of transmissionChanges(bytes))
    copy[address] = after;
  const table = findPointerTables(copy)[0];
  const other = table && analyzeFirmwareUsage(copy, table);
  if (
    !other ||
    other.coding.recordAddress !== current.coding.recordAddress ||
    other.coding.variant !== (current.coding.variant ^ AUTO)
  )
    return null;
  return current.coding.variant & AUTO
    ? { manual: other, automatic: current }
    : { manual: current, automatic: other };
}

export type Comparison = NonNullable<ReturnType<typeof compareTransmission>>;

// Pair only unambiguous alternatives in the same selector family and slot.
export function transmissionRows(maps: EcuMap[], comparison: Comparison) {
  const exclusive = (a: FirmwareUsage, b: FirmwareUsage) =>
    maps.filter(
      (m) =>
        !m.isAxis &&
        a.uses.get(m.address)?.status === "active" &&
        b.uses.get(m.address)?.status === "inactive-variant"
    );
  const manual = exclusive(comparison.manual, comparison.automatic);
  const automatic = exclusive(comparison.automatic, comparison.manual);
  const siblings = (m: EcuMap) =>
    comparison.manual.uses.get(m.address)?.siblings ?? [];
  const paired = new Set<EcuMap>();
  const rows: { manual?: EcuMap; automatic?: EcuMap }[] = manual.map((m) => {
    const matches = automatic.filter((a) => siblings(m).includes(a.address));
    const [a] = matches;
    if (
      matches.length !== 1 ||
      manual.filter((other) => siblings(a).includes(other.address)).length !== 1
    )
      return { manual: m };
    paired.add(a);
    return { manual: m, automatic: a };
  });
  for (const a of automatic) if (!paired.has(a)) rows.push({ automatic: a });
  return rows;
}
