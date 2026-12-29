import { decode, Instruction, jumpTableTargets } from "./i8051";
import { readMapLayout } from "./map-structure";

/** Internal analysis invariants must hold before consuming a recovered entry. */
const requiredEntry = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error("Missing firmware-analysis entry.");
  return value;
};

/**
 * How the firmware reaches a map. It never indexes the pointer table directly:
 *
 *   helper:  MOV 73h/74h,#section   start of a section of the pointer table
 *            MOV 75h/76h,#list      a list of one-byte selectors
 *   caller:  MOV R2,#slot; LCALL lookup
 *   lookup:  selector = list[slot]; FF = none; bit 0 = two-dimensional;
 *            map = word at section + (selector & FE)
 *
 * Helpers choose the list from the variant-coding byte kept in the ROM itself,
 * so a ROM holds several calibration variants and reads only one of them.
 * This module follows the code statically to recover that linkage. It proves
 * candidate selector paths, not runtime reachability or the meaning of the values.
 */

export interface FirmwareCoding {
  /** File offset of the instructions that locate the coding records. */
  readerAddress: number;
  /** File offset of the record in use: three copies of each byte. */
  recordAddress: number;
  /** Byte copied to RAM BAh. Bits 1-4 select calibration variants. */
  variant: number;
  /** Byte copied to RAM BBh. */
  options: number;
}

export interface SelectorList {
  address: number;
  /** Section of the pointer table this list indexes. */
  pointerBase: number;
  length: number;
  /** A helper can select it with the coding stored in this ROM. */
  active: boolean;
  /** Lists that are alternatives of one another share a family. */
  family: number;
}

export interface MapSlotUse {
  list: number;
  pointerBase: number;
  slot: number;
  active: boolean;
  /** File offsets of the lookup calls that read this slot. */
  callSites: number[];
}

export type MapUseStatus = "active" | "inactive-variant" | "unlisted";

export interface MapUse {
  /**
   * - `active`: a list selectable with this ROM's coding points here.
   * - `inactive-variant`: only lists of other coding variants point here.
   * - `unlisted`: in the pointer table, but no selector list points here.
   */
  status: MapUseStatus;
  slots: MapSlotUse[];
  /** A lookup call for an active slot exists in the program we can read. */
  called: boolean;
  /** Same family and slot in other lists: the same function, other variant. */
  siblings: number[];
}

export interface FirmwareUsage {
  coding: FirmwareCoding;
  lists: SelectorList[];
  lookupSites: number;
  uses: Map<number, MapUse>;
}

interface Table {
  start: number;
  end: number;
  addresses: number[];
}

/** Tracked bytes use 0-255, or NONE when the value is not a known constant. */
const NONE = 256;

const LOOKUP_ENTRY = [
  0xc0, 0xd0, 0xc0, 0xf0, 0xc0, 0x83, 0xc0, 0x82, 0x85, 0x75, 0x83, 0x85, 0x76,
  0x82, 0xea, 0x0a, 0xd2, 0xd3, 0x93,
];
// Where the CPU's internal ROM enters the external program: interrupt vectors
// and the call gates the internal ROM of the 64K sample uses.
const ENTRY_POINTS = [
  0x2000, 0x2010, 0x2030, 0x2050, 0x2060, 0x2070, 0x2080, 0x2090, 0x20a0,
  0x20b0, 0x20c0, 0x20d0, 0x20e0, 0x2136, 0x2172, 0x2178, 0x217e,
];
const VECTORS = [
  0x00, 0x03, 0x0b, 0x13, 0x1b, 0x23, 0x2b, 0x33, 0x3b, 0x43, 0x4b, 0x53, 0x5b,
  0x63, 0x6b,
];
const MAX_STEPS = 12_000_000;
const MAX_LIST_LENGTH = 64;
const CODING_VARIANT = 0xba;
const CODING_OPTIONS = 0xbb;

/** 32K files hold CPU 8000-9FFF first, then 2000-7FFF. The CPU's own ROM (0000-1FFF) is absent. */
const addressSpace = (bytes: ArrayLike<number>) => {
  const full = bytes.length === 0x10000;
  const offset = (cpu: number) =>
    full
      ? cpu
      : cpu >= 0x2000 && cpu < 0x8000
      ? cpu
      : cpu >= 0x8000 && cpu < 0xa000
      ? cpu - 0x8000
      : -1;
  const has = (cpu: number) => cpu >= 0 && cpu <= 0xffff && offset(cpu) >= 0;
  const read = (cpu: number) => {
    const at = offset(cpu & 0xffff);
    return at < 0 ? 0xff : bytes[at];
  };
  const word = (cpu: number) => (read(cpu) << 8) | read(cpu + 1);
  return { full, offset, has, read, word };
};
type Space = ReturnType<typeof addressSpace>;

const matches = (space: Space, at: number, pattern: number[]) =>
  pattern.every((value, i) => space.read(at + i) === value);

/**
 * Emulate the routine that reads the variant coding: 6-byte records after the
 * part number, the last programmed one wins, every byte stored three times.
 * Appending a record recodes an EPROM without erasing it.
 */
export const readFirmwareCoding = (
  bytes: ArrayLike<number>
): FirmwareCoding | null => {
  const space = addressSpace(bytes);
  const found: FirmwareCoding[] = [];
  for (let at = 0x2000; at < 0x10000; at++) {
    // MOV DPTR,#consts; MOV A,#offset; MOVC; MOV R3,A        maximum record count
    // MOV DPTR,#records; MOV 06h,#6; MOV R2,#0; LCALL search
    if (
      !space.has(at - 7) ||
      !space.has(at + 0x30) ||
      space.read(at) !== 0x90 ||
      !matches(space, at + 3, [0x75, 0x06, 0x06, 0x7a, 0x00, 0x12]) ||
      space.read(at - 7) !== 0x90 ||
      space.read(at - 4) !== 0x74 ||
      space.read(at - 2) !== 0x93 ||
      space.read(at - 1) !== 0xfb
    )
      continue;
    // ... MOV R0,#BAh; LCALL vote; MOV @R0,A
    let stores = false;
    for (let k = at + 9; k < at + 0x30 && !stores; k++)
      stores =
        space.read(k) === 0x78 &&
        space.read(k + 1) === CODING_VARIANT &&
        space.read(k + 2) === 0x12 &&
        space.read(k + 5) === 0xf6;
    if (!stores) continue;

    const base = space.word(at + 1);
    const max = space.read(space.word(at - 6) + space.read(at - 3));
    if (!space.has(base) || !space.has(base + max * 6 + 5)) continue;
    let record = base;
    let programmed = 0;
    for (; programmed < max; programmed++) {
      let blank = 0;
      while (blank < 6 && space.read(record + blank) === 0xff) blank++;
      if (blank === 6) break;
      record += 6;
    }
    // A full area or a blank first record is not a layout seen in any sample.
    if (programmed === 0 || programmed === max) continue;
    record -= 6;
    const vote = (p: number) => {
      const [x, y, z] = [space.read(p), space.read(p + 1), space.read(p + 2)];
      return x === y || x === z ? x : y === z ? y : null;
    };
    const variant = vote(record);
    const options = vote(record + 3);
    if (variant === null || options === null) continue;
    found.push({
      readerAddress: space.offset(at),
      recordAddress: space.offset(record),
      variant,
      options,
    });
  }
  return found.length === 1 ? found[0] : null;
};

const lookupRoutines = (space: Space) => {
  // The 32K programs call the copy in the CPU's internal ROM.
  if (!space.full) return [0x0400];
  const found: number[] = [];
  for (let at = 0; at + LOOKUP_ENTRY.length <= 0x10000; at++)
    if (matches(space, at, LOOKUP_ENTRY)) found.push(at);
  return found;
};

const entryPoints = (space: Space) => {
  const roots = [...ENTRY_POINTS];
  // Call gates: `[LCALL helper] LJMP body` entries packed after the vectors.
  let start = true;
  for (let at = 0x20e0; at < 0x2240; ) {
    if (space.read(at) === 0xff) {
      at++;
      start = true;
      continue;
    }
    const instruction = decode(space.read, at);
    if (start && !roots.includes(at)) roots.push(at);
    start = instruction.stop;
    at += instruction.length;
  }
  if (space.full) roots.push(...VECTORS);
  return roots;
};

interface Trace {
  /** Resolved lookup calls: section, list, slot -> call sites. */
  references: Map<number, Set<number>>;
  /** What helpers leave in RAM 73h-76h: section (or NONE), list -> helper entries. */
  configurations: Map<number, Set<number>>;
  sites: Set<number>;
}
const referenceKey = (section: number, list: number, slot: number) =>
  (section * 0x10000 + list) * 0x100 + slot;
const splitReference = (k: number) => ({
  section: Math.floor(k / 0x1000000),
  list: Math.floor(k / 0x100) % 0x10000,
  slot: k % 0x100,
});
const NO_SECTION = 0x10000;
const configurationKey = (section: number, list: number) =>
  section * 0x10000 + list;
const splitConfiguration = (k: number) => ({
  section: Math.floor(k / 0x10000),
  list: k % 0x10000,
});

/**
 * Constant propagation of R2, RAM 73h-76h, ACC and R0 from the entry points
 * (all of the program's by default), with per-function summaries. ACC and R0 exist only to resolve
 * branches on the coding bytes: with `coding`, those branches take the side
 * this ROM takes.
 *
 * A state is a number: ((m * 512 + r2) * 512 + acc) * 512 + r0, where `m` is
 * the interned content of RAM 73h-76h. Strings here cost seconds per ROM.
 */
const trace = (
  space: Space,
  coding: FirmwareCoding | null,
  from?: number[]
): Trace | null => {
  const lookups = new Set(lookupRoutines(space));
  if (!lookups.size) return null;
  const result: Trace = {
    references: new Map(),
    configurations: new Map(),
    sites: new Set(),
  };
  const add = (map: Map<number, Set<number>>, k: number, value: number) => {
    const set = map.get(k);
    if (set) set.add(value);
    else map.set(k, new Set([value]));
  };

  const decoded: (Instruction | undefined)[] = new Array(0x10000);
  const tables = new Map<number, number[]>();
  const at = (pc: number) => {
    let instruction = decoded[pc];
    if (!instruction) {
      instruction = decode(space.read, pc);
      decoded[pc] = instruction;
      if (instruction.op === 0x73)
        tables.set(pc, jumpTableTargets(space.read, pc));
    }
    return instruction;
  };

  // RAM 73h-76h takes few distinct contents: intern them.
  const memoryIds = new Map<number, number>();
  const memories: number[][] = [];
  const internMemory = (m: number[]) => {
    const packed = ((m[0] * 512 + m[1]) * 512 + m[2]) * 512 + m[3];
    let id = memoryIds.get(packed);
    if (id === undefined) {
      id = memories.length;
      memoryIds.set(packed, id);
      memories.push([...m]);
    }
    return id;
  };
  const UNKNOWN_MEMORY = internMemory([NONE, NONE, NONE, NONE]);
  const pack = (m: number, r2: number, a: number, r0: number) =>
    ((m * 512 + r2) * 512 + a) * 512 + r0;
  const pairOf = (high: number, low: number) =>
    high === NONE || low === NONE ? -1 : (high << 8) | low;

  // What each function can change, so the rest are skipped.
  interface Effects {
    lookup: boolean;
    r2: boolean;
    m: boolean;
    direct: boolean;
    callees: Set<number>;
  }
  const effects = new Map<number, Effects>();
  const directDestination = (op: number, b1: number, b2: number) => {
    if (op === 0x85) return b2;
    if (
      [
        0x05, 0x15, 0x42, 0x43, 0x52, 0x53, 0x62, 0x63, 0x75, 0xc5, 0xd0, 0xd5,
        0xf5,
      ].includes(op) ||
      (op >= 0x86 && op <= 0x8f)
    )
      return b1;
    return -1;
  };
  const writesR2 = (op: number, b1: number, b2: number) =>
    [0x7a, 0x0a, 0x1a, 0xfa, 0xaa, 0xca, 0xda].includes(op) ||
    directDestination(op, b1, b2) === 2;
  const writesM = (op: number, b1: number, b2: number) => {
    const destination = directDestination(op, b1, b2);
    return destination >= 0x73 && destination <= 0x76;
  };
  const scan = (entry: number) => {
    const known = effects.get(entry);
    if (known) return known;
    const f: Effects = {
      lookup: false,
      r2: false,
      m: false,
      direct: false,
      callees: new Set(),
    };
    effects.set(entry, f);
    const seen = new Set<number>();
    const queue = [entry];
    while (queue.length) {
      let pc = requiredEntry(queue.pop());
      while (space.has(pc) && !seen.has(pc)) {
        seen.add(pc);
        const i = at(pc);
        if (writesR2(i.op, i.b1, i.b2)) f.r2 = true;
        if (writesM(i.op, i.b1, i.b2)) f.m = f.direct = true;
        if (i.call !== undefined) {
          if (lookups.has(i.call)) f.lookup = f.r2 = true;
          else if (space.has(i.call)) f.callees.add(i.call);
        }
        queue.push(...i.targets, ...(tables.get(pc) ?? []));
        if (i.stop) break;
        pc += i.length;
      }
    }
    for (const callee of f.callees) scan(callee);
    return f;
  };
  const closeEffects = () => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const f of effects.values())
        for (const callee of f.callees) {
          const g = requiredEntry(effects.get(callee));
          if (g.lookup && !f.lookup) changed = f.lookup = true;
          if (g.r2 && !f.r2) changed = f.r2 = true;
          if (g.m && !f.m) changed = f.m = true;
        }
    }
  };

  const variant = coding ? coding.variant : NONE;
  const options = coding ? coding.options : NONE;
  const summaries = new Map<number, Map<number, number[]>>();
  const running = new Map<number, Set<number>>();
  const widening = new Map<number, number[]>();
  let steps = 0;

  const run = (entry: number, input: number): number[] => {
    let perEntry = summaries.get(entry);
    if (!perEntry) summaries.set(entry, (perEntry = new Map()));
    const cached = perEntry.get(input);
    if (cached) return cached;
    let active = running.get(entry);
    if (!active) running.set(entry, (active = new Set()));
    if (active.has(input)) return [];
    active.add(input);

    const own = effects.get(entry) ?? scan(entry);
    const exits = new Set<number>();
    const seen = new Map<number, Set<number>>();
    const work: number[] = [entry, input];
    const leave = (m: number, r2: number, a: number, r0: number) => {
      exits.add(pack(m, r2, a, r0));
      const memory = memories[m];
      const list = pairOf(memory[2], memory[3]);
      if (!own.direct || list < 0) return;
      const section = pairOf(memory[0], memory[1]);
      add(
        result.configurations,
        configurationKey(section < 0 ? NO_SECTION : section, list),
        entry
      );
    };

    while (work.length) {
      let state = requiredEntry(work.pop());
      let pc = requiredEntry(work.pop());
      let r0 = state % 512;
      state = Math.floor(state / 512);
      let a = state % 512;
      state = Math.floor(state / 512);
      let r2 = state % 512;
      let m = Math.floor(state / 512);

      for (;;) {
        if (!space.has(pc)) {
          // A jump into the absent internal ROM is taken to return to the caller.
          leave(m, r2, a, r0);
          break;
        }
        // Loops over R2 would otherwise enumerate 256 states per instruction.
        const wide = (entry * 0x10000 + pc) * 4096 + m;
        let values = widening.get(wide);
        if (!values) widening.set(wide, (values = []));
        if (!values.includes(r2)) {
          if (values.length >= 6) r2 = NONE;
          if (!values.includes(r2)) values.push(r2);
        }
        const visit = pack(m, r2, a, r0);
        let visited = seen.get(pc);
        if (!visited) seen.set(pc, (visited = new Set()));
        if (visited.has(visit)) break;
        visited.add(visit);
        if (++steps > MAX_STEPS) throw new Error("flow analysis budget");

        const i = at(pc);
        const { op, b1, b2 } = i;
        if (op === 0x7a) r2 = b1;
        else if (op === 0x0a) r2 = r2 === NONE ? NONE : (r2 + 1) & 255;
        else if (op === 0x1a) r2 = r2 === NONE ? NONE : (r2 - 1) & 255;
        else if (writesR2(op, b1, b2)) r2 = NONE;
        else if (writesM(op, b1, b2)) {
          const memory = [...memories[m]];
          if (op === 0x75) memory[b1 - 0x73] = b2;
          else memory[directDestination(op, b1, b2) - 0x73] = NONE;
          m = internMemory(memory);
        }

        if (coding) {
          const accBit = (b1 & 0xf8) === 0xe0;
          if ((op === 0x20 || op === 0x30) && accBit && a !== NONE) {
            const set = ((a >> (b1 & 7)) & 1) === 1;
            pc = set === (op === 0x20) ? i.targets[0] : pc + i.length;
            continue;
          }
          // Instructions that leave ACC alone; anything else forgets it.
          const keepsA =
            op === 0x20 ||
            op === 0x30 ||
            op === 0x40 ||
            op === 0x50 ||
            op === 0x80 ||
            op === 0x02 ||
            (op & 0x1f) === 0x01 ||
            (op === 0x75 && b1 !== 0xe0) ||
            op === 0x90 ||
            (op & 0xf8) === 0x78 ||
            (op & 0xfe) === 0xf6 ||
            (op & 0xf8) === 0xf8 ||
            (op === 0xf5 && b1 !== 0xe0) ||
            op === 0x00 ||
            op === 0xc0 ||
            op === 0x22 ||
            op === 0xb4 ||
            op === 0xb5 ||
            ((op === 0xd2 || op === 0xc2) && !accBit) ||
            op === 0x0a ||
            op === 0x7a ||
            op === 0xc3 ||
            op === 0xd3;
          if (op === 0xe6)
            a =
              r0 === CODING_VARIANT
                ? variant
                : r0 === CODING_OPTIONS
                ? options
                : NONE;
          else if (op === 0x74) a = b1;
          else if (op === 0xd2 && accBit)
            a = a === NONE ? NONE : a | (1 << (b1 & 7));
          else if (op === 0xc2 && accBit)
            a = a === NONE ? NONE : a & ~(1 << (b1 & 7));
          else if (!keepsA) a = NONE;
          if (op === 0x78) r0 = b1;
          else if (op === 0x08) r0 = r0 === NONE ? NONE : (r0 + 1) & 255;
          else if (op === 0x18) r0 = r0 === NONE ? NONE : (r0 - 1) & 255;
          else if (
            op === 0xf8 ||
            op === 0xa8 ||
            op === 0xc8 ||
            op === 0xd8 ||
            directDestination(op, b1, b2) === 0
          )
            r0 = NONE;
        }

        if (i.call !== undefined) {
          const next = pc + i.length;
          a = r0 = NONE;
          if (lookups.has(i.call)) {
            result.sites.add(pc);
            const memory = memories[m];
            const section = pairOf(memory[0], memory[1]);
            const list = pairOf(memory[2], memory[3]);
            if (section >= 0 && list >= 0 && r2 !== NONE)
              add(result.references, referenceKey(section, list, r2), pc);
            // The routine increments R2 for the next query.
            if (r2 !== NONE) r2 = (r2 + 1) & 255;
            pc = next;
            continue;
          }
          // Internal-ROM helpers are arithmetic: the lookup state survives them.
          if (!space.has(i.call)) {
            pc = next;
            continue;
          }
          const callee = effects.get(i.call) ?? scan(i.call);
          if (!callee.lookup && !callee.r2 && !callee.m) {
            pc = next;
            continue;
          }
          const passed = pack(
            callee.lookup || callee.m ? m : UNKNOWN_MEMORY,
            callee.lookup || callee.r2 ? r2 : NONE,
            NONE,
            NONE
          );
          for (const exit of run(i.call, passed)) {
            const rest = Math.floor(exit / (512 * 512));
            const afterR2 = callee.lookup || callee.r2 ? rest % 512 : r2;
            const afterM =
              callee.lookup || callee.m ? Math.floor(rest / 512) : m;
            work.push(next, pack(afterM, afterR2, NONE, NONE));
          }
          break;
        }
        if (op === 0x22 || op === 0x32) {
          leave(m, r2, a, r0);
          break;
        }
        if (i.targets.length || op === 0x73) {
          const here = pack(m, r2, a, r0);
          for (const target of i.targets) work.push(target, here);
          for (const target of tables.get(pc) ?? []) work.push(target, here);
        }
        if (i.stop) break;
        pc += i.length;
      }
    }
    active.delete(input);
    const list = [...exits];
    perEntry.set(input, list);
    return list;
  };

  const roots = (from ?? entryPoints(space)).filter(space.has);
  roots.forEach(scan);
  closeEffects();
  try {
    for (const root of roots) run(root, pack(UNKNOWN_MEMORY, NONE, NONE, NONE));
  } catch {
    return null;
  }
  return result;
};

/**
 * Null unless the whole linkage is consistent: one coding record, every
 * selector of every list inside the pointer table and agreeing with the map
 * layout on one or two dimensions. A partial answer would mislabel maps.
 */
export const analyzeFirmwareUsage = (
  bytes: ArrayLike<number>,
  table: Table
): FirmwareUsage | null => {
  if (bytes.length !== 0x8000 && bytes.length !== 0x10000) return null;
  const coding = readFirmwareCoding(bytes);
  if (!coding) return null;
  const space = addressSpace(bytes);
  const everything = trace(space, null);
  if (!everything) return null;
  // Lists are chosen inside the helpers that configure them: re-running only
  // those with the coding known tells which lists this ROM can select.
  const helperEntries = new Set(
    [...everything.configurations.values()].flatMap((entries) => [...entries])
  );
  const coded = trace(space, coding, [...helperEntries]);
  if (!coded) return null;

  const twoDimensional = new Map<number, boolean>();
  table.addresses.forEach((address, i) => {
    const next = table.addresses[i + 1];
    const layout = readMapLayout(
      bytes,
      address,
      next === undefined ? Infinity : next - address
    );
    if (layout) twoDimensional.set(address, layout.yCount > 1);
  });
  if (twoDimensional.size !== table.addresses.length) return null;

  // Every list a helper can configure or a lookup can use.
  const sections = new Map<number, Set<number>>();
  const helpers = new Map<number, Set<number>>();
  const note = (list: number, section: number | null, helper?: number) => {
    const known = sections.get(list) ?? new Set<number>();
    sections.set(list, known);
    if (section !== null) known.add(section);
    if (helper !== undefined) {
      const set = helpers.get(list) ?? new Set<number>();
      helpers.set(list, set);
      set.add(helper);
    }
  };
  for (const [k, entries] of everything.configurations) {
    const { section, list } = splitConfiguration(k);
    for (const entry of entries)
      note(list, section === NO_SECTION ? null : section, entry);
  }
  for (const k of everything.references.keys()) {
    const { section, list } = splitReference(k);
    note(list, section);
  }
  const bases = [...sections.keys()].sort((a, b) => a - b);
  if (!bases.length) return null;

  // Lists are packed: one ends where the next starts, the last at the padding.
  const lengths = new Map<number, number>();
  bases.forEach((base, i) => {
    let length = i + 1 < bases.length ? bases[i + 1] - base : MAX_LIST_LENGTH;
    for (let k = 0; k < length; k++)
      if (
        space.read(base + k) === 0xff &&
        space.read(base + k + 1) === 0xff &&
        space.read(base + k + 2) === 0xff
      ) {
        length = k;
        break;
      }
    lengths.set(base, length);
  });
  if ([...lengths.values()].some((n) => n < 1 || n > MAX_LIST_LENGTH))
    return null;

  const target = (section: number, selector: number) => {
    const at = section + (selector & 0xfe);
    return at >= table.start && at + 1 < table.end ? space.word(at) : -1;
  };
  const consistent = (list: number, section: number) => {
    for (let slot = 0; slot < requiredEntry(lengths.get(list)); slot++) {
      const selector = space.read(list + slot);
      if (selector === 0xff) continue;
      const dimensions = twoDimensional.get(target(section, selector));
      if (dimensions === undefined || dimensions !== ((selector & 1) === 1))
        return false;
    }
    return true;
  };

  // Lists that are alternatives of one another are configured by one helper.
  const family = new Map<number, number>();
  const root = (list: number): number => {
    const parent = family.get(list) ?? list;
    if (parent === list) return list;
    const top = root(parent);
    family.set(list, top);
    return top;
  };
  const byHelper = new Map<number, number[]>();
  for (const [list, entries] of helpers)
    for (const entry of entries) {
      const group = byHelper.get(entry) ?? [];
      byHelper.set(entry, group);
      group.push(list);
    }
  for (const group of byHelper.values())
    for (const list of group) family.set(root(list), root(Math.min(...group)));

  // A helper that only sets the list inherits the section from its caller.
  // Flow analysis then sees every caller's section: keep the one that fits
  // all the lists of that helper. One-or-two-dimensional agreement decides.
  const allSections = new Set([...sections.values()].flatMap((s) => [...s]));
  const sectionOf = new Map<number, number>();
  for (const group of new Set(bases.map(root))) {
    const lists = bases.filter((list) => root(list) === group);
    const seen = new Set(
      lists.flatMap((list) => [...requiredEntry(sections.get(list))])
    );
    const candidates = [...(seen.size ? seen : allSections)];
    const perList = lists.every(
      (list) => requiredEntry(sections.get(list)).size === 1
    );
    if (perList) {
      // Each list names its own section; a family may span several.
      for (const list of lists) {
        const [section] = requiredEntry(sections.get(list));
        if (!consistent(list, section)) return null;
        sectionOf.set(list, section);
      }
      continue;
    }
    const fitting = candidates.filter((section) =>
      lists.every((list) => consistent(list, section))
    );
    if (fitting.length !== 1) return null;
    for (const list of lists) sectionOf.set(list, fitting[0]);
  }

  const activeLists = new Set<number>();
  for (const k of coded.configurations.keys())
    activeLists.add(splitConfiguration(k).list);
  for (const k of coded.references.keys())
    activeLists.add(splitReference(k).list);

  const callSites = new Map<string, number[]>();
  for (const [k, sites] of everything.references) {
    const { section, list, slot } = splitReference(k);
    if (sectionOf.get(list) !== section) continue;
    callSites.set(
      `${list},${slot}`,
      [...sites].map(space.offset).sort((a, b) => a - b)
    );
  }

  const lists: SelectorList[] = bases.map((address) => ({
    address,
    pointerBase: requiredEntry(sectionOf.get(address)),
    length: requiredEntry(lengths.get(address)),
    active: activeLists.has(address),
    family: root(address),
  }));
  if (!lists.some((list) => list.active)) return null;

  const uses = new Map<number, MapUse>(
    table.addresses.map((address) => [
      address,
      { status: "unlisted", slots: [], called: false, siblings: [] },
    ])
  );
  const roles = new Map<string, Set<number>>();
  for (const list of lists)
    for (let slot = 0; slot < list.length; slot++) {
      const selector = space.read(list.address + slot);
      if (selector === 0xff) continue;
      const address = target(list.pointerBase, selector);
      requiredEntry(uses.get(address)).slots.push({
        list: list.address,
        pointerBase: list.pointerBase,
        slot,
        active: list.active,
        callSites: callSites.get(`${list.address},${slot}`) ?? [],
      });
      // Alternatives share family, section and length; position gives the role.
      const role = `${list.family},${list.pointerBase},${list.length},${slot}`;
      const members = roles.get(role) ?? new Set<number>();
      roles.set(role, members);
      members.add(address);
    }
  for (const [address, use] of uses) {
    if (!use.slots.length) continue;
    const active = use.slots.filter((slot) => slot.active);
    use.status = active.length ? "active" : "inactive-variant";
    use.called = active.some((slot) => slot.callSites.length > 0);
    const siblings = new Set<number>();
    for (const members of roles.values())
      if (members.has(address))
        for (const other of members) siblings.add(other);
    siblings.delete(address);
    use.siblings = [...siblings].sort((a, b) => a - b);
  }

  return { coding, lists, lookupSites: everything.sites.size, uses };
};

/** Only the reviewed Bertone list writers have a verified BA mask.
 * Reuse the normal trace so live conditions still keep both branches.
 */
export function bertoneProfiles(bytes: Uint8Array, coding: FirmwareCoding) {
  if (bytes.length !== 0x8000 || coding.readerAddress !== 0x7a8c) return null;
  // FNV-1a fingerprint of the selector routines, excluding editable data.
  const fingerprint = bytes
    .subarray(0x7b9d, 0x7f3c)
    .reduce((hash, byte) => Math.imul(hash ^ byte, 16777619), 0x811c9dc5);
  if (fingerprint >>> 0 !== 1843624625) return null;
  const roots = [
    0x7b9d, 0x7baa, 0x7bc8, 0x7c16, 0x7c4e, 0x7c6e, 0x7cb6, 0x7d5a, 0x7d6a,
    0x7dcc, 0x7dfc, 0x7e40, 0x7e98, 0x7ebf, 0x7ed6, 0x7ee6, 0x7efa, 0x7f2c,
  ];
  const space = addressSpace(bytes);
  const groups = new Map<
    string,
    { id: string; masks: number[]; lists: Set<number> }
  >();
  for (let mask = 0; mask <= 0x1e; mask += 2) {
    const result = trace(space, { ...coding, variant: mask }, roots);
    if (!result) return null;
    const lists = new Set(
      [...result.configurations.keys()].map((k) => splitConfiguration(k).list)
    );
    const key = [...lists].sort((a, b) => a - b).join(",");
    const group = groups.get(key) ?? {
      id: "P" + (groups.size + 1),
      masks: [],
      lists,
    };
    group.masks.push(mask);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function codingRows(
  profiles: ReturnType<typeof bertoneProfiles>,
  usage: { coding: FirmwareCoding; selection: MapUse }
) {
  if (!profiles) return null;
  const rows = profiles.map(({ id, masks, lists }) => ({
    id,
    masks,
    current: masks.includes(usage.coding.variant & 0x1e),
    compatible: usage.selection.slots.some((slot) => lists.has(slot.list)),
  }));
  if (
    rows.find((row) => row.current)?.compatible !==
    (usage.selection.status === "active")
  )
    return null;
  const selected = new Set(
    rows.filter((row) => row.compatible).flatMap((row) => row.masks)
  );
  const bits = [1, 2, 3, 4].filter((bit) =>
    [...selected].some((mask) => !selected.has(mask ^ (1 << bit)))
  );
  return { rows, bits };
}
