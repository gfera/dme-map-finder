<template>
  <article class="map-detail">
    <div class="map-heading">
      <div>
        <div class="map-breadcrumb">
          CALIBRATION <span>/</span>
          {{ map.isAxis ? "AXIS TABLE" : "MAP TABLE" }}
        </div>
        <h1>{{ map.name }}</h1>
        <p>
          <span class="mono">{{ map.dataAddressString }}</span><span>·</span>{{ cols }} × {{ rows }} cells<span>·</span>{{ valueUnit }}
        </p>
      </div>
      <UBadge
        color="neutral"
        variant="outline"
      >
        {{ info.confidence }}
      </UBadge>
    </div>
    <section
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
      <table class="calibration-table">
        <caption class="sr-only">
          {{
            map.name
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
                @click="startEdit(col - 1, 'x')"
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
            v-for="row in rows"
            :key="row"
          >
            <th scope="row">
              <button
                v-if="map.yAxis.rawValues.length"
                class="cell-button"
                :aria-label="`Edit Y breakpoint ${row}`"
                @click="startEdit(row - 1, 'y')"
              >
                {{ map.yAxis.values[row - 1] }}
              </button>
              <template v-else>
                {{ map.yAxis.values[row - 1] ?? "—" }}
              </template>
            </th>
            <td
              v-for="col in cols"
              :key="col"
              :style="cellStyle(row - 1, col - 1)"
            >
              <button
                class="cell-button"
                :class="{ 'cell-edited': isEdited((col - 1) * rows + row - 1) }"
                :aria-label="`Edit row ${row}, column ${col}: ${getValue(
                  row - 1,
                  col - 1
                )}`"
                @click="startEdit((col - 1) * rows + row - 1)"
              >
                {{ getValue(row - 1, col - 1) }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <form
      v-if="editing"
      class="cell-editor"
      @submit.prevent="apply"
    >
      <strong>{{
                editing.axis
                  ? `${editing.axis.toUpperCase()} breakpoint`
                  : map.isAxis
                    ? "Axis breakpoint"
                    : "Table cell"
              }}
        {{ editing.index + 1 }}</strong>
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
        <option value="raw">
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
        Raw mode changes a delta and can move several breakpoints.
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
      <span>{{ rows * cols }} values <span class="footer-divider">/</span>
        {{ showRaw ? "Raw bytes" : valueUnit }}</span><span
        v-if="heatmap"
        class="heat-scale"
      >{{ range.min }}<i />{{ range.max }}</span>
    </div>
    <div class="map-notes">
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
import { computed, ref } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { useMainStore } from "@/store";
import { getMapInfo } from "@/utils/map-info";
import type { EditRequest } from "@/utils/rom-editor";
import type { EcuMap } from "@/models/map";
const props = defineProps<{ map: EcuMap }>();
defineEmits<{ "select-address": [address: number] }>();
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
const editing = ref<Omit<EditRequest, "value" | "dataAddress"> | null>(null);
// Vue hands back a number, not a string, once the user types in a type="number" input.
const editValue = ref<string | number>("");
const editMessage = ref("");
const editingAxis = computed(() =>
  editing.value?.axis
    ? editing.value.axis === "x"
      ? props.map.xAxis
      : props.map.yAxis
    : props.map.baseAxisMap
);
const editConverterKnown = computed(() =>
  editingAxis.value
    ? !!editingAxis.value.descriptor?.converter
    : props.map.converter.name !== "Unknown"
);
const startEdit = (index: number, axis?: "x" | "y") => {
  const target = axis
    ? axis === "x"
      ? props.map.xAxis
      : props.map.yAxis
    : props.map.baseAxisMap;
  const known = target
    ? !!target.descriptor?.converter
    : props.map.converter.name !== "Unknown";
  const format = (axis ? known : !showRaw.value && known) ? "converted" : "raw";
  editing.value = { index, axis, format };
  editMessage.value = "";
  editValue.value = String(
    format === "raw"
      ? (target ?? props.map).rawValues[index]
      : (target ?? props.map).values[index]
  );
};
const changeFormat = (format: "raw" | "converted") => {
  if (!editing.value) return;
  editing.value.format = format;
  const target = editingAxis.value ?? props.map;
  editValue.value = String(
    (format === "raw" ? target.rawValues : target.values)[editing.value.index]
  );
};
const request = (): EditRequest => {
  if (!editing.value) throw new Error("Select a cell first.");
  return {
    ...editing.value,
    dataAddress: props.map.dataAddress,
    value:
      String(editValue.value).trim() === "" ? NaN : Number(editValue.value),
  };
};
const preview = computed(() => {
  if (!editing.value) return {};
  // Refresh previews after undo/redo as well as input changes.
  void store.changes;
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
const isEdited = (index: number) =>
  store.changes.some(
    (change) => change.address === props.map.dataAddress + index
  );
const rows = computed(() => props.map.yAxis.count);
const cols = computed(() => props.map.xAxis.count);
const showRaw = ref(props.map.converter.name === "Unknown");
const heatmap = ref(true);
const showDetails = ref(false);
const values = computed(() =>
  showRaw.value ? props.map.rawValues : props.map.values
);
const range = computed(() => ({
  min: Math.min(...values.value),
  max: Math.max(...values.value),
}));
const getValue = (row: number, col: number) =>
  values.value[col * rows.value + row];
const cellStyle = (row: number, col: number) => {
  if (!heatmap.value) return {};
  const span = range.value.max - range.value.min;
  const intensity = span ? (getValue(row, col) - range.value.min) / span : 0.5;
  return {
    backgroundColor: `hsl(${175 - intensity * 22} 45% ${96 - intensity * 34}%)`,
    color: "#123d38",
  };
};
</script>
