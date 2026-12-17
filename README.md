# DME Map Finder

Web app that opens the ROM dump (`.bin`, 32 KB or 64 KB) of a Bosch Motronic 1.x engine computer
(BMW M42/M43), finds its calibration tables ("maps"), explains the evidence behind their labels, and lets you edit values locally.
Save a new checksum-corrected ROM (`.bin`) or export a [TunerPro](https://www.tunerpro.net/)
definition (`.xdf`). The original file is never overwritten and ROM data stays in your browser.

## Inspect and edit

- Filter calibration data, axis breakpoints, temperature-related tables, firmware-linked purposes,
  or unknown output units. Each table explains its purpose, activation evidence, and uncertainty.
- Inspect **Map selection** to see recovered coding paths, selector references, and alternative
  tables. For compatible Bertone code, local load/state conditions are also shown. Static selection
  analysis does not establish that a table is currently running.
- Right-click an open map tab to close all tabs, tabs to its right, or tabs to its left.
- Click a cell or axis breakpoint. Choose raw bytes or the available converted scale, inspect the
  stored-value preview, then apply. Unknown physical units remain raw; estimated units are labeled.
- Review byte changes, undo/redo, and **Save ROM copy**. The download includes an updated checksum.
  Edits live in memory; save before closing. Opening another ROM asks before discarding edits.

Most purpose labels remain estimates. Two Bertone-compatible CTS × IAT tables have a traced
ignition-correction role, but their physical units and bank-selection conditions remain unresolved.
The two 32 KB RPM records are not a confirmed cut/restart pair. The 64 KB checksum rule is supported
by one available sample. See [the research notes](docs/agents/investigacion-semantica.md).

Live: <https://gfera.github.io/dme-map-finder/>

## Development

```bash
bun install            # bun is the only supported runtime and package manager
bun run dev            # http://localhost:3000/dme-map-finder/
bun run test           # vitest, against the ROMs in tests/fixtures
bun run lint           # type check
bun run lint:eslint    # ESLint + Prettier
bun run build          # dist/
```

Using this repo with an AI agent? Start at [AGENTS.md](AGENTS.md).
