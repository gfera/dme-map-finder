<template>
  <section
    class="map-chart"
    :aria-label="mode + ' calibration plot'"
  >
    <div class="chart-tools">
      <label v-if="reference">
        Plot
        <select v-model="plot">
          <option
            v-if="canOverlay"
            value="both"
          >Both ROMs</option>
          <option value="working">Working ROM</option>
          <option value="reference">Reference</option>
        </select>
      </label>
      <span v-if="reference && !canOverlay">Overlay unavailable for these axes</span>
      <span v-if="overlay && aligned?.interpolated">Interpolated within the shared range</span>
      <template v-if="mode === '2D'">
        <label v-if="series.length > 1">
          {{ map.yAxis.label }}
          <select
            :value="rowIndex"
            @change="row = Number(($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="(line, i) in series"
              :key="i"
              :value="i"
            >
              {{ line.label }}
            </option>
          </select>
        </label>
        <span v-else-if="map.yAxis.count > 1">{{ map.yAxis.label }} {{ active.label }}</span>
        <span v-if="reference && !editablePoints.some(Boolean)">Choose Working ROM to edit its points</span>
      </template>
      <template v-else>
        <label>Rotation <input
          v-model.number="angle"
          type="range"
          min="-70"
          max="70"
        ></label>
        <button @click="angle = 32">
          Reset view
        </button>
        <span>Drag to rotate</span>
      </template>
      <span
        v-if="overlay"
        class="chart-key"
      >Working ROM</span>
      <span
        v-if="overlay"
        class="chart-key reference"
      >Reference</span>
      <output v-if="mode === '3D'">{{ pointLabel || "Hover over a point to inspect its value" }}</output>
    </div>
    <p v-if="!finite">
      A value cannot be plotted. Switch to raw bytes.
    </p>
    <LinePlot
      v-else-if="mode === '2D'"
      :key="row"
      :x="x"
      :values="active.values"
      :reference="overlay ? referenceValues : undefined"
      :label="map.name + ' by ' + axisLabel"
      :axis-label="axisLabel"
      :editable-points="editablePoints"
      @edit-point="selectPoint"
    />
    <svg
      v-else
      viewBox="0 0 800 430"
      class="surface"
      role="img"
      :aria-label="map.name + ' surface'"
      @pointerdown="startDrag"
      @pointermove="rotate"
      @lostpointercapture="stopDrag"
    >
      <g
        v-for="tick in 5"
        :key="tick"
      >
        <polyline
          class="guide"
          :points="surface.levels[tick - 1].points"
        />
        <text
          :x="surface.levels[tick - 1].x + (angle >= 0 ? -10 : 10)"
          :y="surface.levels[tick - 1].y + 4"
          :text-anchor="angle >= 0 ? 'end' : 'start'"
        >{{ tickValue((tick-1)/4) }}</text>
      </g>
      <g
        v-for="(line,i) in surface.grid"
        :key="i"
      >
        <line
          :x1="line.start.x"
          :y1="line.start.y"
          :x2="line.end.x"
          :y2="line.end.y"
        />
        <text
          :x="line.label.x"
          :y="line.label.y"
          :text-anchor="line.anchor"
        >{{ line.text }}</text>
      </g>
      <polygon
        v-for="face in surface.faces"
        :key="face.id"
        :points="face.points"
        :fill="face.fill"
        stroke="#105e5c"
        stroke-width="0.8"
        stroke-linejoin="round"
      />
      <polygon
        v-for="face in surface.referenceFaces"
        :key="'ref-' + face.id"
        :points="face.points"
        class="reference-mesh"
      />
      <circle
        v-for="(point,i) in surface.points"
        :key="i"
        :cx="point.x"
        :cy="point.y"
        r="5"
        class="vertex"
        @pointerenter="pointLabel = point.label"
      />
    </svg>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { EcuMap } from "@/models/map";
import LinePlot from "./LinePlot.vue";
import { alignPlots, plotGrid } from "@/utils/map-interpolation";
import type { MapPair } from "@/utils/combined-map";

const props = defineProps<{
  mode: "2D" | "3D";
  map: EcuMap;
  pair?: MapPair;
  reference?: EcuMap;
  raw: boolean;
}>();
const emit = defineEmits<{
  "edit-point": [row: number, col: number, highBank: boolean];
  "clear-edit": [];
}>();
const angle = ref(32);
const row = ref(0);
const pointLabel = ref("");
const plot = ref<"both" | "working" | "reference">("both");
const workingGrid = computed(() => plotGrid(props.map, props.raw));
const aligned = computed(
  () =>
    props.reference &&
    alignPlots(
      workingGrid.value,
      plotGrid(props.reference, props.raw)
    )
);
const canOverlay = computed(
  () =>
    !!aligned.value &&
    (props.mode === "2D" ||
      (aligned.value.x.length > 1 && aligned.value.y.length > 1))
);
const overlay = computed(() => plot.value === "both" && canOverlay.value);
watch(
  [canOverlay, () => props.reference, () => props.mode],
  () => {
    plot.value = canOverlay.value ? "both" : "working";
  },
  { immediate: true }
);
const displayed = computed(() =>
  plot.value === "reference" && props.reference ? props.reference : props.map
);
const x = computed(() =>
  overlay.value && aligned.value
    ? aligned.value.x
    : displayed.value.xAxis.values
);
const axisLabel = computed(() =>
  [props.map.xAxis.label || "Index", props.map.xAxis.descriptor?.unit]
    .filter(Boolean)
    .join(" ")
);
const splitRows = (values: number[], y: number[], bank?: string) =>
  y.map((load, i) => ({
    load,
    label: [bank, load, props.map.yAxis.descriptor?.unit]
      .filter((v) => v !== undefined)
      .join(" "),
    values: x.value.map((_, col) => values[col * y.length + i]),
  }));
const series = computed(() => {
  if (overlay.value && aligned.value)
    return splitRows(aligned.value.working, aligned.value.y);
  // Keep both banks at the shared load so a discontinuity never disappears.
  if (props.pair)
    return [
      ...splitRows(
        plotGrid(props.pair.low, props.raw).values,
        props.pair.low.yAxis.values,
        "LOW"
      ),
      ...splitRows(
        plotGrid(props.pair.high, props.raw).values,
        props.pair.high.yAxis.values,
        "HIGH"
      ),
    ];
  const grid = plotGrid(displayed.value, props.raw);
  return splitRows(grid.values, grid.y);
});
const referenceRows = computed(() =>
  overlay.value && aligned.value
    ? splitRows(aligned.value.reference, aligned.value.y)
    : []
);
const rowIndex = computed(() => Math.min(row.value, series.value.length - 1));
const active = computed(() => series.value[rowIndex.value]);
// An overlaid sample maps to a stored cell only at an original X/Y intersection.
// Identical axes retain their original indices, including repeated breakpoints.
const workingRow = computed(() => {
  if (plot.value === "reference") return -1;
  const original = workingGrid.value.y;
  return overlay.value && aligned.value?.y !== original
    ? original.indexOf(active.value.load)
    : rowIndex.value;
});
const workingColumns = computed(() => {
  const original = workingGrid.value.x;
  return x.value.map((value, col) =>
    overlay.value && x.value !== original ? original.indexOf(value) : col
  );
});
const editablePoints = computed(() =>
  workingColumns.value.map((col) => workingRow.value >= 0 && col >= 0)
);
const selectPoint = (point: number) => {
  if (!editablePoints.value[point]) return;
  const row = workingRow.value;
  const highBank = !!props.pair && row >= props.pair.low.yAxis.count;
  emit("edit-point", highBank ? row - 1 : row, workingColumns.value[point], highBank);
};
const referenceValues = computed(
  () => referenceRows.value[rowIndex.value]?.values
);
watch([() => props.pair, () => props.reference, plot], () => {
  row.value = 0;
});
watch([series, row, referenceRows, angle], () => {
  pointLabel.value = "";
});
watch([rowIndex, plot], () => emit("clear-edit"));
const format = (value: number) => Number(value.toPrecision(6));
const data = computed(() =>
  [...series.value, ...referenceRows.value].flatMap((line) => line.values)
);
const finite = computed(() => data.value.every(Number.isFinite));
const limits = computed(() => {
  const min = Math.min(...data.value);
  const max = Math.max(...data.value);
  return min === max ? { min: min - 1, span: 2 } : { min, span: max - min };
});
const height = (v: number) => (v - limits.value.min) / limits.value.span;
const tickValue = (t: number) =>
  Number((limits.value.min + t * limits.value.span).toFixed(3));
const fraction = (axis: number[], i: number) => {
  const span = axis[axis.length - 1] - axis[0];
  return span ? (axis[i] - axis[0]) / span : i / (axis.length - 1);
};
const ticks = (axis: number[], width: number, spacing: number) => {
  const result = [0];
  let last = 0;
  for (let i = 1; i < axis.length - 1; i++) {
    const position = fraction(axis, i) * width;
    if (position - last >= spacing && width - position >= spacing) {
      result.push(i);
      last = position;
    }
  }
  result.push(axis.length - 1);
  return result;
};
let drag: { x: number; angle: number } | undefined;
const startDrag = (event: PointerEvent) => {
  (event.currentTarget as SVGElement).setPointerCapture(event.pointerId);
  drag = { x: event.clientX, angle: angle.value };
};
const stopDrag = () => {
  drag = undefined;
};
const rotate = (event: PointerEvent) => {
  if (drag)
    angle.value = Math.max(
      -70,
      Math.min(70, drag.angle + (event.clientX - drag.x) / 3)
    );
};

// Orthographic projection. Sort the mesh from back to front on each rotation.
const surface = computed(() => {
  const radians = (angle.value * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const right = sin >= 0 ? 1 : 0;
  const left = 1 - right;
  const project = (u: number, v: number, z = 0) => {
    const dx = (u - 0.5) * 510;
    const dy = (v - 0.5) * 290;
    const depth = dy * cos - dx * sin;
    return {
      x: 414 + dx * cos + dy * sin,
      y: 282 - depth * 0.38 - z * 150,
      depth,
    };
  };
  const coords = (points: { x: number; y: number }[]) =>
    points.map((p) => `${p.x},${p.y}`).join(" ");
  const levels = Array.from({ length: 5 }, (_, i) => {
    const z = i / 4;
    const a = project(left, 0, z);
    return {
      ...a,
      points: coords([
        project(left, 0, z),
        project(left, 1, z),
        project(right, 1, z),
      ]),
    };
  });
  const loads = series.value.map((line) => line.load);
  const grid = [
    ...ticks(x.value, 510 * cos, 52).map((i) => {
      const u = fraction(x.value, i);
      const start = project(u, 0);
      return {
        start,
        end: project(u, 1),
        label: { x: start.x, y: start.y + 19 },
        anchor: "middle",
        text: "X " + x.value[i],
      };
    }),
    ...ticks(loads, 290 * Math.max(cos, Math.abs(sin)), 60).map((i) => {
      const v = fraction(loads, i);
      const start = project(right, v);
      return {
        start,
        end: project(left, v),
        label: {
          x: start.x + (right ? 30 : -30),
          y: start.y + 4 + Math.abs(sin) * 12,
        },
        anchor: right ? "start" : "end",
        text: "Y " + loads[i],
      };
    }),
  ];
  const projectRows = (rows: typeof series.value) =>
    rows.map((line, j) =>
      line.values.map((value, i) => ({
        ...project(fraction(x.value, i), fraction(loads, j), height(value)),
        z: height(value),
        label: [
          `X ${x.value[i]}`,
          `Y ${line.label}`,
          `Value ${format(value)}`,
          referenceRows.value[j] &&
            `Reference ${format(referenceRows.value[j].values[i])}`,
        ]
          .filter(Boolean)
          .join(" · "),
      }))
    );
  const mesh = (points: ReturnType<typeof projectRows>) =>
    points
      .slice(1)
      .flatMap((line, j) =>
        line.slice(1).map((p, i) => {
          const corners = [points[j][i], points[j][i + 1], p, line[i]];
          const z = corners.reduce((sum, point) => sum + point.z, 0) / 4;
          return {
            id: `${j}-${i}`,
            depth: (corners[0].depth + p.depth) / 2,
            points: coords(corners),
            fill: `hsl(${192 - z * 40} 56% ${87 - z * 49}%)`,
          };
        })
      )
      .sort((a, b) => b.depth - a.depth);
  const points = projectRows(series.value);
  return {
    levels,
    grid,
    faces: mesh(points),
    referenceFaces: mesh(projectRows(referenceRows.value)),
    points: points.flat(),
  };
});
</script>

<style scoped>
.map-chart { background: white; border: 1px solid #dfe6eb; overflow: auto; }
.chart-tools, .chart-tools label { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.chart-tools { padding: 8px 14px; color: #506974; font-size: 12px; }
.chart-tools select { padding: 3px 7px; border: 1px solid #cedbdc; border-radius: 5px; }
.chart-tools input { accent-color: #0d786b; }
.chart-tools button { color: #0d786b; text-decoration: underline; }
.chart-key::before { content: ""; display: inline-block; width: 20px; border-top: 2px solid #0d786b; margin: 0 5px 3px 0; }
.chart-key.reference::before { border-top: 2px dashed #bc580f; }
output { min-height: 18px; text-align: center; margin-left: auto; font-variant-numeric: tabular-nums; color: #174b43; }
svg { display: block; width: 100%; min-width: 500px; max-height: clamp(290px, 100vh - 405px, 55vh); font: 14px monospace; fill: #465e69; }
@media (max-width: 1180px) { output { flex-basis: 100%; } }
.surface { cursor: grab; touch-action: pan-y; user-select: none; }
.surface:active { cursor: grabbing; }
.vertex { fill: transparent; }
.vertex:hover { fill: #0d463e; stroke: white; }
line, .guide { stroke: #dce7e8; stroke-width: 1; }
polyline { stroke: #0d786b; stroke-width: 2.5; fill: none; }
.reference-mesh { fill: none; stroke: #bc580f; stroke-width: 1.4; stroke-dasharray: 4 3; pointer-events: none; }
text:not([text-anchor]) { text-anchor: middle; }
</style>
