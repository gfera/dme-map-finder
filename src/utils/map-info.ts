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
  if (converter.name === "Ignition")
    // Correction terms are added to the angle; only the main maps are an angle.
    return map.interpretation && !map.name.startsWith("Advance")
      ? "° of advance, added"
      : "°BTDC (estimated)";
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
        "The stored coding selects one record, so only one is in use. Any restart hysteresis remains unresolved.",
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
    activation: [
      map.interpretation?.activation ??
        (map.runtimeUse ? "" : interpretation.activation),
      map.runtimeUse,
    ]
      .filter(Boolean)
      .join(" "),
    structure,
    selectionLabel: usageLabel(map.usage),
    selection: describeUsage(map.usage),
    temperatures,
    unit: mapUnit(map),
    temperatureNote: temperatures.length
      ? "Temperature scales are estimates from the sensor tables in the ROM; they have not been validated against sensor measurements."
      : "",
  };
};
