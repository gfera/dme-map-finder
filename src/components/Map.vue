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
        Read-only
      </UBadge>
    </div>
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
              {{ map.xAxis.values[col - 1] }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row"
          >
            <th scope="row">
              {{ map.yAxis.values[row - 1] ?? "—" }}
            </th>
            <td
              v-for="col in cols"
              :key="col"
              :style="cellStyle(row - 1, col - 1)"
            >
              {{ getValue(row - 1, col - 1) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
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
        <span class="eyebrow">EXPORT READY</span><strong>TunerPro XDF</strong>
        <p>Export includes all detected maps and axes.</p>
      </div>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import UButton from "@nuxt/ui/components/Button.vue";
import UBadge from "@nuxt/ui/components/Badge.vue";
import type { EcuMap } from "@/models/map";
const props = defineProps<{ map: EcuMap }>();
// Display labels fill gaps in legacy converter metadata without changing XDF formulas.
const valueUnit = computed(() => {
  const converter = props.map.converter;
  if (converter.name === "Ignition") return "°BTDC";
  if (converter.name === "RPM") return "rpm";
  if (converter.name === "AFR") return "AFR";
  return converter.unit === "?" ? "Unknown unit" : converter.unit || "Unitless";
});
const rows = computed(() => props.map.yAxis.count);
const cols = computed(() => props.map.xAxis.count);
const showRaw = ref(false);
const heatmap = ref(true);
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
