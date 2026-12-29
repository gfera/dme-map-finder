import type { EcuMap } from "../models/map";

export interface PlotGrid {
  x: number[];
  y: number[];
  values: number[];
}

export function plotGrid(map: EcuMap, raw: boolean): PlotGrid {
  return {
    x: map.xAxis.values,
    y: map.yAxis.values.length ? map.yAxis.values : [0],
    values: raw ? map.rawValues : map.values,
  };
}

const sameAxis = (a: number[], b: number[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

// Keep all original breakpoints in the shared domain. Coincident points in
// different grids have no unique interpolant, so use separate plots for those.
const sharedAxis = (a: number[], b: number[]) => {
  if (sameAxis(a, b)) return a;
  const increasing = (axis: number[]) =>
    axis.every(
      (value, i) => Number.isFinite(value) && (!i || value > axis[i - 1])
    );
  if (!increasing(a) || !increasing(b)) return [];
  const min = Math.max(a[0], b[0]);
  const max = Math.min(a[a.length - 1], b[b.length - 1]);
  return [...new Set([...a, ...b])]
    .filter((v) => v >= min && v <= max)
    .sort((a, b) => a - b);
};

const brackets = (axis: number[], points: number[]) =>
  sameAxis(axis, points)
    ? points.map((_, i) => ({ lo: i, hi: i, t: 0 }))
    : points.map((point) => {
        const hi = axis.findIndex((v) => v >= point);
        if (axis[hi] === point) return { lo: hi, hi, t: 0 };
        const lo = hi - 1;
        return { lo, hi, t: (point - axis[lo]) / (axis[hi] - axis[lo]) };
      });

const resample = (grid: PlotGrid, x: number[], y: number[]) => {
  const lerp = (a: number, b: number, t: number) =>
    t === 0 ? a : a + (b - a) * t;
  const at = (col: number, row: number) =>
    grid.values[col * grid.y.length + row];
  const rows = brackets(grid.y, y);
  return brackets(grid.x, x).flatMap(({ lo, hi, t }) =>
    rows.map((row) => {
      const a = lerp(at(lo, row.lo), at(lo, row.hi), row.t);
      const b = lerp(at(hi, row.lo), at(hi, row.hi), row.t);
      return lerp(a, b, t);
    })
  );
};

export function alignPlots(working: PlotGrid, reference: PlotGrid) {
  const x = sharedAxis(working.x, reference.x);
  const y = sharedAxis(working.y, reference.y);
  if (!x.length || !y.length) return;
  return {
    x,
    y,
    working: resample(working, x, y),
    reference: resample(reference, x, y),
    interpolated:
      !sameAxis(working.x, reference.x) || !sameAxis(working.y, reference.y),
  };
}
