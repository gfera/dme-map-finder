import type { EcuMap } from "../models/map";
import {
  analyzeFirmwareUsage,
  type FirmwareCoding,
  type MapUse,
} from "./firmware-usage";
import { attachRoles } from "./map-roles";
import { attachRuntimeConditions } from "./map-runtime";

export interface MapUsage {
  coding: FirmwareCoding;
  selection: MapUse;
}

export const usageLabel = (usage?: MapUsage) =>
  !usage
    ? "Selection unresolved"
    : usage.selection.status === "active"
    ? "Coding path found"
    : usage.selection.status === "inactive-variant"
    ? "Other coding branch"
    : "No selector recovered";

const hex = (n: number) => "0x" + n.toString(16).padStart(4, "0");
export const describeUsage = (usage?: MapUsage) => {
  if (!usage) return "Map selection has not been recovered for this table.";
  const { coding, selection } = usage;
  const codingText = `Stored coding ${hex(coding.variant)} / ${hex(
    coding.options
  )} at ${hex(coding.recordAddress)}.`;
  const conclusion =
    selection.status === "active"
      ? "Static analysis finds a selector path compatible with this ROM's stored coding. This does not establish that the map is currently running."
      : selection.status === "inactive-variant"
      ? "Recovered selector paths to this table require another coding branch. Selection under the stored coding was not found; this is not proof the table is unreachable."
      : "No recovered selector points here. Indirect, missing or unsupported code can still use this table.";
  return `${codingText} ${conclusion} Runtime enable conditions, external coding overrides and unmodeled state may change selection.`;
};

/** Enrich display metadata only. Failure must never hide maps or block loading. */
export const attachMapUsage = (
  maps: EcuMap[],
  bytes: ArrayLike<number>,
  table: Parameters<typeof analyzeFirmwareUsage>[1]
) => {
  maps.forEach((map) => {
    map.usage = undefined;
    map.runtimeUse = undefined;
  });
  try {
    const result = analyzeFirmwareUsage(bytes, table);
    if (!result) return null;
    maps.forEach((map) => {
      const selection = result.uses.get(map.address);
      if (selection && (map.structureEvidence || map.isAxis))
        map.usage = { coding: result.coding, selection };
    });
    attachRoles(maps, bytes);
    attachRuntimeConditions(maps, bytes);
    return result;
  } catch {
    return null;
  }
};
