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
  // Only the 32K record layout is understood. A plausible RPM alone cannot
  // establish that the same offsets mean the same thing in the 64K firmware.
  if (buffer.length !== 0x8000) return [];
  // Record: FF FF 02 01 01 [two other bytes] [value] [exponent].
  const pattern = [0xff, 0xff, 0x02, 0x01, 0x01];
  const maps: EcuMap[] = [];
  let from = 0;

  for (;;) {
    const hit = findPattern(buffer, pattern, from);
    if (hit === -1) break;
    const location = hit + 7;
    from = hit + 1;
    if (location + 1 >= buffer.length) continue;

    const limiter = new RevLimiter(
      location,
      buffer[location],
      buffer[location + 1]
    );
    const rpm = limiter.toRPM;
    if (!(rpm >= MIN_PLAUSIBLE_RPM && rpm <= MAX_PLAUSIBLE_RPM)) continue;

    maps.push(
      EcuMap.fromValues({
        name: `Rev Limiter ${maps.length + 1}`,
        category: MapCategories.RevLimiter,
        address: location,
        dataAddress: location,
        rawValues: [limiter.byte1],
        values: [rpm],
        converter: rpmConverter(limiter.factor),
      })
    );
  }
  // The supported layout has two records. Extra candidates are ambiguous;
  // invalid early hits must not hide the real pair later in the ROM.
  return maps.length === 2 ? maps : [];
};
