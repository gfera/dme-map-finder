import { EcuMap, MapCategories } from "../models/map";
import { findPattern } from "./misc";
import { UnitConverter } from "./unit-converters";

const LimiterConversionFactor = 7500000;
// Anything outside this is not a rev limiter: the ROM has some other layout.
const MIN_PLAUSIBLE_RPM = 1000;
const MAX_PLAUSIBLE_RPM = 12000;

export class RevLimiter {
  public factor: number;
  constructor(
    public location: number,
    public byte1: number,
    public byte2: number
  ) {
    this.factor = Math.pow(2, this.byte2);
  }

  get toRPM() {
    return Math.round(LimiterConversionFactor / (this.byte1 * this.factor));
  }
}

const rpmConverter = (factor: number) =>
  new UnitConverter(
    "Rev Limiter",
    (v) => Math.round(LimiterConversionFactor / (v * factor)),
    `${LimiterConversionFactor}/(X*${factor})`,
    "rpm"
  );

export const findRevLimiter = (buffer: Uint8Array): EcuMap[] => {
  // Limiter pattern: ffff020101[value][exponent]. It appears twice.
  const pattern = [0xff, 0xff, 0x02, 0x01, 0x01];
  const maps: EcuMap[] = [];
  let from = 0;

  for (let n = 1; n <= 2; n++) {
    const hit = findPattern(buffer, pattern, from);
    if (hit === -1) break;
    const location = hit + 7;
    from = location;

    const limiter = new RevLimiter(
      location,
      buffer[location],
      buffer[location + 1]
    );
    const rpm = limiter.toRPM;
    if (!(rpm >= MIN_PLAUSIBLE_RPM && rpm <= MAX_PLAUSIBLE_RPM)) continue;

    maps.push(
      EcuMap.fromValues({
        name: `Rev Limiter ${n}`,
        category: MapCategories.RevLimiter,
        address: location,
        dataAddress: location,
        rawValues: [limiter.byte1],
        values: [rpm],
        converter: rpmConverter(limiter.factor),
      })
    );
  }
  return maps;
};
