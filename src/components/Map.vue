<template>
  <article class="map-detail">
    <div class="map-heading">
      <div>
        <h1>{{ pair ? pair.name + " · LOW + HIGH" : map.name }}</h1>
        <p>
          <template v-if="!pair">
            <span class="mono">{{ map.dataAddressString }}</span><span>·</span>
          </template>
          {{ cols }} × {{ rows }}<span>·</span>{{ showRaw ? "Raw bytes" : valueUnit }}
        </p>
      </div>
      <div class="edit-actions">
        <UBadge
          size="xs"
          color="neutral"
          variant="outline"
        >
          {{ pair && !pair.active ? "Other coding branch" : info.confidence }}
        </UBadge>
        <UButton
          v-if="!pair"
          size="xs"
          color="neutral"
          variant="outline"
          :aria-expanded="showDetails"
          aria-controls="map-interpretation-details"
          @click="showDetails = !showDetails"
        >
          {{ showDetails ? "Hide details ▴" : "Map details ▾" }}
        </UButton>
      </div>
    </div>
    <section
      v-if="pair"
      class="map-interpretation pair-summary"
      aria-label="Combined map sources"
    >
      <div class="edit-actions">
        <UButton
          v-for="bank in (['low', 'high'] as const)"
          :key="bank"
          size="xs"
          color="neutral"
          variant="outline"
          @click="$emit('select-address', pair[bank].dataAddress)"
        >
          {{ bank.toUpperCase() }} · {{ pair[bank].dataAddressString }}
        </UButton>
        <span>{{ pair.active ? "Stored coding" : "Alternative coding" }}</span>
      </div>
      <p>Edits go to the original tables. Matching values at {{ pair.low.yAxis.maxValue }} ms and RPM breakpoints update both maps together.</p>
      <p
        v-if="conflicts"
        class="pair-warning"
      >
        {{ conflicts }} shared {{ conflicts === 1 ? "cell differs" : "cells differ" }}.
        Select LOW or HIGH in a highlighted cell to edit only that value.
      </p>
    </section>
    <section
      v-else-if="showDetails"
      id="map-interpretation-details"
      class="map-interpretation"
      aria-label="Map interpretation"
    >
      <p><strong>Purpose:</strong> {{ info.purpose }}</p>
      <p><strong>When it takes effect:</strong> {{ info.activation }}</p>
      <p><strong>Output units:</strong> {{ info.unit }}</p>
      <div
        class="map-interpretation-details"
      >
        <p v-if="info.temperatures.length">
          <strong>Temperature inputs:</strong>
          {{ info.temperatures.join(" + ") }}. {{ info.temperatureNote }}
        </p>
        <div class="map-usage">
          <p>
            <strong>Map selection: {{ info.selectionLabel }}</strong>
          </p>
          <p>{{ info.selection }}</p>
          <CodingMatrix
            v-if="map.usage && store.profiles"
            :usage="map.usage"
            :alternatives="alternatives"
            @select="$emit('select-address', $event)"
          />
          <details v-if="map.usage?.selection.slots.length">
            <summary>Selector references and alternative tables</summary>
            <p>
              Static analysis follows a supported subset of 8051 code and assumes
              the stored coding survives in RAM. In 32 KB dumps, CPU internal ROM
              is missing and its helper calls are assumed to preserve lookup
              state. A recovered call is evidence of a possible use, not a runtime
              observation. Slot numbers start at zero; addresses below are ROM
              file offsets.
            </p>
            <ul>
              <li
                v-for="slot in map.usage.selection.slots"
                :key="`${slot.list}-${slot.slot}`"
              >
                List {{ hex(slot.list) }} · slot {{ slot.slot }} ·
                {{
                  slot.active
                    ? "coding-compatible path found"
                    : "other coding branch"
                }}
                ·
                {{
                  slot.callSites.length
                    ? `lookup call(s): ${slot.callSites.map(hex).join(", ")}`
                    : "lookup call not recovered"
                }}
              </li>
            </ul>
            <p v-if="alternatives.length">
              Same selector role in other lists:
            </p>
            <div class="edit-actions">
              <UButton
                v-for="alternative in alternatives"
                :key="alternative.dataAddress"
                size="xs"
                color="neutral"
                variant="outline"
                @click="$emit('select-address', alternative.dataAddress)"
              >
                {{ alternative.dataAddressString }} ·
                {{ getMapInfo(alternative).selectionLabel }}
              </UButton>
            </div>
          </details>
        </div>
        <details>
          <summary>Identification evidence</summary>
          <p>{{ info.structure }}</p>
          <p>{{ info.evidence }}</p>
        </details>
      </div>
      <p>Table address <span class="mono">{{ map.addressString }}</span> · XDF data address <span class="mono">{{ map.dataAddressString }}</span></p>
    </section>
    <MapComparison
      v-if="store.reference && view !== 'AFM curve'"
      :address="map.dataAddress"
      :combined="!!pair"
      :table-view="view === 'Table'"
    />
    <div class="grid-toolbar">
      <div
        class="value-switch"
        aria-label="Visualization"
      >
        <UButton
          v-for="mode in modes"
          :key="mode"
          size="xs"
          :color="view === mode ? 'primary' : 'neutral'"
          :variant="view === mode ? 'solid' : 'ghost'"
          :aria-pressed="view === mode"
          @click="view = mode"
        >
          {{ mode }}
        </UButton>
      </div>
      <div
        v-if="view !== 'AFM curve'"
        class="axis-caption"
      >
        <span>X · {{ map.xAxis.label || "Index" }} {{ map.xAxis.descriptor?.unit }}</span>
        <span v-if="rows > 1">Y · {{ map.yAxis.label }} {{ map.yAxis.descriptor?.unit }}</span>
      </div>
      <div
        v-if="view !== 'AFM curve'"
        class="grid-controls"
      >
        <UButton
          v-if="view === 'Table' && cols * rows > 1"
          size="xs"
          color="neutral"
          variant="outline"
          @click="startEdit(grid[0].cells[0][0], undefined, { row: 0, col: 0 }, 'table')"
        >
          Adjust table
        </UButton>
        <UButton
          v-if="canCombine"
          size="xs"
          :variant="pair ? 'solid' : 'outline'"
          :aria-pressed="!!pair"
          @click="$emit('combine')"
        >
          LOW + HIGH
        </UButton>
        <UButton
          v-if="view === 'Table'"
          size="xs"
          color="neutral"
          :variant="heatmap ? 'soft' : 'ghost'"
          :aria-pressed="heatmap"
          @click="heatmap = !heatmap"
        >
          Heatmap
        </UButton>
        <div
          class="value-switch"
          aria-label="Value format"
        >
          <UButton
            size="xs"
            :color="!showRaw ? 'primary' : 'neutral'"
            :variant="!showRaw ? 'solid' : 'ghost'"
            :aria-pressed="!showRaw"
            :disabled="map.converter.name === 'Unknown'"
            @click="showRaw = false"
          >
            Converted
          </UButton><UButton
            size="xs"
            :color="showRaw ? 'primary' : 'neutral'"
            :variant="showRaw ? 'solid' : 'ghost'"
            :aria-pressed="showRaw"
            @click="showRaw = true"
          >
            Raw
          </UButton>
        </div>
      </div>
    </div>
    <AfmChart v-if="view === 'AFM curve'" />
    <MapChart
      v-else-if="view !== 'Table'"
      :mode="view"
      :map="map"
      :pair="pair"
      :raw="showRaw"
      :reference="comparison?.source"
      @edit-point="editPlotPoint"
      @clear-edit="editing = null"
    />
    <div
      v-else
      class="table-scroll"
      tabindex="0"
      aria-label="Calibration values, scroll to see all cells"
    >
      <table
        class="calibration-table"
        :class="{ 'combined-table': pair }"
      >
        <caption class="sr-only">
          {{
            pair ? pair.name + " LOW + HIGH" : map.name
          }},
          {{
            showRaw ? "raw bytes" : "converted values"
          }}. Columns:
          {{
            map.xAxis.label || "index"
          }}. Rows:
          {{
            map.yAxis.label || "single row"
          }}.
        </caption>
        <thead>
          <tr>
            <th scope="col">
              Y / X
            </th>
            <th
              v-for="col in cols"
              :key="col"
              scope="col"
            >
              <button
                v-if="map.xAxis.rawValues.length"
                class="cell-button"
                :aria-label="`Edit X breakpoint ${col}`"
                @click="startEdit(rpmTarget(col - 1), 'x')"
              >
                {{ map.xAxis.values[col - 1] }}
                <small
                  v-if="axisDifference('xAxis', col - 1)"
                  class="reference-value"
                >{{ comparison?.source.xAxis.values[col - 1] }}</small>
              </button>
              <template v-else>
                {{ map.xAxis.values[col - 1] }}
              </template>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(line, row) in grid"
            :key="row"
            :class="{ 'shared-row': line.bank === 'Both' }"
          >
            <th scope="row">
              <button
                v-if="map.yAxis.rawValues.length"
                class="cell-button"
                :aria-label="`Edit Y breakpoint ${row + 1} ${line.bank}`"
                @click="startEdit(line.axis, 'y')"
              >
                <small v-if="line.bank">{{ line.bank }}</small>
                {{ line.load }}
                <small
                  v-if="axisDifference('yAxis', row)"
                  class="reference-value"
                >{{ comparison?.source.yAxis.values[row] }}</small>
              </button>
              <template v-else>
                {{ line.load ?? "—" }}
              </template>
            </th>
            <td
              v-for="(cell, col) in line.cells"
              :key="col"
              :class="{ 'split-cell': cell.length > 1 }"
              :style="cell.length === 1 ? cellStyle(cell[0]) : {}"
            >
              <button
                v-for="target in cell"
                :key="target.map.dataAddress"
                class="cell-button"
                :class="{ 'cell-edited': isEdited(target), editing: isSelected(target, row, col) }"
                :aria-label="`Edit row ${row + 1}, column ${col + 1}: ${getValue(target)} ${bankName(target)}`"
                @click="startEdit(target, undefined, { row, col })"
              >
                <small v-if="cell.length > 1">{{ bankName(target) }}</small>
                {{ getValue(target) }}
                <small
                  v-if="referenceValue(target.index) !== undefined"
                  class="reference-value"
                >
                  {{ referenceValue(target.index) }}
                </small>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <form
      v-if="editing"
      ref="editor"
      class="cell-editor"
      @submit.prevent="apply"
    >
      <strong>{{ editTitle }}</strong>
      <p v-if="pair && scope === 'cell'">
        {{ bankName(editing.target) }}
        <span v-if="editAddresses"> · {{ editAddresses }}</span>
        <template v-if="editing.axis === 'y' && editing.target.linked">
          · Moving this breakpoint leaves the firmware switch threshold unchanged.
        </template>
      </p>
      <label v-if="editing.position && (cols > 1 || rows > 1)">
        Scope
        <select
          v-model="scope"
          @change="editValue = ''"
        >
          <option value="cell">Cell</option>
          <option
            v-if="cols > 1"
            value="row"
          >Row {{ editing.position.row + 1 }}</option>
          <option
            v-if="rows > 1"
            value="column"
          >Column {{ editing.position.col + 1 }}</option>
          <option value="table">Whole table</option>
        </select>
      </label>
      <label>
        Operation
        <select
          v-model="operation"
          @change="editValue = ''"
        >
          <option value="set">Set value</option>
          <option value="offset">Add / subtract</option>
          <option value="percent">Adjust by %</option>
        </select>
      </label>
      <UButton
        v-if="copyValue"
        size="xs"
        color="neutral"
        variant="outline"
        @click="useReference"
      >
        Copy reference · {{ copyValue.label }}
      </UButton>
      <p
        v-if="copyValue && comparison?.axesDiffer && !editing.axis"
        class="pair-warning"
      >
        Copy by position · Reference {{ coordinates(comparison.source, editing.target.index) }} → Working {{ coordinates(map, editing.target.index) }}. Breakpoints stay unchanged.
      </p>
      <label for="edit-format">Format</label>
      <select
        id="edit-format"
        :value="editing.format"
        @change="
          changeFormat(
            ($event.target as HTMLSelectElement).value as 'raw' | 'converted'
          )
        "
      >
        <option
          v-if="!pair || !editing.axis"
          value="raw"
        >
          Raw {{ editing.axis || map.isAxis ? "delta byte" : "byte" }}
        </option>
        <option
          v-if="editConverterKnown"
          value="converted"
        >
          Converted {{ editing.axis || map.isAxis ? "breakpoint" : "value" }}
        </option>
      </select>
      <label for="edit-value">{{ operation === "set" ? "New value" : operation === "offset" ? "Amount (+/−)" : "Percent (+/−)" }}</label>
      <input
        id="edit-value"
        v-model="editValue"
        type="number"
        step="any"
        required
      >
      <p v-if="operation === 'percent'">
        Multiplies each current value by 1 + percent / 100.
      </p>
      <p v-if="preview.result && 'count' in preview.result">
        {{ preview.result.count }} values selected · Stored {{ preview.result.min }}{{ preview.result.min === preview.result.max ? "" : " to " + preview.result.max }}
        · {{ preview.result.changes.length }} byte changes{{ preview.result.rounded ? " · Rounded to representable values" : "" }}.
      </p>
      <p v-else-if="preview.result">
        Stored value: <strong>{{ preview.result.storedValue }}</strong> ·
        {{ preview.result.changes.length }} byte {{ preview.result.changes.length === 1 ? "change" : "changes" }}{{
          preview.result.rounded
            ? " · Rounded to the nearest representable value"
            : ""
        }}.
      </p>
      <p
        v-if="preview.error"
        role="alert"
      >
        {{ preview.error }}
      </p>
      <p v-if="editing.axis || map.isAxis">
        Converted mode edits a breakpoint and re-encodes its neighboring deltas.
        <template v-if="!pair">
          Raw mode changes a delta and can move several breakpoints.
        </template>
      </p>
      <div class="edit-actions">
        <UButton
          type="submit"
          :disabled="!preview.result?.changes.length"
        >
          {{ scope === "cell" ? "Apply value" : "Apply adjustment" }}
        </UButton><UButton
          color="neutral"
          variant="ghost"
          @click="editing = null"
        >
          Cancel
        </UButton>
      </div>
    </form>
    <p
      v-if="editMessage"
      role="status"
    >
      {{ editMessage }}
    </p>
    <div
      v-if="view !== 'AFM curve'"
      class="grid-legend"
    >
      <span>{{ rows * cols + conflicts }} values <span class="footer-divider">/</span>
        {{ showRaw ? "Raw bytes" : valueUnit }}</span>
      <span v-if="view === 'Table'">Click a value or breakpoint to edit</span>
      <span
        v-if="heatmap && view === 'Table'"
        class="heat-scale"
      >{{ range.min }}<i />{{ range.max }}</span>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, nextTick, watch } from "vue";
import MapChart from "./MapChart.vue";
import AfmChart from "./AfmChart.vue";
import MapComparison from "./MapComparison.vue";
import UButton from "@nuxt/ui/components/Button.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import CodingMatrix from "./CodingMatrix.vue";
import { useMainStore } from "@/store";
import { getMapInfo } from "@/utils/map-info";
import type { EditRequest } from "@/utils/rom-editor";
import { type EcuMap, MapCategories } from "@/models/map";
import { gridRows, type MapPair, type GridTarget } from "@/utils/combined-map";
const props = defineProps<{ map: EcuMap; pair?: MapPair }>();
defineEmits<{ combine: []; "select-address": [address: number] }>();
const hex = (address: number) => "0x" + address.toString(16).padStart(4, "0");
const store = useMainStore();
const alternatives = computed(() =>
  store.mapGroups
    .flatMap((group) => group.items)
    .map(({ map }) => map)
    .filter(
      (map) =>
        !map.isAxis && props.map.usage?.selection.siblings.includes(map.address)
    )
);
const info = computed(() => getMapInfo(props.map));
const valueUnit = computed(() => info.value.unit);
const canCombine = computed(() =>
  store.pairs.some(({ low, high }) => low === props.map || high === props.map)
);
const grid = computed(() => gridRows(props.map, props.pair));
const rows = computed(() => grid.value.length);
const cols = computed(() => props.map.xAxis.count);
type View = "Table" | "2D" | "3D" | "AFM curve";
const modes = computed(() => {
  const views: View[] = ["Table"];
  if (cols.value > 1) views.push("2D");
  if (cols.value > 1 && rows.value > 1) views.push("3D");
  if (props.map.category === MapCategories.AFM && store.workingAfmCurve)
    views.push("AFM curve");
  return views;
});
const view = ref<View>("Table");
const comparison = computed(() =>
  props.pair ? undefined : store.comparisons.get(props.map.dataAddress)
);
const axisDifference = (axis: "xAxis" | "yAxis", index: number) => {
  const source = comparison.value?.sameShape
    ? comparison.value.source[axis]
    : undefined;
  const current = props.map[axis];
  return source && source.values[index] !== current.values[index];
};
const referenceValue = (index: number) => {
  const source = comparison.value?.sameShape
    ? comparison.value.source
    : undefined;
  if (!source) return;
  if (
    source.rawValues[index] !== props.map.rawValues[index] ||
    (!showRaw.value && source.values[index] !== props.map.values[index])
  )
    return getValue({ map: source, index });
};
const conflicts = computed(() =>
  grid.value.reduce(
    (n, line) => n + line.cells.filter((cell) => cell.length > 1).length,
    0
  )
);
const rpmTarget = (index: number): GridTarget =>
  props.pair
    ? { map: props.pair.low, index, linked: { map: props.pair.high, index } }
    : { map: props.map, index };
const bankName = (target: GridTarget) =>
  !props.pair
    ? ""
    : target.linked
    ? "LOW + HIGH"
    : target.map === props.pair.low
    ? "LOW"
    : "HIGH";

const editor = ref<HTMLFormElement>();
type Scope = "cell" | "row" | "column" | "table";
const scope = ref<Scope>("cell");
const operation = ref<NonNullable<EditRequest["operation"]>>("set");
const editing = shallowRef<{
  target: GridTarget;
  axis?: EditRequest["axis"];
  format: EditRequest["format"];
  position?: { row: number; col: number };
} | null>(null);
const isSelected = (target: GridTarget, row: number, col: number) => {
  if (!editing.value?.position) return false;
  switch (scope.value) {
    case "row":
      return editing.value.position.row === row;
    case "column":
      return editing.value.position.col === col;
    case "table":
      return true;
    default:
      return editing.value.target === target;
  }
};
const coordinates = (map: EcuMap, index: number) => {
  const x = map.xAxis.values[Math.floor(index / map.yAxis.count)];
  const y = map.yAxis.values[index % map.yAxis.count];
  return y === undefined ? `X ${x}` : `X ${x}, Y ${y}`;
};
const copyValue = computed(() => {
  if (!editing.value || !comparison.value?.sameShape || scope.value !== "cell")
    return undefined;
  const {
    axis,
    target: { index },
    format,
  } = editing.value;
  const key = axis === "x" ? "xAxis" : "yAxis";
  const source = axis ? comparison.value.source[key] : comparison.value.source;
  const target = axis ? props.map[key] : props.map;
  // A delta is not an absolute breakpoint. Respect the selected axis edit mode.
  if ((axis || props.map.isAxis) && format === "converted") {
    const value = source.values[index];
    return target.values[index] === value
      ? undefined
      : { value, label: "breakpoint " + value, raw: false };
  }
  const value = source.rawValues[index];
  return target.rawValues[index] === value
    ? undefined
    : { value, label: "raw " + value, raw: true };
});
const useReference = () => {
  const copy = copyValue.value;
  if (!copy) return;
  if (copy.raw) changeFormat("raw");
  operation.value = "set";
  editValue.value = copy.value;
};
const editValue = ref<string | number>("");
const editMessage = ref("");
const editingAxis = computed(() => {
  if (!editing.value) return null;
  const {
    target: { map },
    axis,
  } = editing.value;
  return axis === "x" ? map.xAxis : axis === "y" ? map.yAxis : map.baseAxisMap;
});
const editTitle = computed(() => {
  if (!editing.value) return "";
  if (scope.value === "table") return "Whole table";
  if (scope.value === "row" && editing.value.position)
    return `Row ${editing.value.position.row + 1}`;
  if (scope.value === "column" && editing.value.position)
    return `Column ${editing.value.position.col + 1}`;
  const {
    target: { map, index },
    axis,
  } = editing.value;
  if (axis) return `${axis.toUpperCase()} breakpoint ${index + 1}`;
  if (!props.pair)
    return `${map.isAxis ? "Axis breakpoint" : "Table cell"} ${index + 1}`;
  const rpm = map.xAxis.values[Math.floor(index / map.yAxis.count)];
  return `${rpm} rpm · ${map.yAxis.values[index % map.yAxis.count]} ms`;
});
const editAddresses = computed(() => {
  if (!editing.value) return "";
  const { target, axis } = editing.value;
  if (axis)
    return preview.value.result?.changes
      .map(({ address }) => hex(address))
      .join(" + ");
  const location = ({ map, index }: GridTarget) => hex(map.dataAddress + index);
  return [
    location(target),
    ...(target.linked ? [location(target.linked)] : []),
  ].join(" + ");
});
const editConverterKnown = computed(() =>
  editingAxis.value
    ? !!editingAxis.value.descriptor?.converter
    : props.map.converter.name !== "Unknown"
);
const changeFormat = (format: EditRequest["format"]) => {
  if (!editing.value) return;
  editing.value = { ...editing.value, format };
  if (scope.value !== "cell") {
    editValue.value = "";
    return;
  }
  if (operation.value !== "set") return;
  const { map, index } = editing.value.target;
  const source = editingAxis.value ?? map;
  editValue.value = String(
    (format === "raw" ? source.rawValues : source.values)[index]
  );
};
const startEdit = async (
  target: GridTarget,
  axis?: EditRequest["axis"],
  position?: { row: number; col: number },
  initialScope: Scope = "cell"
) => {
  scope.value = initialScope;
  operation.value = "set";
  editing.value = { target, axis, position, format: "raw" };
  editMessage.value = "";
  changeFormat(
    (axis || !showRaw.value) && editConverterKnown.value ? "converted" : "raw"
  );
  if (initialScope !== "cell") {
    operation.value = "offset";
    editValue.value = "";
  }
  await nextTick();
  editor.value?.scrollIntoView({ block: "nearest" });
  editor.value?.querySelector("input")?.select();
};
const editPlotPoint = (row: number, col: number, highBank: boolean) => {
  const cell = grid.value[row]?.cells[col];
  // Shared equal values have one linked target. A split cell edits the
  // specific bank shown in the plot.
  const target = highBank && cell?.length === 2 ? cell[1] : cell?.[0];
  if (target) void startEdit(target, undefined, { row, col });
};
// Undo or reset can turn a shared cell into two independent targets.
watch(
  [() => store.changes, () => !!props.pair, () => store.reference, view],
  () => {
    editing.value = null;
    editMessage.value = "";
  },
  { flush: "sync" }
);
const request = () => {
  if (!editing.value) throw new Error("Select a cell first.");
  const {
    target: { map, index, linked },
    axis,
    format,
  } = editing.value;
  return {
    index,
    axis,
    format,
    operation: operation.value,
    combined: !!props.pair,
    dataAddress: map.dataAddress,
    linked: linked && {
      dataAddress: linked.map.dataAddress,
      index: linked.index,
    },
    value:
      String(editValue.value).trim() === "" ? NaN : Number(editValue.value),
  };
};
const rangeRequest = (): Parameters<typeof store.previewRangeEdit>[0] => {
  const position = editing.value?.position;
  if (!position || scope.value === "cell")
    throw new Error("Select a range first.");
  const edit = { ...request(), dataAddress: props.map.dataAddress };
  if (scope.value === "table") return { ...edit, scope: scope.value };
  return {
    ...edit,
    scope: scope.value,
    index: scope.value === "row" ? position.row : position.col,
  };
};
const preview = computed(() => {
  if (!editing.value || String(editValue.value).trim() === "") return {};
  try {
    return {
      result:
        scope.value === "cell"
          ? store.previewEdit(request())
          : store.previewRangeEdit(rangeRequest()),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid edit." };
  }
});
const apply = () => {
  try {
    if (scope.value === "cell") store.applyEdit(request());
    else store.applyRangeEdit(rangeRequest());
    editing.value = null;
    editMessage.value = "Adjustment applied to the working ROM.";
  } catch (error) {
    editMessage.value = error instanceof Error ? error.message : "Edit failed.";
  }
};
const editedAddresses = computed(
  () => new Set(store.changes.map((change) => change.address))
);
const isEdited = ({ map, index, linked }: GridTarget) =>
  editedAddresses.value.has(map.dataAddress + index) ||
  (linked && editedAddresses.value.has(linked.map.dataAddress + linked.index));
const showRaw = ref(props.map.converter.name === "Unknown");
const heatmap = ref(true);
const showDetails = ref(false);
const getValue = ({ map, index }: GridTarget) =>
  (showRaw.value ? map.rawValues : map.values)[index];
const range = computed(() => {
  const values = grid.value.flatMap((line) =>
    line.cells.flatMap((cell) => cell.map(getValue))
  );
  return { min: Math.min(...values), max: Math.max(...values) };
});
const cellStyle = (target: GridTarget) => {
  if (!heatmap.value) return {};
  const span = range.value.max - range.value.min;
  const intensity = span ? (getValue(target) - range.value.min) / span : 0.5;
  return {
    backgroundColor: `hsl(${175 - intensity * 22} 45% ${96 - intensity * 34}%)`,
    color: "#123d38",
  };
};
</script>
