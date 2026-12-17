import { describe, expect, it } from "vitest";
import {
  decode,
  instructionLength,
  jumpTableTargets,
} from "../src/utils/i8051";

// Byte lengths from Keil's 8051 opcode table, rows 00–F0, reserved A5 treated as one byte.
const lengths = [
  "1231121111111111",
  "3231121111111111",
  "3211221111111111",
  "3211221111111111",
  "2223221111111111",
  "2223221111111111",
  "2223221111111111",
  "2221232222222222",
  "2221132222222222",
  "3221221111111111",
  "2221112222222222",
  "2221333333333333",
  "2221121111111111",
  "2221131122222222",
  "1211121111111111",
  "1211121111111111",
].join("");

describe("8051 control flow", () => {
  it("uses the documented length for every opcode", () => {
    for (let op = 0; op < 256; op++)
      expect(instructionLength(op), op.toString(16)).toBe(Number(lengths[op]));
  });
  const instruction = (at: number, bytes: number[]) =>
    decode((p) => bytes[p - at] ?? 0, at);
  it("resolves short backward branches and register DJNZ without losing alignment", () => {
    expect(instruction(0x3000, [0xda, 0xfc])).toMatchObject({
      length: 2,
      targets: [0x2ffe],
      stop: false,
    });
    expect(instruction(0x3000, [0x30, 0xe4, 0x14])).toMatchObject({
      length: 3,
      targets: [0x3017],
    });
    expect(instruction(0x3000, [0x12, 0x04, 0x00])).toMatchObject({
      length: 3,
      call: 0x400,
      targets: [],
    });
    expect(instruction(0x7ff, [0x01, 0x55])).toMatchObject({
      targets: [0x855],
      stop: true,
    });
    expect(instruction(0xffff, [0x80, 0xfe])).toMatchObject({
      targets: [0xffff],
      stop: true,
    });
  });
  it("only follows recognized computed jump tables", () => {
    const bytes = [0x90, 0x30, 0x04, 0x73, 0x80, 2, 0x80, 0xfc, 0x22];
    const read = (p: number) => bytes[p - 0x3000] ?? 0;
    expect(jumpTableTargets(read, 0x3003)).toEqual([0x3008, 0x3004]);
    expect(jumpTableTargets(read, 0x3004)).toEqual([]);
  });
});
