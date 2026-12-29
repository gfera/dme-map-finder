import { EcuMap, MapAxis, MapCategories } from "../models/map";
import type { ByteChange } from "./rom-editor";

// Names repeat across coding branches. Offsets are meaningful only within a layout.
const axisKey = (axis: MapAxis | null) => [
  !!axis?.rawValues.length,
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

const shapeKey = (map: EcuMap) => `${map.xAxis.count}×${map.yAxis.count}`;
const sameShape = (map: EcuMap, source: EcuMap) =>
  shapeKey(map) === shapeKey(source);

export function matchTables(
  maps: EcuMap[],
  reference: EcuMap[],
  sameLayout: boolean
) {
  const counts = new Map<string, number>();
  const shapeCounts = new Map<string, number>();
  for (const map of maps) {
    const key = tableKey(map);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const shape = key + shapeKey(map);
    shapeCounts.set(shape, (shapeCounts.get(shape) ?? 0) + 1);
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
      const sameSize = candidates.filter((other) => sameShape(map, other));
      const known = !sameLayout && map.category !== MapCategories.Unknown;
      let selected = exact || undefined;
      if (
        known &&
        sameSize.length === 1 &&
        shapeCounts.get(key + shapeKey(map)) === 1
      )
        selected = sameSize[0];
      else if (known && counts.get(key) === 1 && candidates.length === 1)
        selected = candidates[0];
      return [map.dataAddress, { candidates, selected }];
    })
  );
}

export function compareTable(map: EcuMap, source: EcuMap) {
  if (tableKey(map) !== tableKey(source))
    throw new Error("Incompatible reference table.");
  const shapeMatches = sameShape(map, source);
  const changes: ByteChange[] = [];
  if (!shapeMatches)
    return {
      source,
      sameShape: false,
      changes,
      dataCount: 0,
      axesDiffer: true,
      different: true,
    };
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
    sameShape: true,
    different: changes.length > 0,
    changes,
    dataCount,
    axesDiffer: changes.length !== dataCount,
  };
}
