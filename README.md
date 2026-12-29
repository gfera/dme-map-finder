# DME Map Finder

Web app that opens the ROM dump (`.bin`, 32 KB or 64 KB) of a Bosch Motronic 1.x engine computer
(BMW M42/M43), finds its calibration tables ("maps"), explains the evidence behind their labels, and lets you edit values locally.
Save a new checksum-corrected ROM (`.bin`) or export a [TunerPro](https://www.tunerpro.net/)
definition (`.xdf`). The original file is only replaced if you pick it when saving, and ROM data stays in your browser.

## Inspect and edit

- Filter calibration data, axis breakpoints, temperature-related tables, firmware-linked purposes,
  or unknown output units. Each table explains its purpose, activation evidence, and uncertainty.
- Open **Map details** to see recovered coding paths, selector references, and alternative
  tables. For compatible Bertone code, local load/state conditions are also shown. Static selection
  analysis does not establish that a table is currently running.
- Right-click an open map tab to close all tabs, tabs to its right, or tabs to its left.
- Use **Hide library** to expand the workspace. **2D** plots a curve for the selected row.
  Tables with two axes also offer **3D**. Drag the surface or use the rotation slider.
- Use **Combined views** for ignition or injection, or toggle **LOW + HIGH** on a compatible
  source map. Matching cells at the shared load and shared breakpoints update both tables in one
  undo step. Highlighted cells with different LOW and HIGH values let you edit each separately.
  The ROM and XDF keep both original tables. Edit raw axis deltas in the individual maps.
- Click a cell or axis breakpoint. Choose raw bytes or the available converted scale, inspect the
  stored-value preview, then apply. Unknown physical units remain raw; estimated units are labeled.
- In the cell editor, use **Scope** to select a row, column, or the whole table. Set a value,
  add or subtract an amount, or apply a signed percentage to each selected value. Use
  **Adjust table** to start with the whole table selected. Each adjustment is one undo step.
- Open any of the three AFM tables and select **AFM curve** to inspect all 256 ADC samples.
  The curve shows relative airflow and overlays the reference ROM's curve when available.
- Review byte changes, undo/redo, and **Save ROM as…**. The saved file includes an updated checksum.
  Chromium browsers with the system save dialog let you choose the folder and name; others ask for
  the name and follow the browser's download settings.
  Edits live in memory; save before closing. Opening another ROM asks before discarding edits.

## Compare two ROMs

1. Open the ROM you want to edit, then use **Compare ROM** to load a read-only reference.
   Filter the library by **Different from reference** or **Unmatched tables**.
2. Open a physical table. If several reference tables fit, choose the address and coding branch.
   Matching checks the name, category, descriptors and conversion scales.
   These checks cannot establish that two calibrations are interchangeable.
3. Blue numbers under changed values show the reference for tables with matching dimensions.
   The grid pairs those cells by row and column. The 2D and 3D plots can interpolate in the
   shared axis range, including tables with different dimensions. Use **Plot** to inspect
   either ROM individually.
4. Click a cell, choose **Copy reference**, review the preview and click **Apply value**.
   To replace the whole table, confirm **Copy table** or **Copy table + axes**.
   Each copy is one undo step. Click the changed byte count to review edits before saving.

Maps marked *Firmware-linked* are named after the code that uses them. The rest remain estimates from
their shape and values. Nothing has been measured on an engine.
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
