import { EcuMap, MapCategories } from "../models/map";
import { CIdleTarget } from "./unit-converters";

// Reviewed 32 KiB Bertone firmware. The dispatcher calls the setup that
// loads DPTR=0x43cc, then jumps into the idle controller. Match executable
// code, not the original calibration bytes, so edited ROMs still work.
const SIGNATURES: [number, string][] = [
  [0x217e, "127e98026ca4"],
  [0x7e98, "75734675748e78ba9043cc"],
  [
    0x6cbd,
    "7a043004077a023006027a03120400fd20040c300609740293b505004001fd740493b53600500cf5f074059325f0b536005003b3927630760c740093b5050072044002f505",
  ],
];

const matches = (bytes: ArrayLike<number>, at: number, hex: string) =>
  Array.from({ length: hex.length / 2 }, (_, i) =>
    parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  ).every((value, i) => bytes[at + i] === value);

/** Idle-related scalar calibrations, separate from the coolant target curves. */
export const findIdleOverrides = (bytes: ArrayLike<number>): EcuMap[] => {
  if (
    bytes.length !== 0x8000 ||
    !SIGNATURES.every(([at, hex]) => matches(bytes, at, hex))
  )
    return [];

  const definitions = [
    {
      address: 0x43cc,
      name: "Idle speed minimum (bit 76)",
      confidence: "Firmware-linked" as const,
      purpose: "Conditional minimum idle target, in steps of 10 rpm.",
      activation:
        "When bit76 is set and bit04 is clear, the code raises RAM 0x05 to at least this value. A/C involvement is a hypothesis, not a verified input assignment.",
      evidence:
        "Dispatcher 0x217e, DPTR setup 0x7e98, lookup and comparison 0x6cf3–0x6d00.",
    },
    {
      address: 0x43ce,
      name: "Conditional idle threshold (bit 06)",
      confidence: "Estimated" as const,
      purpose:
        "Idle-related threshold compared against RAM 0x05. RPM scaling is inferred from the idle controller; its final effect on the target is not established.",
      activation:
        "When bit04 is clear and bit06 is set, the code reads DPTR+2 and may replace R5. The physical meaning of these flags is unresolved; do not assume A/C.",
      evidence:
        "Dispatcher 0x217e, DPTR setup 0x7e98, lookup and comparison 0x6ccd–0x6cdb.",
    },
  ];

  return definitions.map(
    ({ address, name, confidence, purpose, activation, evidence }) => {
      const raw = bytes[address];
      const map = EcuMap.fromValues({
        name,
        category: MapCategories.Idle,
        address,
        dataAddress: address,
        rawValues: [raw],
        values: [CIdleTarget.converter(raw)],
        converter: CIdleTarget,
      });
      map.interpretation = { confidence, purpose, activation, evidence };
      return map;
    }
  );
};
