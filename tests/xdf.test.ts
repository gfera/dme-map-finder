import { XMLParser, XMLValidator } from "fast-xml-parser";
import { describe, expect, it } from "vitest";
import { createMapGroups } from "../src/utils/map-base";
import { buildXdf } from "../src/utils/xdf";
import { EcuMap, MapCategories } from "../src/models/map";
import { analyze, ROMS } from "./rom";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  isArray: (name) =>
    ["XDFTABLE", "XDFAXIS", "LABEL", "MATH", "CATEGORYMEM"].includes(name),
});

const xdfOf = (file: string) => {
  const { all, bytes } = analyze(file);
  const xml = buildXdf({
    maps: all,
    groups: createMapGroups(),
    romSize: bytes.length,
  });
  return { all, xml, doc: parser.parse(xml).XDFFORMAT };
};

describe.each(ROMS)("$file", ({ file }) => {
  const { all, xml, doc } = xdfOf(file);

  it("is well formed XML with one table per map", () => {
    expect(XMLValidator.validate(xml)).toBe(true);
    expect(doc.XDFTABLE).toHaveLength(all.length);
  });

  it("gives every table a different id", () => {
    const ids = doc.XDFTABLE.map((t: any) => t["@uniqueid"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("points every table to its data", () => {
    doc.XDFTABLE.forEach((table: any, i: number) => {
      const z = table.XDFAXIS.find((a: any) => a["@id"] === "z");
      expect(z.EMBEDDEDDATA["@mmedaddress"]).toBe(all[i].dataAddressString);
      expect(z.EMBEDDEDDATA["@mmedaddress"]).not.toBe("0x0000");
    });
  });

  it("labels every axis with as many values as it has", () => {
    for (const table of doc.XDFTABLE) {
      const x = table.XDFAXIS.find((a: any) => a["@id"] === "x");
      expect(x.LABEL?.length ?? 0).toBe(Number(x.indexcount));
    }
  });

  it("is ASCII", () => {
    expect(xml).toMatch(/^[\x00-\x7f]*$/);
  });
});

describe("the contents", () => {
  const { doc, all } = xdfOf("bertone.bin");
  const table = (title: string) =>
    doc.XDFTABLE.find((t: any) => t.title === title);

  it("covers the whole ROM", () => {
    expect(doc.XDFHEADER.REGION["@size"]).toBe("0x8000");
    expect(xdfOf("m43b18_661.bin").doc.XDFHEADER.REGION["@size"]).toBe(
      "0x10000"
    );
  });

  it("numbers categories from 1 in the tables and from 0 in the header", () => {
    const header = doc.XDFHEADER.CATEGORY.map((c: any) => c["@index"]);
    expect(header).toContain("0x0");
    const ignition = table("Advance High (BTDC)");
    expect(Number(ignition.CATEGORYMEM[0]["@category"])).toBe(
      MapCategories.Ignition + 1
    );
  });

  it("files axis tables under Map Axis as well", () => {
    const axis = table("[AXIS] Advance High (BTDC) - RPM");
    expect(axis.CATEGORYMEM.map((c: any) => Number(c["@category"]))).toEqual([
      MapCategories.Ignition + 1,
      MapCategories.MapAxis + 1,
    ]);
    expect(table("Advance High (BTDC)").CATEGORYMEM).toHaveLength(1);
  });

  it("converts an axis table from deltas", () => {
    const z = table("[AXIS] Advance High (BTDC) - RPM").XDFAXIS.find(
      (a: any) => a["@id"] === "z"
    );
    expect(z.MATH.map((m: any) => m["@equation"])).toEqual([
      "X",
      "CELL(ROW();COL()+1;FALSE)-X*40",
      "(10240-X*40)",
    ]);
  });

  it("converts the rev limiter to RPM", () => {
    const z = table("Rev Limiter 1").XDFAXIS.find((a: any) => a["@id"] === "z");
    expect(z.MATH[0]["@equation"]).toBe("7500000/(X*8)");
    expect(z.EMBEDDEDDATA["@mmedaddress"]).toBe("0x42d5");
  });

  it("escapes what XML cannot hold", () => {
    const map = EcuMap.fromValues({
      name: `A & B <"λ">`,
      category: MapCategories.Unknown,
      address: 0x4800,
      dataAddress: 0x4800,
      rawValues: [1],
      values: [1],
    });
    const xml = buildXdf({ maps: [map], groups: [], romSize: 0x8000 });
    expect(XMLValidator.validate(xml)).toBe(true);
    expect(xml).toContain(
      "<title>A &amp; B &lt;&quot;&#955;&quot;&gt;</title>"
    );
    expect(all.length).toBeGreaterThan(0);
  });
});
