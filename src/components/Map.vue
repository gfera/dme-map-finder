<template>
  <article class="map-detail">
    <div class="map-heading">
      <div>
        <div class="map-breadcrumb">
          CALIBRATION <span>/</span>
          {{ pair ? "COMBINED VIEW" : map.isAxis ? "AXIS TABLE" : "MAP TABLE" }}
        </div>
        <h1>{{ pair ? pair.name + " · LOW + HIGH" : map.name }}</h1>
        <p>
          <template v-if="!pair">
            <span class="mono">{{ map.dataAddressString }}</span><span>·</span>
          </template>
          {{ cols }} × {{ rows }} cells<span>·</span>{{ valueUnit }}
        </p>
      </div>
      <UBadge
        color="neutral"
        variant="outline"
      >
        {{ pair && !pair.active ? "Other coding branch" : info.confidence }}
      </UBadge>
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
          size="sm"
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
      v-else
      class="map-interpretation"
      aria-label="Map interpretation"
    >
      <p><strong>Purpose:</strong> {{ info.purpose }}</p>
      <p><strong>When it takes effect:</strong> {{ info.activation }}</p>
      <p><strong>Output units:</strong> {{ info.unit }}</p>
      <div
        v-show="showDetails"
        id="map-interpretation-details"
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
      <UButton
        class="map-interpretation-toggle"
        size="xs"
        color="neutral"
        variant="outline"
        :aria-expanded="showDetails"
        aria-controls="map-interpretation-details"
        @click="showDetails = !showDetails"
      >
        {{ showDetails ? "View less" : "View more" }}
      </UButton>
    </section>
    <div class="grid-toolbar">
      <div>
        <strong>Table values</strong><span>{{
          showRaw ? "Raw bytes · 0–255" : `Converted · ${valueUnit}`
        }}</span>
      </div>
      <div class="grid-controls">
        <UButton
          v-if="canCombine"
          size="sm"
          :variant="pair ? 'solid' : 'outline'"
          :aria-pressed="!!pair"
          @click="$emit('combine')"
        >
          LOW + HIGH
        </UButton>
        <UButton
          size="sm"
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
            size="sm"
            :color="!showRaw ? 'primary' : 'neutral'"
            :variant="!showRaw ? 'solid' : 'ghost'"
            :aria-pressed="!showRaw"
            :disabled="map.converter.name === 'Unknown'"
            @click="showRaw = false"
          >
            Converted
          </UButton><UButton
            size="sm"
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
    <div class="axis-caption">
      <span>X / {{ map.xAxis.label || "Index" }}
        {{ map.xAxis.descriptor?.unit }}</span><span>Y / {{ map.yAxis.label || "Single row" }}
        {{ map.yAxis.descriptor?.unit }}</span>
    </div>
    <div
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
                :class="{ 'cell-edited': isEdited(target) }"
                :aria-label="`Edit row ${row + 1}, column ${col + 1}: ${getValue(target)} ${bankName(target)}`"
                @click="startEdit(target)"
              >
                <small v-if="cell.length > 1">{{ bankName(target) }}</small>
                {{ getValue(target) }}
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
      <p v-if="pair">
        {{ bankName(editing.target) }}
        <span v-if="editAddresses"> · {{ editAddresses }}</span>
        <template v-if="editing.axis === 'y' && editing.target.linked">
          · Moving this breakpoint leaves the firmware switch threshold unchanged.
        </template>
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
      <label for="edit-value">New value</label>
      <input
        id="edit-value"
        v-model="editValue"
        type="number"
        step="any"
        required
      >
      <p v-if="preview.result">
        Stored value: <strong>{{ preview.result.storedValue }}</strong> ·
        {{ preview.result.changes.length }} byte changes{{
          Number(editValue) !== preview.result.storedValue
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
          Apply value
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
    <div class="grid-legend">
      <span>{{ rows * cols + conflicts }} values <span class="footer-divider">/</span>
        {{ showRaw ? "Raw bytes" : valueUnit }}</span><span
        v-if="heatmap"
        class="heat-scale"
      >{{ range.min }}<i />{{ range.max }}</span>
    </div>
    <div
      v-if="!pair"
      class="map-notes"
    >
      <div>
        <span class="eyebrow">DATA ADDRESS</span><strong class="mono">{{ map.dataAddressString }}</strong>
        <p>Location used by the XDF definition.</p>
      </div>
      <div>
        <span class="eyebrow">TABLE ADDRESS</span><strong class="mono">0x{{ map.address.toString(16).padStart(4, "0") }}</strong>
        <p>Start of the map structure in the ROM.</p>
      </div>
      <div>
        <span class="eyebrow">EDIT VALUES</span><strong>Click a cell or breakpoint</strong>
        <p>
          Apply, review the changed bytes, then save a ROM copy. Labels and
          units may remain estimates.
        </p>
      </div>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, nextTick, watch } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { useMainStore } from "@/store";
import { getMapInfo } from "@/utils/map-info";
import type { EditRequest } from "@/utils/rom-editor";
import type { EcuMap } from "@/models/map";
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
const editing = shallowRef<{
  target: GridTarget;
  axis?: EditRequest["axis"];
  format: EditRequest["format"];
} | null>(null);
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
  const { map, index } = editing.value.target;
  const source = editingAxis.value ?? map;
  editValue.value = String(
    (format === "raw" ? source.rawValues : source.values)[index]
  );
};
const startEdit = async (target: GridTarget, axis?: EditRequest["axis"]) => {
  editing.value = { target, axis, format: "raw" };
  editMessage.value = "";
  changeFormat(
    (axis || !showRaw.value) && editConverterKnown.value ? "converted" : "raw"
  );
  await nextTick();
  editor.value?.scrollIntoView({ block: "nearest" });
  editor.value?.querySelector("input")?.select();
};
// Undo or reset can turn a shared cell into two independent targets.
watch(
  [() => store.changes, () => !!props.pair],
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
const preview = computed(() => {
  if (!editing.value) return {};
  try {
    return { result: store.previewEdit(request()) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid edit." };
  }
});
const apply = () => {
  try {
    store.applyEdit(request());
    editing.value = null;
    editMessage.value =
      "Value applied to the working ROM. Review changes before saving.";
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
