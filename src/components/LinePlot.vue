<template>
  <div class="line-plot">
    <svg
      viewBox="0 0 800 320"
      :role="editable ? 'group' : 'img'"
      :aria-label="label"
      @pointermove="inspect"
    >
      <g
        v-for="tick in 6"
        :key="tick"
      >
        <line
          x1="72"
          x2="770"
          :y1="24 + (tick - 1) * 50"
          :y2="24 + (tick - 1) * 50"
        />
        <text
          x="62"
          :y="28 + (tick - 1) * 50"
          text-anchor="end"
        >{{ format(max - (tick - 1) * span / 5) }}</text>
      </g>
      <g
        v-for="index in ticks"
        :key="index"
      >
        <line
          :x1="px(index)"
          :x2="px(index)"
          y1="24"
          y2="274"
        />
        <text
          :x="px(index)"
          y="294"
          text-anchor="middle"
        >{{ x[index] }}</text>
      </g>
      <text
        x="420"
        y="314"
        text-anchor="middle"
      >{{ axisLabel }}</text>
      <polyline :points="path(values)" />
      <polyline
        v-if="reference"
        class="reference"
        :points="path(reference)"
      />
      <g v-if="values.length <= 32">
        <circle
          v-for="(value, index) in values"
          :key="index"
          :cx="px(index)"
          :cy="py(value)"
          :r="editablePoints?.[index] ? 5 : 3"
          fill="#0d786b"
          :class="{ 'editable-point': editablePoints?.[index] }"
          :role="editablePoints?.[index] ? 'button' : undefined"
          :tabindex="editablePoints?.[index] ? 0 : undefined"
          :aria-label="editablePoints?.[index] ? `Edit ${axisLabel} ${x[index]}, value ${value}` : undefined"
          @focus="hovered = index"
          @click="editPoint(index)"
          @keydown.enter.prevent="editPoint(index)"
          @keydown.space.prevent="editPoint(index)"
        />
      </g>
      <line
        v-if="selected !== undefined"
        class="cursor"
        :x1="px(selected)"
        :x2="px(selected)"
        y1="24"
        y2="274"
      />
    </svg>
    <div class="chart-tools">
      <label v-if="sampleControl">
        ADC code
        <input
          v-model.number="selection"
          type="range"
          min="0"
          :max="x.length - 1"
        >
      </label>
      <output>
        <template v-if="selected !== undefined">
          {{ pointLabel }} · {{ sampleValue(values[selected]) }}
          <span v-if="reference"> · Reference {{ sampleValue(reference[selected]) }}</span>
        </template>
        <template v-else>{{ editable ? "Select a point to edit its value" : "Hover over the plot to inspect values" }}</template>
      </output>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";

const props = defineProps<{
  label: string;
  axisLabel: string;
  x: number[];
  values: number[];
  reference?: number[];
  sampleControl?: boolean;
  editablePoints?: boolean[];
}>();
const emit = defineEmits<{ "edit-point": [index: number] }>();
const editable = computed(() => props.editablePoints?.some(Boolean));
const editPoint = (index: number) => {
  if (props.editablePoints?.[index]) emit("edit-point", index);
};
const selection = ref(0);
const hovered = ref<number>();
const selected = computed(() => {
  const index = props.sampleControl ? selection.value : hovered.value;
  return index === undefined ? undefined : Math.min(index, props.x.length - 1);
});
const pointLabel = computed(
  () => `${props.axisLabel} ${props.x[selected.value ?? 0]}`
);
const format = (value: number) => Number(value.toPrecision(5)).toString();
const sampleValue = (value: number) => Number(value.toPrecision(9));
const data = computed(() => [...props.values, ...(props.reference ?? [])]);
const min = computed(() => Math.min(...data.value));
const max = computed(() =>
  Math.max(...data.value) === min.value
    ? min.value + 1
    : Math.max(...data.value)
);
const span = computed(() => max.value - min.value);
const px = (i: number) => {
  const span = props.x[props.x.length - 1] - props.x[0];
  const fraction = span
    ? (props.x[i] - props.x[0]) / span
    : i / Math.max(1, props.x.length - 1);
  return 72 + fraction * 698;
};
const py = (value: number) => 274 - (250 * (value - min.value)) / span.value;
const path = (values: number[]) =>
  values.map((value, i) => `${px(i)},${py(value)}`).join(" ");
const ticks = computed(() => {
  const last = props.x.length - 1;
  const labels = [0];
  for (let i = 1; i < last; i++) {
    if (
      Math.abs(px(i) - px(labels[labels.length - 1])) >= 50 &&
      Math.abs(px(last) - px(i)) >= 50
    )
      labels.push(i);
  }
  if (last > 0) labels.push(last);
  return labels;
});
const inspect = (event: PointerEvent) => {
  const transform = (event.currentTarget as SVGSVGElement).getScreenCTM();
  if (!transform) return;
  const x = new DOMPoint(event.clientX, event.clientY).matrixTransform(
    transform.inverse()
  ).x;
  const nearest = props.x.reduce(
    (index, _, candidate) =>
      Math.abs(px(candidate) - x) < Math.abs(px(index) - x) ? candidate : index,
    0
  );
  if (props.sampleControl) selection.value = nearest;
  else hovered.value = nearest;
};
</script>

<style scoped>
.line-plot { overflow: auto; }
svg { display: block; width: 100%; min-width: 420px; max-height: clamp(255px, 100vh - 410px, 54vh); font: 14px monospace; fill: #465e69; }
line { stroke: #dce7e8; }
polyline { stroke: #0d786b; stroke-width: 2.5; fill: none; }
.reference { stroke: #bc580f; stroke-dasharray: 6 5; }
.cursor { stroke: #647783; stroke-dasharray: 3 4; pointer-events: none; }
.editable-point { cursor: pointer; stroke: transparent; stroke-width: 12; }
.editable-point:hover, .editable-point:focus-visible {
  outline: none;
  paint-order: stroke;
  stroke: #bdece3;
  stroke-width: 6;
}
.chart-tools, label { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.chart-tools { padding: 7px 12px; font-size: 12px; color: #174b43; }
input { accent-color: #0d786b; }
output { font-variant-numeric: tabular-nums; }
</style>
