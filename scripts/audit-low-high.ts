// Read-only research. See docs/agents/low-high.md for the reviewed 173/705 paths.
import { createHash } from "node:crypto";
import { deepStrictEqual, ok } from "node:assert";
import { readFileSync } from "node:fs";
import { EcuMap } from "../src/models/map";
import {
  calcChecksum8Bit,
  extractMaps,
  findPointerTables,
  getChecksum,
} from "../src/utils/map-base";
import { attachMapUsage } from "../src/utils/map-usage";
import { readMapLayout } from "../src/utils/map-structure";
import { resolveSelectors } from "./lib/rom-research";

const stock =
  "665b857ed42ce50f5189e63a7de0993c7fb15c0cb42134a943308a19ca27bc78";
const haken =
  "cb56f6686bda83d6701337c7e65145371f24ad265a0024cac2778a029ea9c0af";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const hex = (n: number) => "0x" + n.toString(16).padStart(4, "0");

// Encode one isolated table, then recover both source grids from it.
// The last delta goes to 256, so only HIGH keeps its last delta.
function checkGrid(low: EcuMap, high: EcuMap) {
  const x = low.xAxis;
  const y = [...low.yAxis.rawValues.slice(0, -1), ...high.yAxis.rawValues];
  const block = [0x3b, x.count, ...x.rawValues, 0x40, y.length, ...y];
  for (let col = 0; col < x.count; col++) {
    const l = col * low.yAxis.count;
    const h = col * high.yAxis.count;
    block.push(...low.rawValues.slice(l, l + low.yAxis.count - 1));
    block.push(...high.rawValues.slice(h, h + high.yAxis.count));
  }
  const merged = EcuMap.detect(0, block, block.length);
  ok(merged.isValid);
  for (const source of [low, high]) {
    const offset = source === low ? 0 : low.yAxis.count - 1;
    const rows = source.yAxis.count;
    deepStrictEqual(merged.xAxis.values, source.xAxis.values);
    deepStrictEqual(
      merged.yAxis.values.slice(offset, offset + rows),
      source.yAxis.values
    );
    const recovered = x.values.flatMap((_, col) => {
      const start = col * y.length + offset;
      return merged.rawValues.slice(start, start + rows);
    });
    deepStrictEqual(recovered, source.rawValues);
  }
  return { columns: x.count, rows: y.length, bytes: block.length };
}

// A shared endpoint can be discarded only when the raw columns agree.
function inspectPair(high: EcuMap, low: EcuMap) {
  const pair = { high: hex(high.dataAddress), low: hex(low.dataAddress) };
  const axes = [high.xAxis, low.xAxis, high.yAxis, low.yAxis];
  if (
    axes.some((axis) => axis.rawValues.some((v) => !v)) ||
    high.xAxis.rawValues.join() !== low.xAxis.rawValues.join() ||
    low.yAxis.maxValue !== high.yAxis.minValue
  )
    return {
      ...pair,
      issue: "Expected identical RPM and one shared load endpoint",
    };

  const conflicts = high.xAxis.values.flatMap((rpm, col) => {
    const highRaw = high.rawValues[col * high.yAxis.count];
    const lowRaw = low.rawValues[(col + 1) * low.yAxis.count - 1];
    return highRaw === lowRaw ? [] : [{ rpm, lowRaw, highRaw }];
  });
  return {
    ...pair,
    sharedLoad: high.yAxis.minValue,
    conflicts,
    losslessGrid: conflicts.length ? null : checkGrid(low, high),
  };
}

function audit(bytes: Buffer) {
  const tables = findPointerTables(bytes);
  if (tables.length !== 1)
    throw new Error("Expected one validated pointer table");
  const maps = extractMaps([...bytes], tables[0].addresses);
  const base = maps.filter((m) => !m.isAxis && m.xAxis.isRPM && m.yAxis.isLoad);
  if (hash(bytes) === stock) {
    // The generic tracer cannot resolve this firmware. Never reuse these
    // hand-traced selector lists on another revision or coding.
    const paths: [string, number, number, number][] = [
      ["Fuel", 0x4870, 0x4174, 1],
      ["Advance", 0x4940, 0x4200, 2],
    ];
    return paths.map(([role, section, list, lowSlot]) => {
      const slots = resolveSelectors(bytes, section, list, lowSlot + 1);
      const get = (i: number) => {
        const map = base.find((m) => m.address === slots[i].address);
        if (!map) throw new Error("Missing RPM/load map");
        return map;
      };
      return { role, list: hex(list), ...inspectPair(get(0), get(lowSlot)) };
    });
  }
  if (!attachMapUsage(maps, bytes, tables[0]))
    throw new Error("Unresolved selector lists");

  // Candidate pairs only. Require a common lookup in the same coding branch.
  const groups = new Map<string, Map<string, EcuMap>>();
  for (const map of base) {
    const match = /^(Fuel|Advance) (High|Low) \(/.exec(map.name);
    if (!match) continue;
    for (const slot of map.usage?.selection.slots ?? []) {
      if (!slot.active) continue;
      for (const site of slot.callSites) {
        const key = [match[1], hex(slot.list), hex(site)].join(" ");
        const group = groups.get(key) ?? new Map<string, EcuMap>();
        group.set(match[2] + slot.slot, map);
        groups.set(key, group);
      }
    }
  }
  return [...groups].flatMap(([roleListCall, group]) => {
    const high = group.get("High0");
    const low = group.get("Low1") ?? group.get("Low2");
    return high && low && group.size === 2
      ? [{ roleListCall, ...inspectPair(high, low) }]
      : [];
  });
}

// Inspect four specific destinations independently of the normal loader.
// Never accept an arbitrary file with holes as a valid pointer table.
function compare(original: Buffer, modified: Buffer) {
  const [table] = findPointerTables(original);
  const pointers = Array.from(
    { length: (table.end - table.start) / 2 },
    (_, i) => table.start + i * 2
  );
  const targets = pointers.map((p) => modified.readUInt16BE(p));
  const unique = [...new Set(targets)].sort((a, b) => a - b);
  const invalid = unique.filter(
    (at, i) =>
      !readMapLayout(
        modified,
        at,
        i + 1 < unique.length ? unique[i + 1] - at : Infinity
      )
  );
  return {
    changedBytes: modified.filter((v, i) => v !== original[i]).length,
    stored: getChecksum(modified),
    calculated: calcChecksum8Bit(modified),
    changedPointers: pointers.filter(
      (p, i) => original.readUInt16BE(p) !== targets[i]
    ).length,
    uniqueBefore: table.addresses.length,
    uniqueAfter: unique.length,
    failedLayouts: invalid.map(hex),
    maps: [0x5150, 0x5260, 0x5969, 0x5aa0].map((at) => {
      const map = EcuMap.detect(at, [...modified], Infinity);
      if (!map.isValid) throw new Error("Unexpected HakenTT layout");
      return {
        header: hex(at),
        data: hex(map.dataAddress),
        pointers: pointers.filter((_, i) => targets[i] === at).map(hex),
        dimensions: [map.xAxis.count, map.yAxis.count],
        rpm: map.xAxis.values,
        load: map.yAxis.values.map((v) => +v.toFixed(2)),
      };
    }),
  };
}

const files = process.argv.slice(2);
if (!files.length)
  throw new Error("Usage: bun scripts/audit-low-high.ts <rom.bin> [...]");
const inputs = files.map((file) => ({ file, bytes: readFileSync(file) }));
const original = inputs.find(({ bytes }) => hash(bytes) === stock);
for (const { file, bytes } of inputs) {
  try {
    if (hash(bytes) === haken) {
      if (!original)
        throw new Error("Include the original stock173.bin for comparison");
      console.log(
        JSON.stringify(
          { file, comparison: compare(original.bytes, bytes) },
          null,
          2
        )
      );
    } else
      console.log(JSON.stringify({ file, candidates: audit(bytes) }, null, 2));
  } catch (error) {
    console.error(file, error);
    process.exitCode = 1;
  }
}
