import { EcuMap } from "../../src/models/map";
import { findPointerTables } from "../../src/utils/map-base";

// Research helpers only: instruction-shaped bytes are leads, not proof that a
// path executes. Do not use these results to rename maps or generate XDF units.
const word = (bytes: Uint8Array, at: number) =>
  (bytes[at] << 8) | bytes[at + 1];
const matches = (bytes: Uint8Array, at: number, pattern: number[]) =>
  at >= 0 &&
  at + pattern.length <= bytes.length &&
  pattern.every((value, i) => value === bytes[at + i]);

export const periodReaders = (bytes: Uint8Array) => {
  const readers: {
    address: number;
    mantissaOffset: number;
    alternateOffset: number | null;
    exponentOffset: number;
    stateBit: number | null;
  }[] = [];
  for (let at = 0; at + 13 <= bytes.length; at++) {
    // MOV A,#exponentOffset; MOVC; CJNE A,3Eh,...
    if (bytes[at] !== 0x74 || !matches(bytes, at + 2, [0x93, 0xb5, 0x3e]))
      continue;
    if (
      bytes[at + 5] === 6 &&
      bytes[at + 6] === 0x74 &&
      matches(bytes, at + 8, [0x93, 0xb5, 0x3d, 0, 0xb0, 0x38]) &&
      bytes[at + 1] === bytes[at + 7] + 1
    ) {
      readers.push({
        address: at,
        mantissaOffset: bytes[at + 7],
        alternateOffset: null,
        exponentOffset: bytes[at + 1],
        stateBit: null,
      });
    }
    // 64K: the state bit selects one of two period mantissas. Its meaning
    // must be traced separately; this is not evidence of restart hysteresis.
    if (
      bytes[at + 5] === 0x11 &&
      matches(bytes, at + 6, [0x30, 0x4b, 8, 0x74]) &&
      matches(bytes, at + 11, [0x93, 0xb5, 0x3d, 0, 0x80, 6, 0x74]) &&
      matches(bytes, at + 19, [0x93, 0xb5, 0x3d, 0, 0xb0, 0x38]) &&
      bytes[at + 10] === bytes[at + 18] + 1 &&
      bytes[at + 1] === bytes[at + 18] + 2
    ) {
      readers.push({
        address: at,
        mantissaOffset: bytes[at + 18],
        alternateOffset: bytes[at + 10],
        exponentOffset: bytes[at + 1],
        stateBit: 0x4b,
      });
    }
  }
  return readers;
};

export const researchPeriodBanks = (bytes: Uint8Array) => {
  if (bytes.length !== 0x8000 && bytes.length !== 0x10000) return [];
  const results = [];
  for (const reader of periodReaders(bytes)) {
    if ((reader.alternateOffset === null) !== (bytes.length === 0x8000))
      continue;
    for (const tail of [
      [0xd0, 0xe0, 0xe8, 0x22],
      [0xd0, 0xe0, 0x22],
    ]) {
      const stride = 3 + tail.length;
      for (let at = 0; at + stride * 2 <= bytes.length; at++) {
        if (
          bytes[at] !== 0x90 ||
          !matches(bytes, at + 3, tail) ||
          bytes[at + stride] !== 0x90 ||
          !matches(bytes, at + stride + 3, tail)
        )
          continue;
        const bases = [word(bytes, at + 1), word(bytes, at + stride + 1)];
        const banks = bases.map((base) => {
          const address = base + reader.mantissaOffset;
          const exponentAddress = base + reader.exponentOffset;
          const start = address - (reader.alternateOffset === null ? 7 : 10);
          if (
            exponentAddress >= bytes.length ||
            !matches(bytes, start, [255, 255, 2, 1, 1])
          )
            return null;
          const exponent = bytes[exponentAddress];
          const rpm = (raw: number) =>
            Math.round(7500000 / (raw * 2 ** exponent));
          const primaryRpm = rpm(bytes[address]);
          const alternateAddress =
            reader.alternateOffset === null
              ? null
              : base + reader.alternateOffset;
          const alternateRpm =
            alternateAddress === null ? null : rpm(bytes[alternateAddress]);
          if (
            primaryRpm < 1000 ||
            primaryRpm > 12000 ||
            (alternateRpm !== null &&
              (alternateRpm < 1000 || alternateRpm > 12000))
          )
            return null;
          return {
            base,
            address,
            exponentAddress,
            exponent,
            raw: bytes[address],
            primaryRpm,
            alternateAddress,
            alternateRaw:
              alternateAddress === null ? null : bytes[alternateAddress],
            alternateRpm,
          };
        });
        if (banks.every((bank) => bank !== null) && bases[0] !== bases[1]) {
          results.push({
            helper: at,
            reader,
            banks,
            evidence:
              "Matching reader and bank-loader signatures; call-path reachability is not established by this scanner.",
            restartThresholdConfirmed: false,
          });
        }
      }
    }
  }
  return results;
};

/**
 * Reconstruct one lookup through the selector indirection used by the 0x0400
 * routine in the 64K fixture. Bases/slot are explicit analyst inputs, not guesses.
 */
export const resolveSelectors = (
  bytes: Uint8Array,
  pointerBase: number,
  selectorBase: number,
  count: number
) => {
  const tables = findPointerTables(bytes);
  if (tables.length !== 1)
    throw new Error("Expected one validated pointer table");
  const table = tables[0];
  if (
    !Number.isInteger(pointerBase) ||
    pointerBase < table.start ||
    pointerBase >= table.end ||
    (pointerBase - table.start) % 2 !== 0 ||
    !Number.isInteger(selectorBase) ||
    selectorBase < 0 ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 256 ||
    selectorBase + count > bytes.length
  )
    throw new Error("Invalid selector range or pointer-table base");
  const data = Array.from(bytes);
  return Array.from({ length: count }, (_, slot) => {
    const selectorAddress = selectorBase + slot;
    const selector = bytes[selectorAddress];
    if (selector === 255)
      return { slot, selectorAddress, selector, disabled: true };
    const pointerAddress = pointerBase + (selector & 0xfe);
    if (pointerAddress + 1 >= table.end)
      throw new Error("Selector exceeds pointer table");
    const address = word(bytes, pointerAddress);
    const index = table.addresses.indexOf(address);
    if (index === -1)
      throw new Error("Selector does not reference a validated map");
    const next = table.addresses[index + 1];
    const map = EcuMap.detect(
      address,
      data,
      next === undefined ? Infinity : next - address
    );
    const twoDimensional = (selector & 1) !== 0;
    if (!map.isValid || twoDimensional !== map.yAxis.count > 1)
      throw new Error("Selector dimensionality contradicts map layout");
    return {
      slot,
      selectorAddress,
      selector,
      disabled: false,
      pointerAddress,
      address,
      dataAddress: map.dataAddress,
      name: map.name,
      dimensions: [map.xAxis.count, map.yAxis.count],
      descriptors: [
        map.xAxis.descriptor?.value,
        map.yAxis.descriptor?.value ?? null,
      ],
    };
  });
};

export const temperatureMapFamilies = (maps: EcuMap[], bytes: Uint8Array) => {
  const base = maps.filter((map) => !map.isAxis);
  return base
    .filter(
      (map) =>
        map.xAxis.isCoolant ||
        map.xAxis.isIAT ||
        map.yAxis.isCoolant ||
        map.yAxis.isIAT
    )
    .map((map) => {
      const encoded = Array.from(
        bytes.slice(map.address, map.dataAddress + map.rawValues.length)
      );
      const sameAxes = (other: EcuMap) =>
        other.xAxis.descriptor?.value === map.xAxis.descriptor?.value &&
        other.yAxis.descriptor?.value === map.yAxis.descriptor?.value &&
        JSON.stringify(other.xAxis.rawValues) ===
          JSON.stringify(map.xAxis.rawValues) &&
        JSON.stringify(other.yAxis.rawValues) ===
          JSON.stringify(map.yAxis.rawValues);
      return {
        address: map.address,
        dataAddress: map.dataAddress,
        name: map.name,
        dimensions: [map.xAxis.count, map.yAxis.count],
        descriptors: [
          map.xAxis.descriptor?.value,
          map.yAxis.descriptor?.value ?? null,
        ],
        rawRange: [map.minRawValue, map.maxRawValue],
        sameAxes: base
          .filter((other) => other !== map && sameAxes(other))
          .map((other) => other.address),
        identicalTables: base
          .filter(
            (other) =>
              other !== map &&
              sameAxes(other) &&
              other.rawValues.length === map.rawValues.length &&
              matches(bytes, other.address, encoded)
          )
          .map((other) => other.address),
      };
    });
};
