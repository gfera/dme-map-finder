import { MapCategories, type EcuMap } from "../models/map";
import {
  CAFR,
  CCrankAngle,
  CFactor128,
  CIdleTarget,
  CIgnitionBTDC,
  CIgnitionBTDC45,
  CInjectorTime,
  CLoad,
  CRPM,
  type UnitConverter,
} from "./unit-converters";

/**
 * What the program does with the value it reads from a map.
 *
 * Each role is recognized by the instructions around the lookup call, written as
 * hexadecimal bytes: `@` is the call itself and `..` any byte (addresses, constant
 * offsets and slot numbers change between firmwares). The same code does the same thing
 * in every ROM, whatever the address, so a role never depends on an ECU number.
 * Derivation and evidence: docs/agents/investigacion-semantica.md
 */
interface MapRole {
  signatures: string[];
  category: MapCategories;
  purpose: string;
  when: string;
  /** Omitted for the main maps, which are named after their shape. */
  name?: string;
  /** Tells apart two main maps of the same shape. */
  suffix?: string;
  converter?: UnitConverter;
}

const CLOSED = "closed throttle (idle or overrun)";
const IGNITION_TERM = "Read on every ignition calculation.";
const FUEL_TERM = "Read on every fuel calculation.";
const START = "Only while the start flag is set (cranking).";
const AFTER_START =
  "After starting, until the after-start correction has decayed.";
const ACCELERATION =
  "When load rises quickly: throttle opening (acceleration enrichment).";
const TRANSIENT = "While filtering a load change, by throttle and speed.";
export const idleCondition = (map: EcuMap) => {
  const slots = new Set(map.usage?.selection.slots.map((s) => s.slot));
  if (slots.size !== 1 || map.name !== "Idle speed" || !map.interpretation)
    return;
  const [slot] = slots;
  return new Map([
    [2, "04 = 1, 06 = 0"],
    [3, "04 = 1, 06 = 1"],
    [4, "04 = 0, 06 = any"],
  ]).get(slot);
};
const IDLE =
  "Idle target selected by firmware flags 04 and 06. Physical inputs are unverified.";
const REGULATOR = "Every idle-speed control step.";
const LAMBDA = "While the closed-loop mixture (lambda) control is calculated.";

const { Ignition, Injection, Idle, Sensors } = MapCategories;

const ROLES: MapRole[] = [
  // Engine start
  {
    signatures: ["@ b5 3b 00 50 06 c2 41 c2 72"],
    name: "Start: end speed vs CTS",
    category: Injection,
    converter: CRPM,
    purpose: "Engine speed above which the ECU leaves the start phase.",
    when: START,
  },
  {
    signatures: ["@ b5 3b 00 40 08 74 02 93 b5 5a 00"],
    name: "Start: second phase speed vs CTS",
    category: Injection,
    converter: CRPM,
    purpose: "Engine speed that begins the second part of the start phase.",
    when: START,
  },
  {
    signatures: ["@ 12 .. .. ec 24 05 12 .. .. fc 30 7e .. 12"],
    name: "Start fuel vs CTS",
    category: Injection,
    purpose: "Fuel quantity for starting. Raw / 8 multiplies the base.",
    when: START,
  },
  {
    signatures: ["ec 24 05 12 .. .. fc 30 7e .. @ 12 .. .. 12 .. .. 12"],
    name: "Start fuel decay vs ignition events",
    category: Injection,
    purpose:
      "Reduces the start fuel as ignition events accumulate. Factor = raw / 256.",
    when: START,
  },
  {
    signatures: ["fc 30 7e .. 12 .. .. 12 .. .. @ 12"],
    name: "Start fuel factor vs RPM",
    category: Injection,
    purpose: "Start fuel by engine speed. Factor = raw / 256.",
    when: START,
  },
  {
    signatures: ["@ 12 .. .. ec 24 04 12 .. .. fc 30 7e 13 12"],
    name: "Hot start fuel vs IAT",
    category: Injection,
    purpose: "Fuel factor for starting. Raw 16 = no change.",
    when: "Only while cranking, in the hot-start branch.",
  },
  {
    signatures: ["fc 30 7e 13 12 .. .. 12 .. .. @ 12 .. .. ec 24 04"],
    name: "Hot start fuel vs time",
    category: Injection,
    purpose: "Fuel factor by time since start. Raw 16 = no change.",
    when: "Only while cranking, in the hot-start branch.",
  },

  // Ignition. Terms added to the angle go through one subroutine; see CIgnitionBTDC.
  {
    signatures: [
      "40 00 50 04 7a 00 80 02 7a .. @ 12 .. .. 74 0b 93",
      "93 12 .. .. @ 20 4b 05 12",
      "e5 2f c3 95 f0 12 .. .. 80 06 @ 12",
    ],
    category: Ignition,
    purpose: "Main ignition advance.",
    when: "",
  },
  // The 64K program interpolates between two maps by intake air temperature.
  {
    signatures: ["7a 00 12 .. .. f5 2e @ f5 2f c3 95 2e"],
    category: Ignition,
    purpose:
      "Main ignition advance with normal intake air. The program blends it towards the Hot Intake map as the air gets warmer.",
    when: "",
  },
  {
    signatures: ["80 19 7a 00 @ f5 2e 12"],
    category: Ignition,
    suffix: "Hot Intake",
    purpose:
      "Main ignition advance with hot intake air. The program blends it with the normal map by intake air temperature.",
    when: "",
  },
  {
    signatures: ["a4 20 44 08 7a .. @ 02"],
    name: "Advance Fallback (BTDC)",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Safe ignition map, without knock margin.",
    when: "Part load, when the knock control has reported a fault.",
  },
  {
    signatures: ["02 .. .. 7a .. @ 95 f0 75 a0 02"],
    name: "Advance Fallback WOT (BTDC)",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Safe ignition curve, without knock margin.",
    when: "Full throttle, when the knock control has reported a fault.",
  },
  {
    signatures: ["74 00 93 fd 7a 00 @ 12 .. .. 75 a0 00 78 64 ed f2"],
    name: "Ignition offset vs RPM",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance added to every ignition calculation.",
    when: `${IGNITION_TERM} All engine states.`,
  },
  {
    signatures: ["30 41 14 ee fd 7a 01 @ 12"],
    name: "Start ignition vs CTS",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance while starting.",
    when: START,
  },
  {
    signatures: ["f2 @ 78 .. f2 78 .. e2 f5 f0 7a 03 70 03 0a 80 06"],
    name: "After-start ignition amount vs CTS",
    category: Ignition,
    purpose:
      "Starting value of the after-start ignition correction. Zero disables it.",
    when: "Set while cranking; used after the engine starts.",
  },
  {
    signatures: ["70 03 0a 80 06 @ 78 .. f2"],
    name: "After-start idle ignition vs CTS",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance correction at idle by coolant temperature.",
    when: `At ${CLOSED}. ${AFTER_START}`,
  },
  {
    signatures: ["70 03 0a 80 06 12 .. .. 78 .. f2 @ 78 .. f2 e5 f0"],
    name: "Idle ignition correction vs CTS",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance correction at idle by coolant temperature.",
    when: `At ${CLOSED}.`,
  },
  {
    signatures: ["60 10 7a 05 @ f5 f0"],
    name: "After-start ignition weight",
    category: Ignition,
    purpose:
      "How much of the after-start coolant correction applies. Factor = raw / 256.",
    when: `Part load. ${AFTER_START}`,
  },
  {
    signatures: ["60 10 7a 05 12 .. .. f5 f0 @ 12"],
    name: "After-start ignition vs CTS",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance correction by coolant temperature, scaled by a weight.",
    when: `Part load. ${AFTER_START}`,
  },
  {
    signatures: ["7a 07 @ 78 .. f2 12 .. .. 78 .. f2 f5 f0"],
    name: "High-load ignition correction vs CTS",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance correction by coolant temperature.",
    when: "Above a fixed engine speed and load.",
  },
  {
    signatures: ["7a 07 12 .. .. 78 .. f2 @ 78 .. f2 f5 f0"],
    name: "High-load ignition correction vs IAT",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose: "Advance correction by intake air temperature.",
    when: "Above a fixed load.",
  },
  {
    signatures: ["a2 44 b0 4d 7a 09 @ f5 f0", "80 .. 7a 0d @ f5 f0 30 d5 01"],
    name: "Temperature ignition retard (CTS × IAT)",
    category: Ignition,
    purpose:
      "Ignition retard for hot coolant and intake air. Retard in degrees = raw × weight / 256 × 0.75; larger values retard more.",
    when: `${IGNITION_TERM} The weight table decides where it matters.`,
  },
  {
    signatures: ["f5 f0 50 01 0a @ a4", "f5 f0 30 d5 01 0a @ a4"],
    name: "Temperature retard weight",
    category: Ignition,
    purpose:
      "Multiplies the CTS × IAT ignition retard. Factor = raw / 256; it is not an advance or a mixture.",
    when: "",
  },
  {
    signatures: ["30 44 07 7a .. @ 80 05 7a .. 12 .. .. 78 .. f2"],
    name: "Retard before enrichment WOT",
    category: Ignition,
    converter: CCrankAngle,
    purpose: "Ignition retard tolerated before the mixture is enriched.",
    when: "Full throttle.",
  },
  {
    signatures: ["30 44 07 7a .. 12 .. .. 80 05 7a .. @ 78 .. f2"],
    name: "Retard before enrichment",
    category: Ignition,
    converter: CCrankAngle,
    purpose: "Ignition retard tolerated before the mixture is enriched.",
    when: "Any throttle position except full.",
  },
  {
    signatures: ["@ b4 08 00 50 02 74 08 f5 55 22"],
    name: "Ignition Dwell",
    category: Ignition,
    converter: CCrankAngle,
    purpose:
      "Coil charge angle (dwell). Lower battery voltage needs a longer one.",
    when: "Every ignition event, in all engine states.",
  },
  {
    signatures: ["c3 95 3c 50 03 f4 04 0a f5 03 @ 12"],
    name: "Idle stabilization ignition",
    category: Ignition,
    converter: CIgnitionBTDC,
    purpose:
      "Advance change that brings the engine back to its idle target. The axis is the speed error, in steps of 10 rpm. One curve serves speeds below the target and the other speeds above it.",
    when: "At idle.",
  },
  {
    signatures: [
      "30 38 .. 7a 00 78 .. @ f6 d2 39",
      "75 52 01 30 38 08 78 .. @ f6 d2 39",
    ],
    name: "Overrun end ignition retard",
    category: Ignition,
    converter: CCrankAngle,
    purpose: "Retard that softens the return of injection after a fuel cut.",
    when: "When injection resumes after an overrun fuel cut.",
  },

  // Overrun fuel cut
  {
    signatures: [
      "@ f5 2f 12 .. .. 25 2f f5 2f a2 06",
      "@ ff 12 .. .. 2f ff a2 06",
    ],
    name: "Overrun: resume speed vs CTS",
    category: Injection,
    converter: CRPM,
    purpose: "Engine speed at which injection resumes during overrun.",
    when: "Overrun, with the throttle closed.",
  },
  {
    signatures: ["f5 2f @ 25 2f f5 2f a2 06", "12 .. .. ff @ 2f ff a2 06"],
    name: "Overrun: resume speed vs RPM drop",
    category: Injection,
    converter: CRPM,
    purpose: "Added to the resume speed when engine speed falls quickly.",
    when: "Overrun, with the throttle closed.",
  },
  {
    signatures: ["93 25 2f f5 30 @ f5 31", "74 03 93 2f fe @ fd"],
    name: "Overrun: load threshold",
    category: Injection,
    converter: CLoad,
    purpose: "Load below which the overrun fuel cut is allowed.",
    when: "Overrun, with the throttle closed.",
  },

  // Fuel
  {
    signatures: [
      "74 .. 93 b5 40 00 40 01 0a @ 12",
      "7a 00 @ 12 .. .. 75 a0 00 78 20 ef f2",
    ],
    category: Injection,
    purpose:
      "Main fuel correction. The program multiplies the base injection by raw / 128, so a higher raw value is richer. The AFR-equivalent is 14.7 × 128 / raw.",
    when: "",
  },
  {
    signatures: [
      "93 f5 f0 7a .. @ a4 af f0 fe 7c 02",
      "02 21 3c 7a 12 @ ff 7e 00 7c 01",
    ],
    name: "Fuel correction vs IAT",
    category: Injection,
    converter: CAFR,
    purpose:
      "Multiplies the base injection by raw / 128 to allow for air density; it is not an AFR target.",
    when: `${FUEL_TERM} All engine states.`,
  },
  {
    signatures: ["@ f5 f0 12 .. .. a4 20 d2"],
    name: "Warm-up enrichment vs CTS",
    category: Injection,
    purpose:
      "Extra fuel for a cold engine. Fuel factor = 1 + raw × weight / 256 / 128.",
    when: "While the coolant temperature gives a value above zero. One curve serves closed throttle and the other open throttle.",
  },
  {
    signatures: ["f5 f0 @ a4 20 d2", "e3 60 0f 0a 0a @ f5 f0"],
    name: "Warm-up enrichment weight",
    category: Injection,
    purpose: "Scales the warm-up enrichment. Factor = raw / 256.",
    when: "While warming up.",
  },
  {
    signatures: ["e3 60 0f 0a 0a 12 .. .. f5 f0 @ a4 74 ff 80"],
    name: "Warm-up enrichment vs CTS (second set)",
    category: Injection,
    purpose: "Extra fuel for a cold engine, scaled by its own weight table.",
    when: "While warming up with the throttle open. What selects this set was not identified.",
  },
  {
    signatures: ["@ f5 f0 a2 79 82 7d"],
    name: "After-start enrichment vs CTS",
    category: Injection,
    purpose: "Extra fuel just after starting. It decays with time.",
    when: AFTER_START,
  },
  {
    signatures: ["80 25 7a .. @ f5 f0 12 .. .. 25 f0"],
    name: "Hot after-start enrichment vs IAT",
    category: Injection,
    purpose: "Extra fuel after a hot restart. It decays with time.",
    when: AFTER_START,
  },
  {
    signatures: ["80 25 7a .. 12 .. .. f5 f0 @ 25 f0"],
    name: "Hot after-start enrichment vs time",
    category: Injection,
    purpose: "Extra fuel after a hot restart, by time since start.",
    when: AFTER_START,
  },
  {
    signatures: ["@ f5 6c 20 45 09"],
    name: "Injector dead time",
    category: Injection,
    converter: CInjectorTime,
    purpose:
      "Time added to every injection because injectors open more slowly at low battery voltage.",
    when: "Every injection, in all engine states.",
  },
  {
    signatures: [
      "@ f5 62 12 .. .. f5 f0 12 .. .. a4",
      "f5 6c 20 45 09 @ f5 62",
      "b4 02 00 50 08 @ f5 62",
    ],
    name: "Load filter vs RPM",
    category: Injection,
    purpose: "How quickly the calculated load follows the air flow signal.",
    when: TRANSIENT,
  },
  {
    signatures: ["12 .. .. f5 62 @ f5 f0 12 .. .. a4"],
    name: "Acceleration enrichment",
    category: Injection,
    purpose: "Extra fuel for a load increase, multiplied by a coolant factor.",
    when: ACCELERATION,
  },
  {
    signatures: ["f5 62 12 .. .. f5 f0 @ a4"],
    name: "Acceleration enrichment vs CTS",
    category: Injection,
    purpose: "Coolant factor of the acceleration enrichment.",
    when: ACCELERATION,
  },

  // Idle
  {
    signatures: ["7a 04 30 04 07 7a 02 30 06 02 7a 03 @ fd 20 04 0c"],
    name: "Idle speed",
    category: Idle,
    converter: CIdleTarget,
    purpose: "Target idle speed by coolant temperature.",
    when: IDLE,
  },
  {
    signatures: ["30 41 10 7a 01 @ b5 3c 00"],
    name: "Idle control start speed vs CTS",
    category: Idle,
    converter: CIdleTarget,
    purpose: "Engine speed at which idle control begins after starting.",
    when: START,
  },
  {
    signatures: ["50 13 78 2f 7a 00 @ f5 f0 e5 05"],
    name: "Idle target filter vs CTS",
    category: Idle,
    purpose: "How quickly the idle target follows a change.",
    when: REGULATOR,
  },
  {
    signatures: ["7a 05 30 4c 01 0a @ 8b f0"],
    name: "Idle control integral gain",
    category: Idle,
    purpose:
      "Integral gain of the idle air control, by speed error in steps of 10 rpm. One curve serves speeds below the target and the other speeds above it.",
    when: REGULATOR,
  },
  {
    signatures: ["20 4c 0a 7a 07 @ 8b f0"],
    name: "Idle control proportional gain",
    category: Idle,
    purpose:
      "Proportional gain of the idle air control, by speed error in steps of 10 rpm.",
    when: "Idle-speed control, on one side of the target only.",
  },
  {
    signatures: ["d2 71 7a 08 @ b5 40 00"],
    name: "Idle control load limit vs CTS",
    category: Idle,
    converter: CLoad,
    purpose: "Load threshold compared by the idle air control.",
    when: REGULATOR,
  },
  {
    signatures: ["30 73 0d 7a 09 @ 25 f0"],
    name: "Idle control addition vs RPM",
    category: Idle,
    purpose: "Added to the idle control output.",
    when: "Idle-speed control, while a state flag is set.",
  },
  {
    signatures: ["30 41 11 7a 03 @ fb 12"],
    name: "Start idle air vs CTS",
    category: Idle,
    purpose: "Idle valve opening for starting.",
    when: START,
  },
  {
    signatures: ["30 41 11 7a 03 12 .. .. fb @ 12"],
    name: "Start idle air vs RPM",
    category: Idle,
    purpose: "Change of the idle valve opening as engine speed rises.",
    when: START,
  },
  {
    signatures: [
      "7a 01 30 38 02 7a 02 @",
      "30 38 07 7a 02 @ 80",
      "80 2c 7a 01 @ fb",
      "80 .. 7a 01 @ fb",
    ],
    name: "Idle air pilot",
    category: Idle,
    purpose: "Base opening of the idle valve by coolant temperature and speed.",
    when: "Engine running. One table is for normal running and the other for the overrun fuel cut.",
  },

  // Mixture control and inputs
  {
    signatures: [
      "02 21 78 7a 00 @ 78 13 f2",
      "78 13 f2 08 @ f2 08",
      "78 13 f2 08 12 .. .. f2 08 @ f2",
      "78 1e 7a 03 @ f2",
      "f2 08 7a 04 @ f2",
    ],
    name: "Lambda control parameter",
    category: Injection,
    purpose: "Controller setting. Which of its constants was not identified.",
    when: LAMBDA,
  },
  {
    signatures: ["7a 00 @ 78 5a f2 22", "7a 00 @ 78 5c f2 22"],
    name: "Battery voltage correction",
    category: Sensors,
    converter: CFactor128,
    purpose:
      "Factor that rises as battery voltage falls. 1 = no change. Which output it corrects was not identified.",
    when: "All engine states.",
  },
  {
    signatures: ["a2 41 92 72 22 7a 00 @ f5 31"],
    name: "Closed throttle threshold",
    category: Sensors,
    purpose:
      "Throttle angle, above the learned stop, below which the throttle counts as closed.",
    when: "All engine states. It decides which maps the other rules read.",
  },
  {
    signatures: ["50 02 74 ff f5 31 @ f5 32 22"],
    name: "Full throttle threshold",
    category: Sensors,
    purpose:
      "Throttle angle, above the learned stop, from which the full-throttle curves are used.",
    when: "All engine states. It decides which maps the other rules read.",
  },
  {
    signatures: ["e5 37 f4 fc 7a .. @ f5 37"],
    name: "IAT sensor linearization",
    category: Sensors,
    purpose: "Converts the intake air sensor reading into a temperature code.",
    when: "Every time the sensor is read.",
  },
  {
    signatures: ["e5 38 f4 fc @ f5 38 22", "e5 38 f4 fc 7a 00 @ f5 38 22"],
    name: "CTS sensor linearization",
    category: Sensors,
    purpose: "Converts the coolant sensor reading into a temperature code.",
    when: "Every time the sensor is read.",
  },
];

interface Signature {
  role: MapRole;
  /** Offset from the call, expected byte. */
  bytes: [number, number][];
}

const SIGNATURES: Signature[] = ROLES.flatMap((role) =>
  role.signatures.map((text) => {
    const tokens = text.trim().split(/\s+/);
    const call = tokens.indexOf("@");
    return {
      role,
      bytes: tokens.flatMap((token, i): [number, number][] =>
        token === "@" || token === ".."
          ? []
          : // The call itself takes three bytes.
            [[i < call ? i - call : i - call + 2, parseInt(token, 16)]]
      ),
    };
  })
);

/** Role of the lookup call at a file offset, or null if none or several match. */
export const roleAt = (bytes: ArrayLike<number>, call: number) => {
  const roles = new Set(
    SIGNATURES.filter((signature) =>
      signature.bytes.every(([offset, value]) => bytes[call + offset] === value)
    ).map(({ role }) => role)
  );
  return roles.size === 1 ? [...roles][0] : null;
};

/** The main maps and the retard weight have one table per throttle position. */
const byThrottle = (map: EcuMap) => {
  const { xAxis, yAxis } = map;
  if (!xAxis.isRPM) return null;
  if (xAxis.count >= 12)
    return yAxis.count === 1
      ? { label: "WOT", when: "Full throttle." }
      : {
          label: yAxis.minValue < 3 ? "Low" : "High",
          when: "Part load: throttle neither closed nor full. With a Low and High pair, engine load chooses between them.",
        };
  if (xAxis.count === 2) return { label: "Start", when: START };
  return { label: "Idle", when: `At ${CLOSED}.` };
};

// The subroutine that adds a term to the ignition angle:
// angle = angle - raw + zero, saturated to a byte.
const IGNITION_ADDER =
  "cd c3 9d 40 08 24 .. 50 09 74 ff 80 05 24 .. 40 01 e4 fd 22"
    .split(" ")
    .map((token) => (token === ".." ? -1 : parseInt(token, 16)));

/** Ignition scale of this ROM, from the raw value its program treats as 0°. */
export const ignitionConverter = (bytes: ArrayLike<number>) => {
  const zeros = new Set<number>();
  for (let at = 0; at + IGNITION_ADDER.length <= bytes.length; at++)
    if (IGNITION_ADDER.every((v, i) => v < 0 || bytes[at + i] === v))
      for (const i of [6, 14]) zeros.add(bytes[at + i]);
  return zeros.size === 1 && zeros.has(60) ? CIgnitionBTDC45 : CIgnitionBTDC;
};

const describe = (map: EcuMap, role: MapRole, ignition: UnitConverter) => {
  const scale = role.converter === CIgnitionBTDC ? ignition : role.converter;
  if (role.name) {
    const weight = role.name === "Temperature retard weight";
    const position = weight ? byThrottle(map) : null;
    return {
      name: position?.label === "WOT" ? `${role.name} WOT` : role.name,
      when:
        role.when ||
        (position?.label === "WOT"
          ? "Full throttle."
          : "Any throttle position except full."),
      converter: scale,
    };
  }
  const isIgnition = role.category === Ignition;
  const position = byThrottle(map);
  if (!position)
    return {
      name: `${isIgnition ? "Ignition" : "Fuel"} correction vs ${
        map.xAxis.label
      }`,
      when: isIgnition ? IGNITION_TERM : FUEL_TERM,
      converter: isIgnition ? ignition : CAFR,
    };
  return {
    name: isIgnition
      ? `Advance ${[position.label, role.suffix]
          .filter(Boolean)
          .join(" ")} (BTDC)`
      : `Fuel ${position.label} (AFR)`,
    when: position.when,
    converter: isIgnition ? ignition : CAFR,
  };
};

const hex = (n: number) => "0x" + n.toString(16).padStart(4, "0");

/** Name the maps whose consumer is known. Maps read for two purposes keep their name. */
export const attachRoles = (maps: EcuMap[], bytes: ArrayLike<number>) => {
  const ignition = ignitionConverter(bytes);
  for (const map of maps) {
    if (map.isAxis || !map.usage) continue;
    const calls = [
      ...new Set(map.usage.selection.slots.flatMap((slot) => slot.callSites)),
    ];
    const roles = new Set(calls.map((call) => roleAt(bytes, call)));
    const [role] = roles;
    if (roles.size !== 1 || !role) continue;
    const { name, when, converter } = describe(map, role, ignition);
    map.relabel(name, role.category, converter);
    map.interpretation = {
      confidence: "Firmware-linked",
      purpose: role.purpose,
      activation: when,
      evidence: `Identified by the instructions that use the value, at ${calls
        .map(hex)
        .join(", ")}. Read from the code; not measured on an engine.`,
    };
    const condition = idleCondition(map);
    if (condition)
      map.interpretation.activation = "Flags " + condition + ". " + IDLE;
  }
  // Axis tables take the name and category of the map they belong to.
  const parents = new Map(
    maps.filter((map) => !map.isAxis).map((map) => [map.address, map])
  );
  for (const map of maps) {
    const parent = map.baseAxisMap && parents.get(map.address);
    if (!parent?.interpretation) continue;
    const axis = parent.xAxis === map.baseAxisMap ? parent.xAxis : parent.yAxis;
    map.name = `[AXIS] ${parent.name} - ${axis.label}`;
    map.category = parent.category;
  }
};
