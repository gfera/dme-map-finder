/** Run with bun scripts/bertone-coding.ts. Markdown goes to stdout. */
import assert from "node:assert/strict";
import { analyze } from "../tests/rom";
import { findPointerTables } from "../src/utils/map-base";
import { analyzeFirmwareUsage } from "../src/utils/firmware-usage";
import { decode } from "../src/utils/i8051";

const { buffer, maps } = analyze("bertone.bin");
const base = maps.filter((m) => !m.isAxis);
const table = findPointerTables(buffer)[0];
const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, "0");

// Bertone only. Start at the list writers, including helpers inheriting
// their pointer section. Check coverage against the full program trace.
const roots = [
  0x7b9d, 0x7baa, 0x7bc8, 0x7c16, 0x7c4e, 0x7c6e, 0x7cb6, 0x7d5a, 0x7d6a,
  0x7dcc, 0x7dfc, 0x7e40, 0x7e98, 0x7ebf, 0x7ed6, 0x7ee6, 0x7efa, 0x7f2c,
];
const instructions = new Map<number, ReturnType<typeof decode>>();
const read = (pc: number) => buffer[pc];
function select(ba: number, bb: number) {
  const lists = new Set<number>();
  for (const root of roots) {
    let pc = root,
      acc = -1,
      r0 = -1,
      high = -1;
    for (let steps = 0; ; steps++) {
      if (steps > 40) throw Error("Unexpected loop");
      const i = instructions.get(pc) ?? decode(read, pc);
      instructions.set(pc, i);
      const { op, b1, b2 } = i;
      pc += i.length;
      if (op === 0x78) r0 = b1;
      else if (op === 0xe6) acc = r0 === 0xba ? ba : r0 === 0xbb ? bb : -1;
      else if (op === 0x20 || op === 0x30) {
        assert(acc >= 0 && b1 >= 0xe0 && b1 <= 0xe7);
        if (Boolean(acc & (1 << (b1 & 7))) === (op === 0x20)) pc = i.targets[0];
      } else if (op === 0x80) pc = i.targets[0];
      else if (op === 0x75) {
        if (b1 === 0x75) high = b2;
        if (b1 === 0x76) {
          assert(high >= 0);
          lists.add(high * 256 + b2);
          break;
        }
      } else if (op === 0xe2 && [0x7ccb, 0x7d18].includes(i.address)) {
        // The two hysteresis blocks can exit to either adjacent bank.
        const first = i.address === 0x7ccb ? 0x7cbf : 0x7d0c;
        for (const at of [first, first + 0x3d]) {
          assert(buffer[at] === 0x75 && buffer[at + 4] === 0x76);
          lists.add(buffer[at + 2] * 256 + buffer[at + 5]);
        }
        break;
      } else if (op === 0xd2 || op === 0xc2) acc = -1;
      else if (op !== 0x90 && op !== 0xf6) throw Error(hex(i.address));
    }
  }
  return [...lists]
    .sort((a, b) => a - b)
    .map(hex)
    .join(" ");
}

const groups = new Map<string, number[]>();
for (let code = 0; code < 65536; code++) {
  const signature = select(code >> 8, code & 255);
  const codes = groups.get(signature) ?? [];
  codes.push(code);
  groups.set(signature, codes);
}
const seen = new Set<number>();
const profiles = [...groups].map(([signature, codes], i) => {
  const sample = buffer.slice();
  const record = base[0].usage!.coding.recordAddress;
  sample.fill(codes[0] >> 8, record, record + 3);
  sample.fill(codes[0] & 255, record + 3, record + 6);
  const result = analyzeFirmwareUsage(sample, table);
  assert(result);
  assert.equal(
    result.lists
      .filter((l) => l.active)
      .map((l) => hex(l.address))
      .join(" "),
    signature
  );
  const masks = [...new Set(codes.map((c) => (c >> 8) & 30))];
  assert.equal(codes.length, masks.length * 4096);
  const active = new Set<number>();
  for (const [address, use] of result.uses)
    if (use.status === "active") {
      active.add(address);
      seen.add(address);
    }
  return { id: "P" + (i + 1), masks, active, count: codes.length };
});
assert.equal(new Set(profiles.flatMap((p) => p.masks)).size, 16);
console.log("| Perfil | BA & 0x1E (hex) | Combinaciones | Mapas |");
console.log("|---|---|---:|---:|");
for (const p of profiles)
  console.log(
    `| ${p.id} | ${p.masks.map(hex).join(", ")} | ${p.count} | ${
      p.active.size
    } |`
  );
console.log(
  "\n| Datos (hex) | Nombre en la aplicación | Perfiles compatibles | Bits de BA que afectan la selección |"
);
console.log("|---|---|---|---|");
const paths = Array.from(
  { length: 16 },
  (_, i) => profiles.find((p) => p.masks.includes(i * 2))!.active
);
for (const m of base) {
  const ids = profiles.filter((p) => p.active.has(m.address)).map((p) => p.id);
  const bits = [1, 2, 3, 4].filter((bit) =>
    paths.some(
      (s, i) => s.has(m.address) !== paths[i ^ (1 << (bit - 1))].has(m.address)
    )
  );
  console.log(
    `| ${hex(m.dataAddress)} | ${m.name} | ${
      ids.length === profiles.length ? "Todos" : ids.join(", ") || "Ninguno"
    } | ${bits.join(", ") || "—"} |`
  );
}
console.error({
  profiles: profiles.length,
  linked: seen.size,
  always: base.filter((m) => profiles.every((p) => p.active.has(m.address)))
    .length,
});
