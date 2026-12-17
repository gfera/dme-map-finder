/**
 * Control-flow view of one 8051 instruction: enough to follow code, not to print it.
 * Instruction lengths and jump semantics follow the Keil 8051 opcode reference.
 */
export interface Instruction {
  address: number;
  op: number;
  /** Operand bytes; meaningless beyond `length`. */
  b1: number;
  b2: number;
  length: number;
  /** Jump targets (conditional or not). Calls are in `call`. */
  targets: number[];
  call?: number;
  /** Execution does not continue at `address + length`. */
  stop: boolean;
}

const THREE = new Set([
  0x02, 0x12, 0x10, 0x20, 0x30, 0x43, 0x53, 0x63, 0x75, 0x85, 0x90, 0xb4, 0xb5,
  0xd5,
]);
const TWO = new Set([
  0x05, 0x15, 0x24, 0x25, 0x34, 0x35, 0x40, 0x42, 0x44, 0x45, 0x50, 0x52, 0x54,
  0x55, 0x60, 0x62, 0x64, 0x65, 0x70, 0x72, 0x74, 0x80, 0x82, 0x92, 0x94, 0x95,
  0xa0, 0xa2, 0xb0, 0xb2, 0xc0, 0xc2, 0xc5, 0xd0, 0xd2, 0xe5, 0xf5,
]);

export const instructionLength = (op: number) => {
  const low = op & 0x0f;
  const high = op >> 4;
  if (low === 1) return 2; // AJMP / ACALL
  if (THREE.has(op)) return 3;
  if (TWO.has(op)) return 2;
  if (low >= 6) {
    // Register and @Ri forms: MOV r,#imm / MOV dir,r / MOV r,dir take an operand,
    // CJNE r,#imm,rel takes two, DJNZ Rn,rel takes one.
    if (high === 0x7 || high === 0x8 || high === 0xa) return 2;
    if (high === 0xb) return 3;
    if (high === 0xd && low >= 8) return 2;
  }
  return 1;
};

export const decode = (
  read: (address: number) => number,
  address: number
): Instruction => {
  const op = read(address);
  const b1 = read(address + 1);
  const b2 = read(address + 2);
  const length = instructionLength(op);
  const relative = (offset: number) =>
    (address + length + (offset < 128 ? offset : offset - 256)) & 0xffff;
  const low = op & 0x0f;
  const high = op >> 4;
  const targets: number[] = [];
  let call: number | undefined;
  let stop = false;

  if (low === 1) {
    const target = ((address + 2) & 0xf800) | ((op >> 5) << 8) | b1;
    if (high & 1) call = target;
    else {
      targets.push(target);
      stop = true;
    }
  } else if (op === 0x02) {
    targets.push((b1 << 8) | b2);
    stop = true;
  } else if (op === 0x12) call = (b1 << 8) | b2;
  else if (op === 0x80) {
    targets.push(relative(b1));
    stop = true;
  } else if (op === 0x22 || op === 0x32 || op === 0x73 || op === 0xa5)
    stop = true; // RET, RETI, JMP @A+DPTR, undefined opcode
  else if (op === 0x40 || op === 0x50 || op === 0x60 || op === 0x70)
    targets.push(relative(b1)); // JC JNC JZ JNZ
  else if (op === 0x10 || op === 0x20 || op === 0x30 || op === 0xd5)
    targets.push(relative(b2)); // JBC JB JNB, DJNZ dir
  else if (op === 0xb4 || op === 0xb5 || (high === 0xb && low >= 6))
    targets.push(relative(b2)); // CJNE
  else if (high === 0xd && low >= 8) targets.push(relative(b1)); // DJNZ Rn

  return { address, op, b1, b2, length, targets, call, stop };
};

/**
 * `MOV DPTR,#next; JMP @A+DPTR` followed by a run of SJMP entries: the only
 * computed-jump form in the supported firmwares.
 */
export const jumpTableTargets = (
  read: (address: number) => number,
  address: number
) => {
  const targets: number[] = [];
  if (
    read(address) !== 0x73 ||
    read(address - 3) !== 0x90 ||
    ((read(address - 2) << 8) | read(address - 1)) !== address + 1
  )
    return targets;
  for (
    let entry = address + 1;
    read(entry) === 0x80 && targets.length < 32;
    entry += 2
  ) {
    const offset = read(entry + 1);
    targets.push((entry + 2 + (offset < 128 ? offset : offset - 256)) & 0xffff);
  }
  return targets;
};
