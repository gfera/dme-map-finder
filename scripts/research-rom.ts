import { attachMapUsage } from "../src/utils/map-usage";
// bun scripts/research-rom.ts tests/fixtures/*.bin
// bun scripts/research-rom.ts tests/fixtures/bertone.bin --selectors 0x4632 0x40ac 17
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  extractMaps,
  findPointerTables,
  isSupportedSize,
} from "../src/utils/map-base";
import {
  researchPeriodBanks,
  resolveSelectors,
  temperatureMapFamilies,
} from "./lib/rom-research";

const args = process.argv.slice(2);
const option = args.indexOf("--selectors");
const files = option === -1 ? args : args.slice(0, option);
const parameters = option === -1 ? [] : args.slice(option + 1).map(Number);
if (
  !files.length ||
  (option !== -1 && (files.length !== 1 || parameters.length !== 3))
) {
  console.error(
    "Usage: bun scripts/research-rom.ts <rom.bin> [...rom.bin] [--selectors <pointer-base> <selector-base> <count>]"
  );
  process.exitCode = 1;
} else {
  for (const file of files) {
    try {
      const bytes = new Uint8Array(readFileSync(file));
      if (!isSupportedSize(bytes.length))
        throw new Error("Expected a 32 KB or 64 KB ROM");
      const tables = findPointerTables(bytes);
      if (tables.length !== 1)
        throw new Error("Expected one validated pointer table");
      const maps = extractMaps(Array.from(bytes), tables[0].addresses);
      const usage = attachMapUsage(maps, bytes, tables[0]);
      console.log(
        JSON.stringify(
          {
            file,
            sha256: createHash("sha256").update(bytes).digest("hex"),
            addressSpace:
              "File offsets; 32K offsets below 0x2000 map to CPU addresses +0x8000. Internal CPU ROM is absent.",
            limits: [
              "Static research only; no emulator or bench validation.",
              "Identical tables and shared axes do not establish purpose or selection conditions.",
              "Period-to-RPM uses the existing 7,500,000 factor; alternate is not a confirmed restart threshold.",
            ],
            mapUsage: usage ? { coding: usage.coding, lists: usage.lists, maps: maps.filter((map) => !map.isAxis).map((map) => ({ address: map.address, dataAddress: map.dataAddress, name: map.name, usage: map.usage?.selection, runtimeConditions: map.runtimeUse })) } : null,
            periodBanks: researchPeriodBanks(bytes),
            temperatureFamilies: temperatureMapFamilies(maps, bytes),
            selectors:
              option === -1
                ? undefined
                : resolveSelectors(
                    bytes,
                    parameters[0],
                    parameters[1],
                    parameters[2]
                  ),
          },
          null,
          2
        )
      );
    } catch (error) {
      console.error(
        `${file}: ${error instanceof Error ? error.message : error}`
      );
      process.exitCode = 1;
    }
  }
}
