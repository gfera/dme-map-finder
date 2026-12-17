import type { EcuMap } from "../models/map";

const hex = (n: number) => "0x" + n.toString(16).padStart(4, "0");

/** Explanations from reviewed Bertone branches; other firmware keeps unresolved conditions. */
export const attachRuntimeConditions = (
  maps: EcuMap[],
  bytes: ArrayLike<number>
) => {
  const signatures: [number, string][] = [
    [0x2124, "127bc8023469127c16023694"],
    [0x213c, "127c6e023859127cb6023a9d"],
    [
      0x7c16,
      "78bae630e41120e1077575417576a1227575417576a52220e31430e21120e1077575417576a9227575417576ad227575417576b122",
    ],
    [
      0x7cb6,
      "78bae630e44720e1077575417576972275a000785ee2f52e79a4740893f5f0740793c330751195f09740dec27575a000785ee52ef2800f97500cd27575a000785ee52ef280c37575417576992220e34a30e24720e10775754175769b2275a000785ee2f52e79a4740893f5f0740793c330751195f09740dec27575a000785ee52ef2800f97500cd27575a000785ee52ef280c375754175769d2275754175769f22",
    ],
    [
      0x7dcc,
      "7573467574c878bae630e40a90435275754175767f2220e30d30e20a9043527575417576872290436675754175768f22",
    ],
    [
      0x35e7,
      "30390302371275a002304f0fa2417245724440077821e2fd0236c03041097822e2fd7a010236a2a244b04d92d5a245723b7238501f75a0007864e2fd75a0027823e260067825e21237167826e21237167a02806730d511782ae2fd7839e2f5f0ed25f0fd7a03805375a0007864e2fd75a0027839e2f5f0ed25f0fd7823e260067827e2123716740b93b5400050067829e2123716740c93b53b00400e740d93b5400040067828e212371602212a740e93b5400050047a0080027a02120400123716",
    ],
    [0x3a8e, "7a062045150a304403304d0e0221427a00740693b5400040010a120400"],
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
  for (const map of maps) {
    if (map.isAxis || !map.usage) continue;
    const variant = map.usage.coding.variant;
    const constantBase =
      variant & 0x10 || (!(variant & 8) && variant & 4) ? 0x4352 : 0x4366;
    const constant = (offset: number) =>
      `${bytes[constantBase + offset]} (constant at ${hex(
        constantBase + offset
      )})`;
    const slots = map.usage.selection.slots;
    if (
      slots.some(
        (slot) =>
          slot.pointerBase === 0x46c8 &&
          slot.slot === 7 &&
          slot.list >= 0x417f &&
          slot.list <= 0x418f
      )
    ) {
      map.runtimeUse =
        "Recovered fuel path: slot 7 is read at 0x3aa8 when bit45=0, bit44=1 and bit4D=0. This bypasses the paired load tables. The WOT label is a hypothesis: the physical meanings of these bits have not been validated. Earlier routine-entry gates remain unresolved.";
    } else if (
      slots.some(
        (slot) =>
          slot.pointerBase === 0x46c8 &&
          slot.list >= 0x4197 &&
          slot.list <= 0x419f
      )
    ) {
      const slot = slots.find(
        (slot) =>
          slot.pointerBase === 0x46c8 &&
          slot.list >= 0x4197 &&
          slot.list <= 0x419f
      )?.slot;
      if (slot === 0 || slot === 1)
        map.runtimeUse = `Recovered fuel path: with bit45=0 and either bit44=0 or bit4D=1, helper 0x7cb6 selects the paired bank. Slot ${slot} is read at 0x3aa8 when encoded load RAM 0x40 is ${
          slot === 0 ? "greater than" : "less than or equal to"
        } ${constant(
          6
        )}. Some other coding branches also switch banks using bit75 and a comparison with @R1; that signal and the physical state bits remain unresolved. This is a local path condition, not proof of routine activation.`;
    } else if (
      slots.some(
        (slot) =>
          slot.pointerBase === 0x46c8 &&
          slot.list >= 0x41a1 &&
          slot.list <= 0x41b1
      )
    ) {
      const slot = slots.find(
        (slot) =>
          slot.pointerBase === 0x46c8 &&
          slot.list >= 0x41a1 &&
          slot.list <= 0x41b1
      )?.slot;
      if (slot === 0 || slot === 2)
        map.runtimeUse = `Recovered ignition path: helper 0x7c16 selects this paired bank; slot ${slot} is read at 0x36a2 after the default path reaches 0x3694, when encoded load RAM 0x40 is ${
          slot === 0 ? "greater than" : "less than or equal to"
        } ${constant(
          14
        )}. Earlier state branches can bypass this path. The result passes through the centered correction helper 0x3716; the absolute-advance conversion remains a hypothesis.`;
    } else if (
      slots.some(
        (slot) =>
          slot.pointerBase === 0x46c8 &&
          slot.slot === 3 &&
          slot.list >= 0x417f &&
          slot.list <= 0x418f
      )
    ) {
      map.runtimeUse =
        "One recovered ignition path: bit39=0, bit41=0, bit45=0, bit3B=0, bit38=0, bit44=1 and bit4D=0 leads to slot 3 at 0x36a2, unless the earlier bit4F override diverts execution. This combines with a temperature correction before the centered helper 0x3716. WOT and absolute timing units remain hypotheses; physical state-bit meanings and routine-entry gates are unresolved.";
    }
    if (map.runtimeUse && map.usage.selection.status !== "active")
      map.runtimeUse =
        "This table belongs to another recovered coding branch. The following path describes its selector role if that branch is chosen; constants shown belong to the loaded coding. " +
        map.runtimeUse;
  }
};
