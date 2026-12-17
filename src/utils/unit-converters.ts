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

/**
 * The M43 programs place 0° at raw 60 instead of 30. `ignitionConverter` reads
 * which one a ROM uses.
 */
export const CIgnitionBTDC45 = new UnitConverter(
  "Ignition",
  (v: number) => v * 0.75 - 45,
  "(X*0.75)-45",
  "",
  "(X*0.75)"
);

/** Angles without a zero offset, such as dwell. */
export const CCrankAngle = new UnitConverter(
  "Crank angle",
  (v: number) => v * 0.75,
  "X*0.75",
  "° crank"
);

/** The idle control works in steps of 10 rpm. */
export const CIdleTarget = new UnitConverter(
  "Idle RPM",
  (v: number) => v * 10,
  "X*10",
  "rpm"
);

export const CInjectorTime = new UnitConverter(
  "Injector time",
  (v: number) => Math.round(v) / 100,
  "X*0.01",
  "ms"
);

export const CFactor128 = new UnitConverter(
  "Factor",
  (v: number) => Math.round((v / 128) * 1000) / 1000,
  "X/128",
  "× (1 = no change)"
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
/** 64K program: a different ADC divider and coolant table than the 32K ones. */
export const CVolts64K = new UnitConverter(
  "Volts",
  (v: number) => parseFloat((v * 0.0941).toFixed(1)),
  "X*0.0941",
  "v"
);
export const CCoolant64K = new UnitConverter(
  "Coolant",
  (v: number) => parseFloat((v * 0.706 - 40).toFixed(1)),
  "X*0.706-40",
  "c",
  "X*0.706"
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
