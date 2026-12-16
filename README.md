# DME Map Finder

Web app that opens the ROM dump (`.bin`, 32 KB or 64 KB) of a Bosch Motronic 1.x engine computer
(BMW M42/M43), finds its calibration tables ("maps"), shows them, and exports a
[TunerPro](https://www.tunerpro.net/) definition (`.xdf`) so you can edit them. It never changes the ROM
and nothing leaves your browser.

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
