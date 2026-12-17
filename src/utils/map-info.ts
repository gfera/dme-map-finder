import { describeUsage, usageLabel } from "./map-usage";
import { EcuMap, MapCategories } from "../models/map";

export interface MapInterpretation {
  confidence: "Firmware-linked" | "Estimated" | "Unknown";
  purpose: string;
  activation: string;
  evidence: string;
}

export const temperatureInputs = (map: EcuMap) => {
  const axes = map.baseAxisMap ? [map.baseAxisMap] : [map.xAxis, map.yAxis];
  return [
    ...new Set(
      axes.flatMap((axis) =>
        axis.descriptor?.name.startsWith("CTS")
          ? ["Coolant temperature"]
          : axis.isIAT
          ? ["Intake air temperature"]
          : []
      )
    ),
  ];
};

export const mapUnit = (map: EcuMap) => {
  const converter = map.converter;
  if (converter.name === "Ignition") return "°BTDC (estimated)";
  if (converter.name === "RPM") return "rpm";
  if (converter.name === "AFR") return "AFR-equivalent (estimated)";
  if (converter.name === "Coolant" || converter.name === "Air Temp")
    return "°C (estimated scale)";
  return converter.unit === "?"
    ? "Unknown · raw bytes"
    : converter.unit || "Unknown";
};

export const getMapInfo = (map: EcuMap) => {
  const temperatures = temperatureInputs(map);
  const structure = map.isAxis
    ? "Axis breakpoints, encoded as unsigned byte deltas."
    : map.structureEvidence === "exact-span"
    ? "Calibration table: axes and data exactly fill the span to the next pointer."
    : map.structureEvidence
    ? "Candidate calibration table: terminal boundary inferred from descriptors."
    : "Calibration constants located by a firmware signature and format checks.";
  let interpretation: MapInterpretation = {
    confidence: "Unknown",
    purpose: "Calibration data with an unresolved output meaning.",
    activation:
      "Not established. Axis coverage does not prove when the ECU selects this table.",
    evidence: map.classificationAmbiguous
      ? "Both ignition and fuel range hypotheses fit; neither is selected."
      : "Structure and input descriptors alone do not identify the output unit or function.",
  };
  if (map.isAxis)
    interpretation = {
      confidence: map.baseAxisMap?.descriptor?.known ? "Estimated" : "Unknown",
      purpose: "Lookup breakpoints for the parent calibration table.",
      activation:
        "Used when the parent table is selected. Its operating conditions remain unverified.",
      evidence:
        "Changing one breakpoint may change two delta bytes. Input names/scales come from the descriptor catalog.",
    };
  else if (map.category === MapCategories.Ignition)
    interpretation = {
      confidence: "Estimated",
      purpose:
        map.converter.name === "Ignition"
          ? "Candidate absolute ignition advance."
          : "Candidate coil dwell calibration; the time scale is unknown.",
      activation:
        "Not established. Low/High describe load-axis coverage; WOT is a shape-based hypothesis, not a verified throttle condition.",
      evidence:
        "Classified from axis descriptors, dimensions and value ranges; the consumer and bank selection are not confirmed for this table.",
    };
  else if (map.category === MapCategories.Injection)
    interpretation = {
      confidence: "Estimated",
      purpose:
        "Candidate fuel calibration. AFR-equivalent conversion does not establish a commanded AFR target; this may be a multiplier or trim.",
      activation:
        "Not established. Temperature input does not by itself prove enrichment, sign, or enabling conditions.",
      evidence:
        "Fuel-range heuristic and input descriptors; AFR-equivalent = 1881.6 / raw. This is not lambda.",
    };
  else if (map.category === MapCategories.Idle)
    interpretation = {
      confidence: "Estimated",
      purpose:
        "Candidate idle-related coolant curve. Output units are unresolved; raw values are not confirmed RPM.",
      activation: "Idle-state gating and bank selection have not been traced.",
      evidence:
        "Four CTS breakpoints and a raw value range of 60–150; shape alone cannot confirm a target speed.",
    };
  else if (map.category === MapCategories.Sensors)
    interpretation = {
      confidence: "Estimated",
      purpose: "Candidate sensor linearization or calibration constant.",
      activation: "Consumer and operating conditions have not been traced.",
      evidence:
        "Descriptor catalog identifies a sensor/constant input; physical output scaling remains unknown.",
    };
  else if (map.category === MapCategories.RevLimiter)
    interpretation = {
      confidence: "Estimated",
      purpose:
        "RPM threshold in one of two alternate calibration records. These records are not a confirmed cut/restart pair.",
      activation:
        "Record-selection conditions and any restart hysteresis remain unresolved.",
      evidence:
        "32 KB record signature; RPM = 7500000 / (mantissa × 2^exponent). Only the mantissa is editable; the exponent stays fixed.",
    };
  else if (map.category === MapCategories.AFM)
    interpretation = {
      confidence: "Estimated",
      purpose: map.name.includes("Exponent")
        ? "Eight signed exponents for the AFM transfer segments. Raw 128–255 represents −128 to −1."
        : "Component of the AFM transfer curve; these bytes are not direct mass-flow readings.",
      activation:
        "Referenced AFM curve component. Physical flow units and full consumer behavior remain unverified.",
      evidence:
        "MOV DPTR/RET reference plus an increasing reconstructed curve: fine sample × segment mantissa × 2^signed exponent.",
    };
  return {
    ...interpretation,
    ...map.interpretation,
    activation:
      map.runtimeUse ??
      map.interpretation?.activation ??
      interpretation.activation,
    structure,
    selectionLabel: usageLabel(map.usage),
    selection: describeUsage(map.usage),
    temperatures,
    unit: mapUnit(map),
    temperatureNote: temperatures.length
      ? "Temperature axis scale uses the existing 0.65 × code − 33.5 estimate; it has not been validated against sensor measurements."
      : "",
  };
};

/** A narrow, reviewed firmware profile; never infer this role from CTS/IAT shape alone. */
export const applyFirmwareLabels = (
  maps: EcuMap[],
  bytes: ArrayLike<number>
) => {
  const signatures: [number, string][] = [
    [0x2124, "127bc8023469"],
    [
      0x7bc8,
      "75734675743278bae630e41490433c20e1077575407576ac227575407576bd2220e31730e21490433c20e1077575407576ce227575407576df2290434720e1077575407576f02275754175760122",
    ],
    [0x3534, "a244b04d7a09120400f5f050010a120400a47839e5f0f2"],
    [0x3642, "7839e2f5f0ed25f0fd"],
    [0x3659, "7839e2f5f0ed25f0fd"],
    [
      0x36ee,
      "ed203914303b0f20350c7552fff556d2357552018002f556304009f551f550755201d22575a00022",
    ],
  ];
  if (
    bytes.length !== 0x8000 ||
    !signatures.every(([at, hex]) =>
      Array.from({ length: hex.length / 2 }, (_, i) =>
        parseInt(hex.slice(i * 2, i * 2 + 2), 16)
      ).every((v, i) => bytes[at + i] === v)
    )
  )
    return;
  const banks = [0x40ac, 0x40bd, 0x40ce, 0x40df, 0x40f0, 0x4101];
  for (const map of maps) {
    if (
      map.isAxis ||
      !map.xAxis.isCoolant ||
      !map.yAxis.isIAT ||
      map.xAxis.count !== 3 ||
      map.yAxis.count !== 4
    )
      continue;
    const selectors = banks.filter((base) => {
      const selector = bytes[base + 9];
      const at = 0x4632 + (selector & 0xfe);
      return (
        selector !== 0xff &&
        (selector & 1) === 1 &&
        ((bytes[at] << 8) | bytes[at + 1]) === map.address
      );
    });
    if (!selectors.length) continue;
    map.name = "Ignition temperature correction factor";
    map.category = MapCategories.Ignition;
    map.interpretation = {
      confidence: "Firmware-linked",
      purpose:
        "CTS × IAT term multiplied by an RPM/load or RPM table; the high byte of the product contributes to the ignition calculation. Physical units and final sign remain unknown.",
      activation:
        "Selector slot 9. Bank chosen by RAM BA flags (physical meanings unresolved); bit44 AND NOT bit4D chooses the companion table. Temperature breakpoints describe coverage, not an enable threshold.",
      evidence: `Bertone-compatible code profile: wrapper 0x2124, lookup/product 0x3538, XRAM 0x0239 consumers 0x3642/0x3659. Selector bases: ${selectors
        .map((v) => "0x" + v.toString(16))
        .join(", ")}. Static linkage, not runtime validation.`,
    };
  }
};
