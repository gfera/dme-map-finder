import { findDescriptor } from "./map-descriptors";

export const MAX_AXIS_COUNT = 32;

export interface MapLayout {
  xCount: number;
  yCount: number;
  size: number;
  evidence: "exact-span" | "terminal-descriptors";
}

/** Validate before slicing: truncated arrays must never become valid maps. */
const axisCount = (bytes: ArrayLike<number>, address: number) => {
  const count = bytes[address + 1];
  if (count < 2 || count > MAX_AXIS_COUNT || !Number.isInteger(count)) return 0;
  if (address + 2 + count > bytes.length) return 0;
  let sum = 0;
  for (let i = address + 2; i < address + 2 + count; i++) sum += bytes[i];
  // Duplicate breakpoints occur in the fixtures; zero deltas are legal.
  return sum > 0 && sum <= 256 ? count : 0;
};

/** Structure is evidence for boundaries, not for the meaning of the data. */
export const readMapLayout = (
  bytes: ArrayLike<number>,
  address: number,
  span: number
): MapLayout | null => {
  if (!Number.isInteger(address) || address < 0 || address + 2 > bytes.length)
    return null;
  if (span !== Infinity && (!Number.isInteger(span) || span <= 0)) return null;
  const xCount = axisCount(bytes, address);
  if (!xCount) return null;
  const size1D = 2 + 2 * xCount;
  if (address + size1D > bytes.length) return null;
  const yAddress = address + 2 + xCount;
  const yCount = axisCount(bytes, yAddress);
  const size2D = 4 + xCount + yCount + xCount * yCount;
  const fits2D = yCount > 0 && address + size2D <= bytes.length;

  if (span === size1D)
    return { xCount, yCount: 1, size: size1D, evidence: "exact-span" };
  if (fits2D && span === size2D)
    return { xCount, yCount, size: size2D, evidence: "exact-span" };
  // A finite boundary is authoritative: do not rescue a mismatch with a familiar descriptor.
  if (span !== Infinity || !findDescriptor(bytes[address]).known) return null;
  if (fits2D && findDescriptor(bytes[yAddress]).known)
    return { xCount, yCount, size: size2D, evidence: "terminal-descriptors" };
  return { xCount, yCount: 1, size: size1D, evidence: "terminal-descriptors" };
};
