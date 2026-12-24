# Square Kufic–Inspired Chakobsa Sketcher

A zero-runtime-dependency, strictly Left-to-Right (LTR) technical drafting environment for designing Square Kufic–inspired **Chakobsa** letterforms, shared *rasm* skeleton sets, orthographic modifiers, contact-sheet specimens, and linear or repeating border frame compositions.

## Architecture & Stack

- **Runtime:** Vite + TypeScript (strict `ES2022`) + vanilla DOM / SVG / Canvas (`0` runtime dependencies).
- **Persistence:** `localStorage` autosave (`kufic-chakobsa.library.v7`), 50-step Undo/Redo (`Cmd/Ctrl+Z`, `Cmd/Ctrl+Shift+Z` / `Ctrl+Y`), and validated JSON Import/Export.
- **Core Modules:**
  - `src/model/` — TypeScript contracts (`types.ts`) and pure shared-*rasm* / variant / horizontal-shift operations (`skeletonSets.ts`).
  - `src/data/seedLibrary.ts` — Seeded `9×9` Chakobsa library covering all 22 base Chakobsa characters (`' / E`, `b`, `ch`, `d`, `dh`, `f`, `g`, `h`, `j`, `k`, `l`, `m`, `n`, `q`, `r`, `s`, `sh`, `t`, `th`, `v`, `y`, `z`, plus wide `EE` and standalone `gem`) in orthography-document order, shared skeleton sets (`Ch/H`, `B/F`, `D/Dh`, `G/K`, `R/Z`, `S/Sh`, `T/Th`), all 14 vowels in document order, `#`, single geminate `^3`, and phrase presets.
  - `src/engine/` — Notation parser/serializer (`parser.ts`) and tile/cluster/frame composition engine (`composer.ts`).
  - `src/render/` — Pure SVG layer renderer (`svgRenderer.ts`) and SVG / `1×..4×` PNG exporters (`exporters.ts`).
  - `src/state/store.ts` — Reactive store, history stack, and strict structural JSON validator.
  - `src/ui/` — `GridEditorView.ts`, `SpecimenView.ts`, and `PhraseComposerView.ts`.

---

## Grid Anatomy & Cell Shapes

Each glyph tile sits on a configurable unit grid of height `N ∈ {5, 7, 9, 11}` (default `9`) and per-variant column width `5..16` (default `9`):

| Zone | Coordinates | Purpose |
| :--- | :--- | :--- |
| **Left Tick Lane** | `col = 0` | Geminate 3-dot mark `^3` (kept clear of consonant strokes) |
| **Connector Rail** | `railRow = N - 3` (row `6` in `9×9`) | Horizontal baseline rail linking clusters and frames |
| **Sub-Baseline Lane** | `rows > railRow` (rows `7–8` in `9×9`) | Sub-baseline vowel marks (`ai`, `e`, `au`, `o`, `i`, `#`) and deep descenders |

Cells support five Square Kufic geometric primitives (`CellShape`):
- `full` — full square cell (`<rect>`)
- `tl`, `tr`, `br`, `bl` — 45° diagonal chamfer triangles (`<polygon>`)

---

## Shared *Rasm* Sets (`Combine` / `Un-combine`)

Letters that share a consonantal skeleton (*rasm*)—such as `ch / h / j`, `b / f`, `d / dh`, `g / k`, `r / z`, `s / sh`, and `t / th`—reference the same `SkeletonSet` while keeping independent `dots` and `dotOffsetsByVariant`:

- **`+ Combine`:** Select 2+ letters and choose which letter's skeleton becomes `baseSkeletonId`. Distinct dot maps are preserved and unreferenced *rasm* sets are automatically pruned.
- **`Un-combine (Fork)`:** Deep-clones the shared `SkeletonSet` (all variants, widths, `railCells`, `highlightCells`, and red flags) into an independent skeleton for that letter. Disabled when a letter is already the sole user of its skeleton.

---

## Variants, Rail Modes & Red Flags

- Each `SkeletonSet` holds one or more `SkeletonVariant` entries (`+ Add`, `Duplicate`, `Rename`, `Move Up/Down`, `Delete` guarded on the last variant).
- Variants can be flagged red (`Flag Red` + `Flag Note`) and annotated on the `highlights` layer (`#c62828` translucent markers in drafting views, stripped from clean exports).
- **Rail Modes:**
  - `overlay`: continuous rail across `railRow` on every tile and inter-cluster gap.
  - `baked`: uses per-variant `railCells` (preserving deliberate rail breaks/carve-outs, automatically extending across `widthDelta` columns). Painting/erasing the `rail` layer in the Grid Editor initializes `railCells` across `0 .. baseCols - 1` if previously `undefined`; `Reset Rail` restores automatic rail generation.
  - `hidden`: omits rail cells.

---

## Phrase Notation & Orthography Rules

Phrases are written strictly **Left-to-Right (LTR)** as space-separated clusters, with `+` joining tokens inside a cluster at `0` column gap:

```text
<letterId>[!][@variantId][^3][:<modifierKey>...][#]
```

| Token Syntax | Meaning | Example |
| :--- | :--- | :--- |
| `letterId` | Letter key (`^[A-Za-z0-9_']+$`) | `E`, `l`, `dh`, `EE`, `gem` |
| `+` | `0`-gap conjunct join inside a cluster | `s+n:i`, `b!+s`, `gem+b:a` |
| `!` | Suppress letter diacritic dots | `b!+s b!+sh` |
| `@variantId` | Select skeleton variant | `l@tall-arch`, `j@extended` |
| `:vowel` | Apply modifier (`a`, `aa`, `ai`, `e`, `au`, `o`, `i`, `ii`, `ia`, `iu`, `u`, `uu`, `ua`, `ui`) | `n:ii`, `l:i` |
| `#` or `:#` | Apply word-final mark (`#`) | `dh#` |
| `^3` | Apply 3-dot geminate doubling mark in `col 0` (standalone letter `gem` also available) | `t^3:a` |

- **Proportional Phrase Rendering & Conjuncts:** Letters and modifiers are edited on the full `9×9` grid, while the Phrase & Frame Composer renders proportionally by trimming empty leading/trailing columns per glyph (`1`-column gap between glyphs, `0`-column gap inside `+` conjuncts so adjacent consonants touch directly). Vowel modifiers inside a `+` conjunct apply only to the last consonant letter.
- **Orthographic Base vs Bare Consonants:** Consonant letters display their bare consonant label (`B`, `Ch`, `D`, `Dh`, `J`, `L`, etc.; the inherent `a` is implied) in the Grid Editor and Specimen Sheet (`C-a Base` toggle). Phrase composition always uses `showCaBase: false` so bare consonants in phrases like `b!+s` or `dh#` remain unmarked unless `:a` is explicitly written.
- **Horizontal Symbol Shifting:** Use `← Shift` and `Shift →` in the Grid Editor toolbar to nudge all cells of the active symbol (or modifier) left/right by 1 column without cropping at grid edges.
- **Wide Modifiers (`widthDelta`):** Long vowels (`aa`, `ii`) expand tile width by `widthDelta: 3` (`9 -> 12` columns) cleanly to the right.

---

## Frame Mode & Clean Exports

- **Repeating Border / Frame Mode:** Repeats any phrase across all four sides (`top` `0°`, `right` `90°`, `bottom` `180°` or `0°` with `Bottom Upright`, `left` `270°`), joined by 4 `N×N` 90° rail corner stubs around an editable centerpiece (*Dune: Part 3* War Chant Panel).
- **Clean Monochrome Exports:** `Export SVG` and `Export PNG (1×..4×)` emit `#000000` geometry on a transparent background with semantic `<g data-layer="...">` groups (`rail`, `skeleton`, `dots`, `modifiers`) and zero blueprint gridlines, highlights, or centerpiece chrome.

---

## JSON Schema (`1.0.0`)

Libraries validate against `schema/glyph-library.schema.json` (JSON Schema Draft 2020-12):
- `schemaVersion`: `"1.0.0"`
- `gridConfig`: `{ rows: 5|7|9|11, defaultCols: 5..16, railRowOffsetFromBottom: 1..4, defaultGapCols: 0..2 }`
- `skeletons`: non-empty array of `SkeletonSet` (`id`, `name`, `kind`, `variants[]`)
- `letters`: array of `LetterEntry` (`id`, `label`, `baseLabel`, `skeletonId`, `dots`, optional `dotOffsetsByVariant`, `defaultVariantId`)
- `modifiers`: array of `ModifierPreset` (`id`, `tokenKey`, `label`, `category`, `cells`, optional `widthDelta`)
- `phrases`: array of `PhrasePreset` (`id`, `name`, `notation`, optional `notes`)

---

## Development Scripts

```bash
npm run dev      # Start local Vite dev server
npm run build    # Typecheck (tsc --noEmit) and bundle (vite build)
npm test         # Run Vitest unit & schema test suites
npm run preview  # Preview production build
```
