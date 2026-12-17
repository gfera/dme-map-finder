import type { MapUsage } from "../utils/map-usage";
import type { MapInterpretation } from "../utils/map-info";
import { findDescriptor, MapDescriptor } from "../utils/map-descriptors";
import {
  CAFR,
  CBase,
  CIgnitionBTDC,
  UnitConverter,
} from "../utils/unit-converters";

import { MapLayout, readMapLayout } from "../utils/map-structure";

export { MAX_AXIS_COUNT } from "../utils/map-structure";

const toHex4 = (value: number) =>
  "0x" + Math.max(value, 0).toString(16).padStart(4, "0");

const toHex2 = (value: number) => "0x" + value.toString(16).padStart(2, "0");

const min = (values: number[]) => (values.length ? Math.min(...values) : 0);
const max = (values: number[]) => (values.length ? Math.max(...values) : 0);

export class MapAxis {
  public values: number[] = [];
  private _minRawValue = 0;
  private _maxRawValue = 0;
  private _minValue = 0;
  private _maxValue = 0;

  constructor(
    public address: number,
    public descriptor: MapDescriptor | null,
    public count: number,
    public rawValues: number[]
  ) {
    this.calcValues();
  }

  /** The "axis" of a one-dimensional map: it is not in the ROM. */
  static none() {
    return new MapAxis(-1, null, 1, []);
  }

  /** Axis of a table that edits another axis: its columns are just 1..count. */
  static index(address: number, count: number) {
    const axis = new MapAxis(address, null, count, []);
    axis.values = Array.from({ length: count }, (_, i) => i + 1);
    return axis;
  }

  /** Bytes taken in the ROM: descriptor, count and the deltas. */
  get totalSize() {
    return this.count > 1 ? this.count + 2 : 0;
  }
  get size() {
    return this.count;
  }
  get isRPM() {
    return this.descriptor?.name === "RPM";
  }
  get isLoad() {
    return this.descriptor?.name === "Load";
  }
  get isCoolant() {
    return this.descriptor?.name === "CTS";
  }
  get isIAT() {
    return this.descriptor?.name === "IAT";
  }
  get isSensor() {
    const str = this.descriptor?.name.toLowerCase() || "";
    return str.indexOf("linearization") >= 0 || str.indexOf("constant") >= 0;
  }
  /** Name for titles. Descriptors we cannot name show their byte. */
  get label() {
    if (!this.descriptor) return "";
    return this.descriptor.known
      ? this.descriptor.name
      : `Unknown ${toHex2(this.descriptor.value)}`;
  }
  get addressString() {
    return toHex4(this.address);
  }

  refresh(bytes: ArrayLike<number>) {
    if (!this.rawValues.length) return;
    this.rawValues = Array.from(
      { length: this.count },
      (_, i) => bytes[this.address + 2 + i]
    );
    this.calcValues();
  }

  private calcValues() {
    // The axis is stored as deltas: value[i] = 256 - sum(raw[i..n-1])
    let sum = 0;
    const values: number[] = new Array(this.rawValues.length);
    for (let i = this.rawValues.length - 1; i >= 0; i--) {
      sum += this.rawValues[i];
      values[i] = 256 - sum;
    }
    this.values = values;
    this._minRawValue = min(this.rawValues);
    this._maxRawValue = max(this.rawValues);

    const conversion = this.descriptor?.conversion;
    if (conversion) {
      this.values = this.values.map((v) => conversion(v));
      this._maxValue = max(this.values);
      this._minValue = min(this.values);
    }
  }

  get minValue() {
    return this._minValue;
  }
  get maxValue() {
    return this._maxValue;
  }
  get minRawValue() {
    return this._minRawValue;
  }
  get maxRawValue() {
    return this._maxRawValue;
  }
}

export interface CustomMapOptions {
  name: string;
  category: MapCategories;
  address: number;
  dataAddress: number;
  rawValues: number[];
  values: number[];
  converter?: UnitConverter;
}

/**
 * A table of the ECU. Create it with one of the static factories:
 * - `detect`: from the bytes at a pointer of the map table.
 * - `fromAxis`: a table that edits an axis of another map.
 * - `fromValues`: for data that is not in the map table (rev limiter, AFM).
 */
export class EcuMap {
  public interpretation?: MapInterpretation;
  public usage?: MapUsage;
  public runtimeUse?: string;
  public dataAddress = 0;
  public xAxis: MapAxis = MapAxis.none();
  public yAxis: MapAxis = MapAxis.none();
  public rawValues: number[] = [];
  public values: number[] = [];
  public converter: UnitConverter = CBase;
  public createAxisMaps = false;
  public structureEvidence: MapLayout["evidence"] | null = null;
  public classificationAmbiguous = false;
  public baseAxisMap: MapAxis | null = null;
  public name = "Unknown";
  public category: MapCategories = MapCategories.Unknown;

  private _isValid = true;
  private _minRawValue = 0;
  private _maxRawValue = 0;
  private _minValue = 0;
  private _maxValue = 0;

  private constructor(public address: number) {}

  static detect(address: number, bytes: number[], span: number) {
    const map = new EcuMap(address);
    const layout = readMapLayout(bytes, address, span);
    if (!layout) {
      map._isValid = false;
      return map;
    }
    const makeAxis = (at: number, count: number) =>
      new MapAxis(
        at,
        findDescriptor(bytes[at], bytes.length === 0x10000),
        count,
        bytes.slice(at + 2, at + 2 + count)
      );
    map.xAxis = makeAxis(address, layout.xCount);
    if (layout.yCount > 1)
      map.yAxis = makeAxis(address + map.xAxis.totalSize, layout.yCount);
    map.structureEvidence = layout.evidence;
    map.readData(bytes);
    map.classify();
    return map;
  }

  static fromAxis(address: number, baseAxisMap: MapAxis) {
    const map = new EcuMap(address);
    map.baseAxisMap = baseAxisMap;
    map.xAxis = MapAxis.index(address, baseAxisMap.count);
    map.dataAddress = baseAxisMap.address + 2;
    map.rawValues = baseAxisMap.rawValues;
    map.values = baseAxisMap.values;
    map.converter = baseAxisMap.descriptor?.converter ?? CBase;
    map.updateRange();
    return map;
  }

  static fromValues(options: CustomMapOptions) {
    const map = new EcuMap(options.address);
    map.name = options.name;
    map.category = options.category;
    map.dataAddress = options.dataAddress;
    map.rawValues = options.rawValues;
    map.values = options.values;
    map.converter = options.converter ?? CBase;
    map.xAxis = MapAxis.index(0, options.rawValues.length);
    map.updateRange();
    return map;
  }

  get isValid() {
    return this._isValid;
  }
  get isAxis() {
    return this.baseAxisMap !== null;
  }
  get minValue() {
    return this._minValue;
  }
  get maxValue() {
    return this._maxValue;
  }
  get minRawValue() {
    return this._minRawValue;
  }
  get maxRawValue() {
    return this._maxRawValue;
  }
  get addressString() {
    return toHex4(this.address);
  }
  get dataAddressString() {
    return toHex4(this.dataAddress);
  }

  /** Refresh values without reclassifying a user-edited table or replacing its identity. */
  refresh(bytes: ArrayLike<number>) {
    this.xAxis.refresh(bytes);
    this.yAxis.refresh(bytes);
    this.baseAxisMap?.refresh(bytes);
    this.rawValues = Array.from(
      { length: this.rawValues.length },
      (_, i) => bytes[this.dataAddress + i]
    );
    this.values = this.baseAxisMap
      ? [...this.baseAxisMap.values]
      : this.rawValues.map(this.converter.converter);
    this.updateRange();
  }

  /** Replace the name and scale guessed from the shape with better evidence. */
  relabel(name: string, category: MapCategories, converter?: UnitConverter) {
    this.name = name;
    this.category = category;
    this.converter = converter ?? CBase;
    this.values = this.rawValues.map(this.converter.converter);
    this.classificationAmbiguous = false;
    this.updateRange();
  }

  private readData(bytes: number[]) {
    const { xAxis, yAxis } = this;
    const dataSize = xAxis.count * yAxis.count;
    this.dataAddress = this.address + xAxis.totalSize + yAxis.totalSize;
    this.rawValues = bytes.slice(this.dataAddress, this.dataAddress + dataSize);
    this.values = this.rawValues;
    this.updateRange();
  }

  /** Raw and converted limits. The converted ones are what the raw byte can represent. */
  private updateRange() {
    this._minRawValue = min(this.rawValues);
    this._maxRawValue = max(this.rawValues);
    const { min: lo, max: hi } = this.converter.range;
    this._minValue = Math.round(lo * 100) / 100;
    this._maxValue = Math.round(hi * 100) / 100;
  }

  private couldBeIgnition() {
    const values = this.rawValues.map(CIgnitionBTDC.converter);
    return min(values) > -6 && max(values) < 60 && values.length > 2;
  }

  private couldBeFuel() {
    const values = this.rawValues.map(CAFR.converter);
    return min(values) >= 8 && max(values) <= 25 && values.length > 2;
  }

  private setAsIgnitionMap(label = "") {
    this.converter = CIgnitionBTDC;
    this.values = this.rawValues.map(CIgnitionBTDC.converter);
    this.name = ["Advance", label, "(BTDC)"].filter(Boolean).join(" ");
    this.category = MapCategories.Ignition;
    this.updateRange();
  }

  private setAsFuelMap(label = "") {
    this.converter = CAFR;
    this.values = this.rawValues.map(CAFR.converter);
    this.name = ["Fuel", label, "(AFR)"].filter(Boolean).join(" ");
    this.category = MapCategories.Injection;
    this.updateRange();
  }

  /** The first rule that matches decides the kind of map. */
  private classify() {
    const { xAxis, yAxis } = this;
    const xSize = xAxis.count;
    const ySize = yAxis.count;

    // Default: unknown
    this.name = `${xSize}x${ySize} ${xAxis.label}`;
    if (ySize > 1) this.name += ` vs ${yAxis.label}`;

    const rpmVsLoad = xAxis.isRPM && yAxis.isLoad;
    const bigMap = xSize >= 12 && xSize <= 16 && ySize >= 6 && ySize <= 16;
    const wotMap = xSize >= 16 && ySize === 1 && xAxis.isRPM;
    const idleMap =
      xAxis.isCoolant &&
      xSize === 4 &&
      ySize === 1 &&
      this.maxRawValue <= 150 &&
      this.minRawValue >= 60;

    if (wotMap || (rpmVsLoad && bigMap && this.maxRawValue < 250)) {
      const ignition = this.couldBeIgnition();
      const fuel = this.couldBeFuel();
      const label = wotMap ? "WOT" : yAxis.minValue < 3 ? "Low" : "High";
      this.classificationAmbiguous = ignition && fuel;
      if (ignition && !fuel) this.setAsIgnitionMap(label);
      if (fuel && !ignition) this.setAsFuelMap(label);
      this.createAxisMaps = true;
    } else if (idleMap) {
      this.category = MapCategories.Idle;
      this.name = "Idle speed";
    } else if (xAxis.isRPM && yAxis.isIAT && this.couldBeFuel()) {
      this.classificationAmbiguous = this.couldBeIgnition();
      if (!this.classificationAmbiguous) {
        this.setAsFuelMap();
        this.name = "Fuel Enrichment vs IAT";
      }
    } else if (xAxis.isRPM && yAxis.descriptor?.name === "Volts") {
      this.category = MapCategories.Ignition;
      this.name = "Ignition Dwell";
    } else if (xAxis.isSensor) {
      this.category = MapCategories.Sensors;
    }
  }
}

export interface AsideMap {
  map: EcuMap;
  opened: boolean;
}

export interface MapGroup {
  name: string;
  category: MapCategories;
  items: AsideMap[];
}

export enum MapCategories {
  Sensors,
  Ignition,
  Injection,
  Idle,
  RevLimiter,
  MapAxis,
  AFM,
  Unknown,
}
