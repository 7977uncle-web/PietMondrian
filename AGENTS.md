# PietMondrian — Project Briefing & Engineering Rules

## 1. Overview & Stack
- **Goal:** Web-based 3D aluminum extrusion furniture designer (`PietMondrian`) for configuring desks, benches, cabinets, and shelving with workshop-ready BOM & Cut Lists.
- **Stack:** Vanilla JavaScript (ES modules), Three.js, WebGL, HTML5 Canvas, Vite (`npm run dev`), Windows PowerShell, Git/GitHub.
- **Workflow Preference:** Keep geometry/topology logic cleanly separated from 3D rendering and UI (`src/core/` vs `src/render/` vs `src/ui/`). Treat topology state as the single source of truth.

## 2. Core Architecture
- **`src/core/topology.js`** — Coordinate-based partition/cell model (`cells`, `panels`, `nodes`, `edges`).
  - User overrides persist across rebuilds via `customRails`, `deletedRails`, and `customNodes`.
  - `trimAndSyncBounds()` normalizes coordinates to frame bounds; `rebuildEdgesFromCells()` resolves structural priority **`Y (posts) > X (crossbars) > Z (depth rails)`** and computes exact `cutLength` vs centerline span.
  - `moveCellFace()` remaps `panels`, `deletedRails`, `customRails`, `customNodes`, and joint connections so deleted rails never grow back during lengthwise or sideways cell drags.
- **`src/render/viewport3d.js`** — Three.js scene, gizmos, selection highlights, and live overlays (`previewRailCut`, `previewNodeOnRail`, `clearRailCutPreview`).
- **`src/ui/`** — Floating inspectors and menus (`railInspector.js`, `contextMenu.js`, floating HUD). Keep pointer/dblclick/keydown events contained (`e.stopPropagation()`) so UI clicks never deselect 3D objects.
- **`src/main.js`** — App state, undo/redo (`runEdit`), multi-frame object list, and wiring between core, viewport, and UI.

## 3. Mechanical Engineering Rules (Do Not Violate)
- **Extrusion cuts:** Always distinguish node-to-node centerline span (`hi - lo`) from physical `cutLength` (accounting for half-profile `p/2` butt joints).
- **Panel mounting clearances:**
  - `slot`: panel engages into T-slot (`clearOpening + 2 × slotEngagement`).
  - `flush`: panel sits inside opening with clearance (`clearOpening - 2 × flushGap`).
  - `overlay`: panel covers outer frame (`clearOpening + 2 × profile - 2 × inset`).
  - Keep `Unassigned` panel materials clearly flagged (never silently treat them as wood/acrylic).
- **Hardware & Joints:** Inner corner braces, external plates (L/T/X), and hidden insertion connectors must stay synchronized with joint validation and clearance checks.
- **2D Nesting / Sheet Defaults:** Group panels by **material + thickness**, default sheet size **`600 × 900 mm`** (editable per material group), with true-scale `mm` laser-ready SVG export.

## 4. Current Status & Priorities
- **Completed (committed in Git):**
  - 3D/2D partition-based modeling, rail/panel/cell extrusion, and slot/overlay constraint checks.
  - Live 3D + 2D rail cut preview (`Cut to mm`, `Keep −Axis` / `Keep +Axis`) and persistent rail selection during step moves.
  - Ghost deleted-rail bug fixed for both lengthwise and sideways cell resizing.
  - "Add Node on Rail" (`addNodeOnRail`) with live 3D collar/span preview and 2D track bar in `railInspector.js`.
- **Priority #1 (Active Focus):** Workshop-ready **BOM & Cut List** system:
  1. 1D Extrusion Cut List + stock-bar optimization (stock length, saw kerf, end trim, yield/waste %, visual bar strips).
  2. 2D Panel Cut List + per-material/thickness sheet nesting (inline SVG preview + laser SVG export).
  3. Accurate joint-driven hardware & fastener counts (mapped 1-to-1 from the structure/joint validator, plus configurable spare %).
  4. Multi-frame rollup (Active Frame vs. All Frames) + CSV and plain-text supplier order export.
- **Lowest Priority (Parked):** Step-by-step installation guide (do not spend time on this unless asked).

## 5. Working Agreements for the Agent
- For clear feature requests or bug fixes, inspect the real files and implement end-to-end without waiting for plan approval; only pause to ask when requirements are genuinely ambiguous or destructive.
- Keep edits minimal and modular—do not refactor unrelated modules or introduce unnecessary npm dependencies.
- After code changes, verify the Vite build (`npm run build` or live dev server check) and watch for `vite:command-lock` on Windows if a dev server is already running.