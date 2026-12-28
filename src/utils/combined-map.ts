import { EcuMap, MapCategories } from "../models/map";
import { readFirmwareCoding } from "./firmware-usage";
import { roleAt } from "./map-roles";

export interface MapPair {
  low: EcuMap;
  high: EcuMap;
  active: boolean;
  name: string;
}

// Compare encoded breakpoints. The display conversion rounds some loads together.
export function compatibleAxes(low: EcuMap, high: EcuMap) {
  return (
    low.xAxis.rawValues.join() === high.xAxis.rawValues.join() &&
    [low.xAxis, low.yAxis, high.yAxis].every((axis) =>
      axis.rawValues.every((delta) => delta > 0)
    ) &&
    low.yAxis.rawValues.at(-1) ===
      high.yAxis.rawValues.reduce((a, b) => a + b, 0)
  );
}

// The general tracer cannot resolve 173/705. Match the reviewed stored coding,
// selector paths and pointers, allowing edits to calibration payloads and checksum.
function stock173(bytes: Uint8Array) {
  if (bytes.length !== 0x8000) return false;
  const signatures: [number, string][] = [
    [0x1f02, "3337313030323136323035303735353337363231"],
    [0x2124, "12776f02334a1277af0233c9"],
    [0x213c, "1278790235c312791b023758"],
    [0x776f, "75734975744078bae620e51a78bbe620e70a9044ab7575417576a422"],
    [
      0x77af,
      "78bae678bb20e52720e312e620e7077575417576f8227575417576fc22e620e70775754275760022",
    ],
    [
      0x7879,
      "75734875747078bae678bb86f020e56720f73c90442720f52520e31120e1077575407576082275754075762222",
    ],
    [0x791b, "78bae620e51478bbe620e70775754175767422"],
    [0x33c9, "740d93b5400050047a0080027a02"],
    [0x33f9, "120400204b0512"],
    [0x3758, "7a00740093b5400040010a120400"],
    [0x4174, "9597"],
    [0x4200, "53ff59"],
    [0x4904, "514451be"],
    [0x4992, "596959e35a7f5af9"],
  ];
  for (const [at, hex] of signatures)
    for (let i = 0; i < hex.length; i += 2)
      if (bytes[at + i / 2] !== parseInt(hex.slice(i, i + 2), 16)) return false;
  const coding = readFirmwareCoding(bytes);
  return coding?.variant === 0xc8 && coding.options === 0x5e;
}

/** Only pair main part-load slots fed by the same selector list and lookup call. */
export function findMapPairs(maps: EcuMap[], bytes: Uint8Array): MapPair[] {
  const candidates = maps.filter(
    (m) =>
      m.structureEvidence === "exact-span" &&
      m.xAxis.isRPM &&
      m.yAxis.isLoad &&
      m.xAxis.count >= 12 &&
      m.yAxis.count >= 6 &&
      (m.converter.name === "Ignition" || m.converter.name === "AFR")
  );
  const pairs: MapPair[] = [];
  function add(
    low: EcuMap | undefined,
    high: EcuMap | undefined,
    active: boolean
  ) {
    if (
      !low ||
      !high ||
      low === high ||
      low.category !== high.category ||
      low.converter !== high.converter ||
      !compatibleAxes(low, high)
    )
      return;
    const name =
      low.category === MapCategories.Ignition ? "Ignition" : "Injection";
    const existing = pairs.find((p) => p.low === low && p.high === high);
    if (existing) existing.active ||= active;
    else pairs.push({ low, high, active, name });
  }
  if (stock173(bytes)) {
    const at = (address: number) =>
      candidates.find((m) => m.address === address);
    add(at(0x51be), at(0x5144), true);
    add(at(0x5af9), at(0x5969), true);
    return pairs;
  }
  for (const high of candidates) {
    for (const slot of high.usage?.selection.slots ?? []) {
      if (slot.slot !== 0) continue;
      for (const site of slot.callSites) {
        const role = roleAt(bytes, site);
        if (
          !role ||
          role.name ||
          role.suffix ||
          role.category !== high.category
        )
          continue;
        for (const low of candidates) {
          if (
            low.usage?.selection.slots.some(
              (s) =>
                s.list === slot.list &&
                s.pointerBase === slot.pointerBase &&
                (s.slot === 1 || s.slot === 2) &&
                s.callSites.includes(site)
            )
          )
            add(low, high, slot.active);
        }
      }
    }
  }
  // A source tab must identify a unique partner.
  return pairs.filter(
    (pair) =>
      !pairs.some(
        (p) => p !== pair && (p.low === pair.low || p.high === pair.high)
      )
  );
}

export interface GridTarget {
  map: EcuMap;
  index: number;
  linked?: { map: EcuMap; index: number };
}

/** A grid cell is one edit target, except where the banks disagree. */
export function gridRows(map: EcuMap, pair?: MapPair) {
  const low = pair?.low ?? map;
  const high = pair?.high;
  const seam = low.yAxis.count - 1;
  const rows = seam + (high?.yAxis.count ?? 1);
  return Array.from({ length: rows }, (_, row) => {
    const source = high && row > seam ? high : low;
    const index = source === low ? row : row - seam;
    const linked = high && row === seam ? { map: high, index: 0 } : undefined;
    const cells = Array.from(
      { length: map.xAxis.count },
      (_, col): GridTarget[] => {
        const cell = { map: source, index: col * source.yAxis.count + index };
        if (!linked) return [cell];
        const other = { map: linked.map, index: col * linked.map.yAxis.count };
        return source.rawValues[cell.index] === other.map.rawValues[other.index]
          ? [{ ...cell, linked: other }]
          : [cell, other];
      }
    );
    return {
      axis: { map: source, index, linked },
      load: source.yAxis.values[index],
      bank: !high ? "" : linked ? "Both" : source === low ? "Low" : "High",
      cells,
    };
  });
}
