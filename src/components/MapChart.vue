<template>
  <section
    class="map-chart"
    :aria-label="mode + ' calibration plot'"
  >
    <div class="chart-tools">
      <label v-if="reference && !overlay">
        Plot
        <select v-model="showReference">
          <option :value="false">Working ROM</option>
          <option :value="true">Reference</option>
        </select>
      </label>
      <template v-if="mode === '2D'">
        <label v-if="series.length > 1">
          {{ map.yAxis.label }}
          <select v-model="row">
            <option
              v-for="(line, i) in series"
              :key="i"
              :value="i"
            >
              {{ line.label }}
            </option>
          </select>
        </label>
        <span
          v-if="overlay"
          class="chart-key"
        >Working ROM</span>
        <span
          v-if="overlay"
          class="chart-key reference"
        >Reference</span>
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
      <output>{{ pointLabel || "Hover over a point to inspect its value" }}</output>
    </div>
    <p v-if="!finite">
      A value cannot be plotted. Switch to raw bytes.
    </p>
    <svg
      v-else-if="mode === '2D'"
      viewBox="0 0 800 330"
      role="img"
      :aria-label="map.name + ' by ' + (map.xAxis.label || 'index')"
    >
      <g
        v-for="tick in 6"
        :key="tick"
      >
        <line
          x1="68"
          x2="768"
          :y1="26 + (tick-1)*52"
          :y2="26 + (tick-1)*52"
        />
        <text
          x="57"
          :y="30 + (tick-1)*52"
          text-anchor="end"
        >{{ tickValue((6-tick)/5) }}</text>
      </g>
      <g
        v-for="i in ticks(x, 700, 45)"
        :key="i"
      >
        <line
          :x1="px(i)"
          :x2="px(i)"
          y1="26"
          y2="286"
        />
        <text
          :x="px(i)"
          y="309"
        >{{ x[i] }}</text>
      </g>
      <polygon
        :points="'68,286 ' + path(active.values) + ' 768,286'"
        fill="#0d786b10"
      />
      <polyline :points="path(active.values)" />
      <polyline
        v-if="overlay"
        :points="path(referenceValues)"
        class="reference"
      />
      <g
        v-for="(value,i) in active.values"
        :key="i"
      >
        <circle
          v-if="overlay"
          :cx="px(i)"
          :cy="py(referenceValues[i])"
          r="3.5"
          fill="#bc580f"
        />
        <circle
          :cx="px(i)"
          :cy="py(value)"
          r="4.5"
          fill="#0d786b"
          stroke="white"
        />
        <rect
          :x="px(i)-10"
          y="15"
          width="20"
          height="282"
          fill="transparent"
          @pointerenter="pointLabel = describe(active, i)"
        />
      </g>
    </svg>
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
import type { MapPair } from "@/utils/combined-map";

const props = defineProps<{
  mode: "2D" | "3D";
  map: EcuMap;
  pair?: MapPair;
  reference?: EcuMap;
  axesDiffer?: boolean;
  raw: boolean;
}>();
const angle = ref(32);
const row = ref(0);
const pointLabel = ref("");
const showReference = ref(false);
const overlay = computed(
  () => props.mode === "2D" && props.reference && !props.axesDiffer
);
watch([() => props.reference, () => props.mode, overlay], () => {
  showReference.value = false;
});
const displayed = computed(() =>
  showReference.value && props.reference ? props.reference : props.map
);
const x = computed(() => displayed.value.xAxis.values);
const valuesOf = (map: EcuMap) => (props.raw ? map.rawValues : map.values);
// Keep both banks at the shared load so a discontinuity never disappears.
const series = computed(() => {
  const maps = props.pair
    ? [props.pair.low, props.pair.high]
    : [displayed.value];
  return maps.flatMap((map, bank) =>
    Array.from({ length: map.yAxis.count }, (_, i) => ({
      load: map.yAxis.values[i] ?? 0,
      label: [
        props.pair && (bank ? "HIGH" : "LOW"),
        map.yAxis.values[i],
        map.yAxis.descriptor?.unit,
      ]
        .filter((v) => v !== undefined)
        .join(" "),
      values: x.value.map((_, col) => valuesOf(map)[col * map.yAxis.count + i]),
    }))
  );
});
const active = computed(() => series.value[row.value] ?? series.value[0]);
const referenceValues = computed(() => {
  const map = props.reference;
  return map && overlay.value
    ? x.value.map((_, col) => valuesOf(map)[col * map.yAxis.count + row.value])
    : [];
});
watch(
  () => props.pair,
  () => {
    row.value = 0;
  }
);
watch([series, row, referenceValues, angle], () => {
  pointLabel.value = "";
});
const describe = (line: typeof active.value, i: number) =>
  [
    `X ${x.value[i]}`,
    line.label,
    `Value ${line.values[i]}`,
    referenceValues.value.length ? `Ref ${referenceValues.value[i]}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
const data = computed(() => [
  ...series.value.flatMap((line) => line.values),
  ...referenceValues.value,
]);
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
const px = (i: number) => 68 + fraction(x.value, i) * 700;
const py = (v: number) => 286 - height(v) * 260;
const path = (values: number[]) =>
  values.map((v, i) => `${px(i)},${py(v)}`).join(" ");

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
  const points = series.value.map((line, j) =>
    line.values.map((value, i) => ({
      ...project(fraction(x.value, i), fraction(loads, j), height(value)),
      z: height(value),
      label: describe(line, i),
    }))
  );
  const faces = points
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
  return { levels, grid, faces, points: points.flat() };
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
polyline.reference { stroke: #bc580f; stroke-dasharray: 6 5; }
text:not([text-anchor]) { text-anchor: middle; }
</style>
