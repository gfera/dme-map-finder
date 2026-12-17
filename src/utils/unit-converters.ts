export class UnitConverter {
  /**
   * @param converter    raw byte -> displayed value (used on screen)
   * @param xdfconverter the same conversion as a TunerPro equation (used in the XDF). Keep both in sync.
   * @param xdfdelta     the slope-only part of the equation (no offset). Axis tables are stored as
   *                     deltas, and a delta converts without the offset. Defaults to `xdfconverter`.
   */
  constructor(
    public name: string,
    public converter: (v: number) => number,
    public xdfconverter: string,
    public unit: string = "",
    public xdfdelta: string = xdfconverter
  ) {}

  /** Lowest and highest displayed value a raw byte (0-255) can take. */
  get range() {
    const values: number[] = [];
    for (let raw = 0; raw <= 255; raw++) {
      const v = this.converter(raw);
      if (Number.isFinite(v)) values.push(v);
    }
    return { min: Math.min(...values), max: Math.max(...values) };
  }
}

export const CIgnitionBTDC = new UnitConverter(
  "Ignition",
  (v: number) => v * 0.75 - 22.5,
  "(X*0.75)-22.5",
  "",
  "(X*0.75)"
);

export const CLoad = new UnitConverter(
  "Load",
  (v: number) => Math.round(v * 0.05 * 10) / 10,
  "(X*0.05)",
  "ms"
);

export const CTPS = new UnitConverter(
  "TPS",
  (v: number) => Math.floor(v * 0.0433546 * 100) / 100,
  "(X*0.0433546)",
  "v"
);

export const CRPM = new UnitConverter(
  "RPM",
  (v: number) => parseFloat((v * 40).toFixed(1)),
  "X*40"
);

export const CAirTemperature = new UnitConverter(
  "Air Temp",
  (v: number) => parseFloat((v * 0.65 - 33.5).toFixed(1)),
  "X*0.65-33.5",
  "c",
  "X*0.65"
);
export const CVolts = new UnitConverter(
  "Volts",
  (v: number) => parseFloat((v * 0.0681).toFixed(1)),
  "X*0.0681",
  "v"
);
export const CCoolant = new UnitConverter(
  "Coolant",
  (v: number) => parseFloat((v * 0.65 - 33.5).toFixed(1)),
  "X*0.65-33.5",
  "c",
  "X*0.65"
);

export const CAFR = new UnitConverter(
  "AFR",
  (v: number) => parseFloat((1881.6 / v).toFixed(1)),
  "1881.6/X",
  "AFR"
);

export const CAirMass = new UnitConverter(
  "AirMass",
  (v: number) => parseFloat((v * 0.2).toFixed(1)),
  "X*0.2",
  "Kg/h"
);

export const CBase = new UnitConverter("Unknown", (v: number) => v, "X", "?");
