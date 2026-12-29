import { EcuMap, MapAxis, MapCategories } from "../models/map";
import type { ByteChange } from "./rom-editor";

// Names repeat across coding branches. Offsets are meaningful only within a layout.
const axisKey = (axis: MapAxis | null) => [
  axis?.count,
  axis?.descriptor?.value,
  axis?.descriptor?.converter?.xdfconverter,
];

const tableKey = (map: EcuMap) =>
  JSON.stringify([
    map.name,
    map.category,
    map.converter.name,
    map.converter.xdfconverter,
    axisKey(map.xAxis),
    axisKey(map.yAxis),
    axisKey(map.baseAxisMap),
  ]);

export function matchTables(
  maps: EcuMap[],
  reference: EcuMap[],
  sameLayout: boolean
) {
  const counts = new Map<string, number>();
  for (const map of maps) {
    const key = tableKey(map);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const byKey = new Map<string, EcuMap[]>();
  for (const map of reference) {
    const key = tableKey(map);
    const group = byKey.get(key) ?? [];
    group.push(map);
    byKey.set(key, group);
  }
  return new Map(
    maps.map((map) => {
      const key = tableKey(map);
      const candidates = byKey.get(key) ?? [];
      const exact =
        sameLayout &&
        candidates.find((other) => other.dataAddress === map.dataAddress);
      const unique =
        !sameLayout &&
        counts.get(key) === 1 &&
        candidates.length === 1 &&
        map.category !== MapCategories.Unknown;
      return [
        map.dataAddress,
        { candidates, selected: exact || (unique ? candidates[0] : undefined) },
      ];
    })
  );
}

export function compareTable(map: EcuMap, source: EcuMap) {
  if (tableKey(map) !== tableKey(source))
    throw new Error("Incompatible reference table.");
  const changes: ByteChange[] = [];
  const compare = (address: number, current: number[], reference: number[]) => {
    current.forEach((before, index) => {
      const after = reference[index];
      if (before !== after)
        changes.push({ address: address + index, before, after });
    });
  };
  compare(map.dataAddress, map.rawValues, source.rawValues);
  const dataCount = changes.length;
  for (const key of ["xAxis", "yAxis"] as const)
    compare(map[key].address + 2, map[key].rawValues, source[key].rawValues);
  return {
    source,
    changes,
    dataCount,
    axesDiffer: changes.length !== dataCount,
  };
}
