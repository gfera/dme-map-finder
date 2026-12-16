// Usage: bun scripts/analyze-rom.ts tests/fixtures/*.bin
import { readFileSync } from "node:fs";
import { MapCategories } from "../src/models/map";
import { findAFMBlocks, findAFMMaps } from "../src/utils/afm";
import {
  calcChecksum8Bit,
  extractMaps,
  findPartNumber,
  findPointerTables,
  getChecksum,
  isSupportedSize,
} from "../src/utils/map-base";
import { findRevLimiter } from "../src/utils/rev-limiter";

const hex = (value: number) => `0x${value.toString(16).padStart(4, "0")}`;
const files = process.argv.slice(2);
if (!files.length) {
  console.error("Usage: bun scripts/analyze-rom.ts <rom.bin> [...rom.bin]");
  process.exitCode = 1;
}
for (const file of files) {
  try {
    const buffer = new Uint8Array(readFileSync(file));
    if (!isSupportedSize(buffer.length))
      throw new Error("Expected a 32 KB or 64 KB ROM");
    const tables = findPointerTables(buffer);
    const addresses = tables.length === 1 ? tables[0].addresses : [];
    const maps = extractMaps(Array.from(buffer), addresses);
    const base = maps.filter((map) => !map.isAxis);
    const afmBlocks = findAFMBlocks(buffer);
    const afm = findAFMMaps(buffer);
    const limiters = findRevLimiter(buffer);
    const warnings = [
      "Map names and conversions remain firmware-family heuristics; structural evidence does not prove purpose.",
      "The terminal map has no next-pointer boundary and relies on known descriptors.",
    ];
    if (tables.length !== 1) {
      warnings.push(
        `Expected one validated pointer table; found ${tables.length}. The app rejects this ROM.`
      );
      process.exitCode = 1;
    }
    if (afmBlocks.length !== 1)
      warnings.push(
        `Expected one referenced AFM block; found ${afmBlocks.length}. AFM omitted.`
      );
    if (!limiters.length)
      warnings.push(
        "No unambiguous supported 32K limiter pair; limiters omitted."
      );
    console.log(
      JSON.stringify(
        {
          file,
          size: buffer.length,
          partNumber: findPartNumber(buffer),
          checksum: {
            stored: getChecksum(buffer),
            calculated: calcChecksum8Bit(buffer),
          },
          pointerTables: tables.map((table) => ({
            start: hex(table.start),
            end: hex(table.end),
            setupReferences: table.references.map(hex),
            pointers: table.addresses.length,
          })),
          counts: {
            base: base.length,
            axes: maps.length - base.length,
            exactSpans: base.filter(
              (map) => map.structureEvidence === "exact-span"
            ).length,
            terminal: base.filter(
              (map) => map.structureEvidence === "terminal-descriptors"
            ).length,
            afm: afm.length,
            limiters: limiters.length,
            total: maps.length + afm.length + limiters.length,
          },
          afmBlocks: afmBlocks.map((block) => ({
            address: hex(block.address),
            helperReferences: block.references.map(hex),
          })),
          limiters: limiters.map((map) => ({
            address: hex(map.dataAddress),
            rpm: map.values[0],
            evidence: "32K signature pair and plausible RPM; heuristic",
          })),
          maps: base.map((map) => ({
            address: hex(map.address),
            dataAddress: hex(map.dataAddress),
            dimensions: [map.xAxis.count, map.yAxis.count],
            name: map.name,
            structure: map.structureEvidence,
            classification: map.classificationAmbiguous
              ? "ambiguous: ignition or fuel"
              : map.category === MapCategories.Unknown
              ? "unknown"
              : "heuristic",
          })),
          warnings,
        },
        null,
        2
      )
    );
  } catch (error) {
    console.error(`${file}: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
