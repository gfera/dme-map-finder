import { getMapInfo, mapUnit } from "./map-info";
import { EcuMap, MapAxis, MapCategories, MapGroup } from "../models/map";

// Builds the TunerPro definition (XDF) of the maps found in a ROM.
// Format notes: docs/agents/arquitectura.md

type Attributes = Record<string, string | number | undefined>;

/** Escapes XML. Anything outside ASCII becomes a numeric reference, so the file encoding is irrelevant. */
const escape = (value: string | number) =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/[^\x00-\x7f]/gu, (c) => `&#${c.codePointAt(0)};`);

const attributes = (attrs: Attributes = {}) =>
  Object.entries(attrs)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ` ${name}="${escape(value as string | number)}"`)
    .join("");

const empty = (name: string, attrs?: Attributes) =>
  `<${name}${attributes(attrs)}/>`;

const text = (name: string, value: string | number) =>
  `<${name}>${escape(value)}</${name}>`;

const block = (name: string, attrs: Attributes, children: string[]) =>
  [
    `<${name}${attributes(attrs)}>`,
    ...children.flatMap((child) => child.split("\n").map((l) => `  ${l}`)),
    `</${name}>`,
  ].join("\n");

const math = (equation: string, attrs: Attributes = {}) =>
  block("MATH", { ...attrs, equation }, [empty("VAR", { id: "X" })]);

const labels = (axis: MapAxis) =>
  axis.values.map((value, index) => empty("LABEL", { index, value }));

const axisBlock = (id: "x" | "y", axis: MapAxis) =>
  block("XDFAXIS", { id, uniqueid: axis.addressString }, [
    empty("EMBEDDEDDATA", {
      mmedelementsizebits: 8,
      mmedcolcount: id === "y" ? axis.size : undefined,
      mmedmajorstridebits: 0,
      mmedminorstridebits: 0,
    }),
    text("units", axis.descriptor?.unit || "?"),
    text("indexcount", axis.size),
    ...(id === "x" ? [text("decimalpl", 1)] : []),
    text("outputtype", 4),
    text("datatype", 0),
    text("unittype", 0),
    empty("DALINK", { index: 0 }),
    ...labels(axis),
    math("X"),
  ]);

const dataBlock = (map: EcuMap) => {
  const { converter } = map;
  const equations = map.isAxis
    ? [
        // The axis is stored as deltas: each cell is the next one minus its own delta.
        math("X"),
        math(`CELL(ROW();COL()+1;FALSE)-${converter.xdfdelta}`, { row: 1 }),
        math(`(${converter.converter(256)}-${converter.xdfdelta})`, {
          row: 1,
          col: map.rawValues.length,
        }),
      ]
    : [math(converter.xdfconverter)];

  return block("XDFAXIS", { id: "z" }, [
    empty("EMBEDDEDDATA", {
      mmedaddress: map.dataAddressString,
      mmedtypeflags: "0x04",
      mmedelementsizebits: 8,
      mmedrowcount: map.yAxis.count,
      mmedcolcount: map.xAxis.count,
      mmedmajorstridebits: 0,
      mmedminorstridebits: 0,
    }),
    text("units", mapUnit(map)),
    text("decimalpl", 2),
    text("min", map.minValue),
    text("max", map.maxValue),
    text("outputtype", 1),
    ...equations,
  ]);
};

const tableBlock = (map: EcuMap) =>
  block("XDFTABLE", { uniqueid: map.dataAddressString, flags: "0x30" }, [
    text("title", map.name),
    text(
      "description",
      (() => {
        const info = getMapInfo(map);
        return `${info.confidence}. ${info.purpose} Activation: ${info.activation} Evidence: ${info.evidence} ${info.structure} Selection: ${info.selectionLabel}. ${info.selection} ${info.temperatureNote}`;
      })()
    ),
    // CATEGORYMEM numbers are 1-based, CATEGORY indexes are 0-based.
    empty("CATEGORYMEM", { index: 0, category: map.category + 1 }),
    ...(map.isAxis
      ? [
          empty("CATEGORYMEM", {
            index: 1,
            category: MapCategories.MapAxis + 1,
          }),
        ]
      : []),
    axisBlock("x", map.xAxis),
    axisBlock("y", map.yAxis),
    dataBlock(map),
  ]);

export interface XdfOptions {
  maps: EcuMap[];
  groups: Pick<MapGroup, "name" | "category">[];
  /** Size of the ROM in bytes. */
  romSize: number;
}

export const buildXdf = ({ maps, groups, romSize }: XdfOptions) =>
  block("XDFFORMAT", { version: "1.70" }, [
    block("XDFHEADER", {}, [
      text("flags", "0x1"),
      text("description", ""),
      empty("BASEOFFSET", { offset: 0, subtract: 0 }),
      empty("DEFAULTS", {
        datasizeinbits: 8,
        sigdigits: 2,
        outputtype: 1,
        signed: 0,
        lsbfirst: 0,
        float: 0,
      }),
      empty("REGION", {
        type: "0xFFFFFFFF",
        startaddress: "0x0",
        size: `0x${romSize.toString(16)}`,
        regioncolor: "0x0",
        regionflags: "0x0",
        name: "Binary File",
        desc: "This region describes the bin file edited by this XDF",
      }),
      ...groups.map((g) =>
        empty("CATEGORY", {
          index: `0x${g.category.toString(16)}`,
          name: g.name,
        })
      ),
    ]),
    ...maps.map(tableBlock),
  ]) + "\n";
