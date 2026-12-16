import { findDescriptor, MapDescriptor } from "../utils/map-descriptors";
import {
  CAFR,
  CBase,
  CIgnitionBTDC,
  UnitConverter,
} from "../utils/unit-converters";

/** An axis never has more than this many breakpoints. */
export const MAX_AXIS_COUNT = 32;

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

interface FoundAxes {
  x: MapAxis;
  y: MapAxis;
}

/**
 * Reads the axes of the map that starts at `address`.
 *
 * `span` is the distance to the next map in the pointer table. When it matches the size of the
 * map exactly, the structure alone proves the map is real, even if its descriptors are unknown.
 * The last map has no next one (`Infinity`), so there we require known descriptors.
 */
const findAxes = (
  bytes: number[],
  address: number,
  span: number
): FoundAxes | null => {
  const xCount = bytes[address + 1] ?? 0;
  if (xCount < 2 || xCount > MAX_AXIS_COUNT) return null;

  const xDescriptor = findDescriptor(bytes[address]);
  const x = new MapAxis(
    address,
    xDescriptor,
    xCount,
    bytes.slice(address + 2, address + 2 + xCount)
  );

  const yAddress = address + x.totalSize;
  const yCount = bytes[yAddress + 1] ?? 0;
  const yDescriptor = findDescriptor(bytes[yAddress] ?? 0);
  const yPossible =
    yCount >= 2 &&
    yCount <= MAX_AXIS_COUNT &&
    yAddress + 2 + yCount + xCount * yCount <= bytes.length;
  const makeY = () =>
    new MapAxis(
      yAddress,
      yDescriptor,
      yCount,
      bytes.slice(yAddress + 2, yAddress + 2 + yCount)
    );

  const size1D = x.totalSize + xCount;
  const size2D = x.totalSize + yCount + 2 + xCount * yCount;

  if (span === size1D) return { x, y: MapAxis.none() };
  if (yPossible && span === size2D) return { x, y: makeY() };

  // No exact fit: be strict about what the descriptors say.
  if (!xDescriptor.known) return null;
  if (yPossible && yDescriptor.known && size2D <= span) {
    return { x, y: makeY() };
  }
  return { x, y: MapAxis.none() };
};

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
  public dataAddress = 0;
  public xAxis: MapAxis = MapAxis.none();
  public yAxis: MapAxis = MapAxis.none();
  public rawValues: number[] = [];
  public values: number[] = [];
  public converter: UnitConverter = CBase;
  public createAxisMaps = false;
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
    const axes = findAxes(bytes, address, span);
    if (!axes) {
      map._isValid = false;
      return map;
    }
    map.xAxis = axes.x;
    map.yAxis = axes.y;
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
    const wotMap = xSize >= 16 && ySize === 1 && !xAxis.isSensor;
    const idleMap =
      xAxis.isCoolant &&
      xSize === 4 &&
      this.maxRawValue <= 150 &&
      this.minRawValue >= 60;

    if (wotMap) {
      if (this.couldBeIgnition()) {
        this.setAsIgnitionMap("WOT");
      } else if (this.couldBeFuel()) {
        this.setAsFuelMap("WOT");
      }
      this.createAxisMaps = !!xAxis.descriptor?.known;
    } else if (rpmVsLoad && bigMap && this.maxRawValue < 250) {
      const label = yAxis.minValue < 3 ? "Low" : "High";
      if (this.couldBeIgnition()) {
        this.setAsIgnitionMap(label);
      } else if (this.couldBeFuel()) {
        this.setAsFuelMap(label);
      }
      this.createAxisMaps = true;
    } else if (idleMap) {
      this.category = MapCategories.Idle;
      this.name = "Idle speed";
    } else if (xAxis.isRPM && yAxis.isIAT && this.couldBeFuel()) {
      this.setAsFuelMap();
      this.name = "Fuel Enrichment vs IAT";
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
