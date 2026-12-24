import {
  cellKey,
  parseCellKey,
  type CellMap,
  type DotOffset,
  type GlyphLibrary,
  type LetterEntry,
  type ModifierPreset,
  type ModifierZone,
  type PhrasePreset,
  type SkeletonSet,
  type SkeletonVariant,
} from './types';

function cloneCellMap(map: CellMap): CellMap {
  return { ...map };
}

function cloneVariant(variant: SkeletonVariant): SkeletonVariant {
  const copy: SkeletonVariant = {
    id: variant.id,
    name: variant.name,
    cells: cloneCellMap(variant.cells),
  };
  if (variant.cols !== undefined) {
    copy.cols = variant.cols;
  }
  if (variant.railCells !== undefined) {
    copy.railCells = cloneCellMap(variant.railCells);
  }
  if (variant.highlightCells !== undefined) {
    copy.highlightCells = cloneCellMap(variant.highlightCells);
  }
  if (variant.flagged !== undefined) {
    copy.flagged = variant.flagged;
  }
  if (variant.flagNote !== undefined) {
    copy.flagNote = variant.flagNote;
  }
  return copy;
}

function cloneSkeleton(skeleton: SkeletonSet): SkeletonSet {
  const copy: SkeletonSet = {
    id: skeleton.id,
    name: skeleton.name,
    kind: skeleton.kind,
    variants: skeleton.variants.map(cloneVariant),
  };
  if (skeleton.rows !== undefined) {
    copy.rows = skeleton.rows;
  }
  if (skeleton.defaultCols !== undefined) {
    copy.defaultCols = skeleton.defaultCols;
  }
  return copy;
}

function cloneDotOffsets(
  offsets: Record<string, DotOffset>,
): Record<string, DotOffset> {
  const out: Record<string, DotOffset> = {};
  for (const [k, v] of Object.entries(offsets)) {
    out[k] = { dRow: v.dRow, dCol: v.dCol };
  }
  return out;
}

function cloneLetter(letter: LetterEntry): LetterEntry {
  const copy: LetterEntry = {
    id: letter.id,
    label: letter.label,
    baseLabel: letter.baseLabel,
    skeletonId: letter.skeletonId,
    dots: cloneCellMap(letter.dots),
  };
  if (letter.dotOffsetsByVariant !== undefined) {
    copy.dotOffsetsByVariant = cloneDotOffsets(letter.dotOffsetsByVariant);
  }
  if (letter.defaultVariantId !== undefined) {
    copy.defaultVariantId = letter.defaultVariantId;
  }
  return copy;
}

function cloneModifier(mod: ModifierPreset): ModifierPreset {
  const copy: ModifierPreset = {
    id: mod.id,
    tokenKey: mod.tokenKey,
    label: mod.label,
    category: mod.category,
  };
  if (mod.cells !== undefined) {
    copy.cells = cloneCellMap(mod.cells);
  }
  if (mod.leftCells !== undefined) {
    copy.leftCells = cloneCellMap(mod.leftCells);
  }
  if (mod.leftCols !== undefined) {
    copy.leftCols = mod.leftCols;
  }
  if (mod.middleCells !== undefined) {
    copy.middleCells = cloneCellMap(mod.middleCells);
  }
  if (mod.middleCols !== undefined) {
    copy.middleCols = mod.middleCols;
  }
  if (mod.rightCells !== undefined) {
    copy.rightCells = cloneCellMap(mod.rightCells);
  }
  if (mod.rightCols !== undefined) {
    copy.rightCols = mod.rightCols;
  }
  if (mod.widthDelta !== undefined) {
    copy.widthDelta = mod.widthDelta;
  }
  if (mod.flagged !== undefined) {
    copy.flagged = mod.flagged;
  }
  if (mod.notes !== undefined) {
    copy.notes = mod.notes;
  }
  return copy;
}

function clonePhrase(phrase: PhrasePreset): PhrasePreset {
  const copy: PhrasePreset = {
    id: phrase.id,
    name: phrase.name,
    notation: phrase.notation,
  };
  if (phrase.notes !== undefined) {
    copy.notes = phrase.notes;
  }
  return copy;
}

function cloneLibrary(lib: GlyphLibrary): GlyphLibrary {
  const copy: GlyphLibrary = {
    schemaVersion: lib.schemaVersion,
    gridConfig: { ...lib.gridConfig },
    skeletons: lib.skeletons.map(cloneSkeleton),
    letters: lib.letters.map(cloneLetter),
    modifiers: lib.modifiers.map(cloneModifier),
    phrases: lib.phrases.map(clonePhrase),
  };
  if (lib.name !== undefined) {
    copy.name = lib.name;
  }
  return copy;
}

function sanitizeIdBase(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

function makeUniqueId(existingIds: Set<string>, rawBase: string, fallback: string): string {
  const base = sanitizeIdBase(rawBase, fallback);
  if (!existingIds.has(base)) {
    return base;
  }
  let n = 2;
  while (existingIds.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}

function makeUniqueSkeletonId(lib: GlyphLibrary, rawBase: string): string {
  const existing = new Set(lib.skeletons.map((s) => s.id));
  return makeUniqueId(existing, rawBase, 'skeleton');
}

function findSkeletonOrThrow(lib: GlyphLibrary, skeletonId: string): SkeletonSet {
  const skeleton = lib.skeletons.find((s) => s.id === skeletonId);
  if (!skeleton) {
    throw new Error(`Unknown skeleton ID: "${skeletonId}"`);
  }
  return skeleton;
}

function findVariantOrThrow(skeleton: SkeletonSet, variantId: string): SkeletonVariant {
  const variant = skeleton.variants.find((v) => v.id === variantId);
  if (!variant) {
    throw new Error(`Unknown variant ID "${variantId}" on skeleton "${skeleton.id}"`);
  }
  return variant;
}

export function getLettersForSkeleton(lib: GlyphLibrary, skeletonId: string): LetterEntry[] {
  return lib.letters.filter((l) => l.skeletonId === skeletonId);
}

export function combineLetters(
  lib: GlyphLibrary,
  letterIds: string[],
  baseSkeletonId: string,
): GlyphLibrary {
  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const id of letterIds) {
    if (!seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }

  if (uniqueIds.length < 2) {
    throw new Error('combineLetters requires at least 2 unique letter IDs');
  }

  const nextLib = cloneLibrary(lib);
  const baseSkeleton = findSkeletonOrThrow(nextLib, baseSkeletonId);
  const baseVariantIds = new Set(baseSkeleton.variants.map((v) => v.id));

  for (const id of uniqueIds) {
    const found = nextLib.letters.find((l) => l.id === id);
    if (!found) {
      throw new Error(`Unknown letter ID: "${id}"`);
    }
  }

  for (const letter of nextLib.letters) {
    if (!seen.has(letter.id)) {
      continue;
    }
    letter.skeletonId = baseSkeletonId;
    if (letter.defaultVariantId !== undefined && !baseVariantIds.has(letter.defaultVariantId)) {
      delete letter.defaultVariantId;
    }
  }

  const referencedSkeletonIds = new Set(nextLib.letters.map((l) => l.skeletonId));
  nextLib.skeletons = nextLib.skeletons.filter((s) => referencedSkeletonIds.has(s.id));

  return nextLib;
}

export function uncombineLetter(lib: GlyphLibrary, letterId: string): GlyphLibrary {
  const nextLib = cloneLibrary(lib);
  const letter = nextLib.letters.find((l) => l.id === letterId);
  if (!letter) {
    throw new Error(`Unknown letter ID: "${letterId}"`);
  }

  const source = findSkeletonOrThrow(nextLib, letter.skeletonId);
  if (getLettersForSkeleton(nextLib, letter.skeletonId).length <= 1) {
    throw new Error('Letter is already using an unshared skeleton');
  }

  const forkedId = makeUniqueSkeletonId(nextLib, `${letter.id}-base`);
  const forkedSkeleton = cloneSkeleton(source);
  forkedSkeleton.id = forkedId;
  forkedSkeleton.name = `${letter.label} (forked from ${source.name})`;

  nextLib.skeletons.push(forkedSkeleton);
  letter.skeletonId = forkedId;

  return nextLib;
}

export function addVariant(
  lib: GlyphLibrary,
  skeletonId: string,
  name: string,
  cloneFromVariantId?: string,
): GlyphLibrary {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('Variant name cannot be empty');
  }

  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);
  const existingIds = new Set(skeleton.variants.map((v) => v.id));
  const newId = makeUniqueId(existingIds, trimmedName, 'variant');

  let newVariant: SkeletonVariant;
  if (cloneFromVariantId !== undefined) {
    const source = findVariantOrThrow(skeleton, cloneFromVariantId);
    newVariant = cloneVariant(source);
    newVariant.id = newId;
    newVariant.name = trimmedName;
  } else {
    newVariant = {
      id: newId,
      name: trimmedName,
      cells: {},
    };
  }

  skeleton.variants.push(newVariant);
  return nextLib;
}

export function duplicateVariant(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  newName?: string,
): GlyphLibrary {
  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);
  const source = findVariantOrThrow(skeleton, variantId);

  const targetName = newName !== undefined ? newName.trim() : `${source.name} Copy`;
  if (!targetName) {
    throw new Error('Variant name cannot be empty');
  }

  const existingIds = new Set(skeleton.variants.map((v) => v.id));
  const newId = makeUniqueId(
    existingIds,
    newName !== undefined ? targetName : `${source.id}-copy`,
    'variant-copy',
  );

  const copy = cloneVariant(source);
  copy.id = newId;
  copy.name = targetName;
  skeleton.variants.push(copy);

  return nextLib;
}

export function renameVariant(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  newName: string,
): GlyphLibrary {
  const trimmedName = newName.trim();
  if (!trimmedName) {
    throw new Error('Variant name cannot be empty');
  }

  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);
  const variant = findVariantOrThrow(skeleton, variantId);
  variant.name = trimmedName;

  return nextLib;
}

export function reorderVariants(
  lib: GlyphLibrary,
  skeletonId: string,
  orderedVariantIds: string[],
): GlyphLibrary {
  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);

  if (orderedVariantIds.length !== skeleton.variants.length) {
    throw new Error('orderedVariantIds must be an exact permutation of current variants');
  }

  const byId = new Map(skeleton.variants.map((v) => [v.id, v]));
  const seen = new Set<string>();
  const reordered: SkeletonVariant[] = [];

  for (const id of orderedVariantIds) {
    if (seen.has(id)) {
      throw new Error(`Duplicate variant ID in reorderVariants: "${id}"`);
    }
    const variant = byId.get(id);
    if (!variant) {
      throw new Error(`Unknown variant ID in reorderVariants: "${id}"`);
    }
    seen.add(id);
    reordered.push(variant);
  }

  skeleton.variants = reordered;
  return nextLib;
}

export function deleteVariant(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
): GlyphLibrary {
  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);
  findVariantOrThrow(skeleton, variantId);

  if (skeleton.variants.length <= 1) {
    throw new Error('Cannot delete the last remaining variant');
  }

  skeleton.variants = skeleton.variants.filter((v) => v.id !== variantId);

  for (const letter of nextLib.letters) {
    if (letter.skeletonId !== skeletonId) {
      continue;
    }
    if (letter.defaultVariantId === variantId) {
      delete letter.defaultVariantId;
    }
    if (letter.dotOffsetsByVariant && variantId in letter.dotOffsetsByVariant) {
      delete letter.dotOffsetsByVariant[variantId];
      if (Object.keys(letter.dotOffsetsByVariant).length === 0) {
        delete letter.dotOffsetsByVariant;
      }
    }
  }

  return nextLib;
}

export function toggleVariantFlag(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  flagged?: boolean,
  flagNote?: string,
): GlyphLibrary {
  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);
  const variant = findVariantOrThrow(skeleton, variantId);

  variant.flagged = flagged !== undefined ? flagged : !Boolean(variant.flagged);
  if (flagNote !== undefined) {
    variant.flagNote = flagNote;
  }

  return nextLib;
}

function canShiftMap(
  map: CellMap | undefined,
  deltaRow: number,
  deltaCol: number,
  rows: number,
  cols: number,
): boolean {
  if (!map) {
    return true;
  }
  for (const key of Object.keys(map)) {
    const parsed = parseCellKey(key);
    if (!parsed) continue;
    const nextRow = parsed.row + deltaRow;
    const nextCol = parsed.col + deltaCol;
    if (nextRow < 0 || nextRow >= rows || nextCol < 0 || nextCol >= cols) {
      return false;
    }
  }
  return true;
}

function shiftMap(
  map: CellMap,
  deltaRow: number,
  deltaCol: number,
  rows: number,
  cols: number,
  clipOutOfBounds = false,
): CellMap {
  const shifted: CellMap = {};
  for (const [key, shape] of Object.entries(map)) {
    const parsed = parseCellKey(key);
    if (!parsed) continue;
    const nextRow = parsed.row + deltaRow;
    const nextCol = parsed.col + deltaCol;
    if (nextRow < 0 || nextRow >= rows || nextCol < 0 || nextCol >= cols) {
      if (clipOutOfBounds) continue;
      throw new Error(
        `Cannot shift cell (${parsed.row},${parsed.col}) outside 0..${rows - 1} x 0..${cols - 1}`,
      );
    }
    shifted[cellKey(nextRow, nextCol)] = shape;
  }
  return shifted;
}

function canShiftSymbol(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  deltaRow: number,
  deltaCol: number,
): boolean {
  if (deltaRow === 0 && deltaCol === 0) return true;
  const skeleton = lib.skeletons.find((s) => s.id === skeletonId);
  const variant = skeleton?.variants.find((v) => v.id === variantId);
  if (!skeleton || !variant) return false;

  const rows = skeleton.rows ?? lib.gridConfig.rows;
  const cols = variant.cols ?? skeleton.defaultCols ?? lib.gridConfig.defaultCols;
  if (!canShiftMap(variant.cells, deltaRow, deltaCol, rows, cols)) return false;
  if (!canShiftMap(variant.highlightCells, deltaRow, deltaCol, rows, cols)) return false;

  const peers = lib.letters.filter((l) => l.skeletonId === skeletonId);
  for (const letter of peers) {
    const offset = letter.dotOffsetsByVariant?.[variantId];
    const offsetRow = offset?.dRow ?? 0;
    const offsetCol = offset?.dCol ?? 0;
    for (const key of Object.keys(letter.dots)) {
      const parsed = parseCellKey(key);
      if (!parsed) continue;
      const effectiveRow = parsed.row + offsetRow + deltaRow;
      const effectiveCol = parsed.col + offsetCol + deltaCol;
      if (effectiveRow < 0 || effectiveRow >= rows || effectiveCol < 0 || effectiveCol >= cols) {
        return false;
      }
    }
  }

  return true;
}

function shiftSymbol(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  deltaRow: number,
  deltaCol: number,
  boundaryError: string,
): GlyphLibrary {
  if (deltaRow === 0 && deltaCol === 0) return cloneLibrary(lib);
  if (!canShiftSymbol(lib, skeletonId, variantId, deltaRow, deltaCol)) {
    throw new Error(boundaryError);
  }

  const nextLib = cloneLibrary(lib);
  const skeleton = findSkeletonOrThrow(nextLib, skeletonId);
  const variant = findVariantOrThrow(skeleton, variantId);
  const rows = skeleton.rows ?? nextLib.gridConfig.rows;
  const cols = variant.cols ?? skeleton.defaultCols ?? nextLib.gridConfig.defaultCols;

  variant.cells = shiftMap(variant.cells, deltaRow, deltaCol, rows, cols);
  if (variant.highlightCells) {
    variant.highlightCells = shiftMap(variant.highlightCells, deltaRow, deltaCol, rows, cols);
  }
  if (variant.railCells && deltaCol !== 0) {
    variant.railCells = shiftMap(variant.railCells, 0, deltaCol, rows, cols, true);
  }

  for (const letter of nextLib.letters) {
    if (letter.skeletonId !== skeletonId) continue;
    letter.dots = shiftMap(letter.dots, deltaRow, deltaCol, rows, cols, true);
  }

  return nextLib;
}

export function canShiftSymbolHorizontal(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  deltaCol: number,
): boolean {
  return canShiftSymbol(lib, skeletonId, variantId, 0, deltaCol);
}

export function shiftSymbolHorizontal(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  deltaCol: number,
): GlyphLibrary {
  return shiftSymbol(
    lib,
    skeletonId,
    variantId,
    0,
    deltaCol,
    deltaCol < 0
      ? 'Cannot shift left: symbol cells already at column 0'
      : 'Cannot shift right: symbol cells already at rightmost column',
  );
}

export function canShiftSymbolVertical(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  deltaRow: number,
): boolean {
  return canShiftSymbol(lib, skeletonId, variantId, deltaRow, 0);
}

export function shiftSymbolVertical(
  lib: GlyphLibrary,
  skeletonId: string,
  variantId: string,
  deltaRow: number,
): GlyphLibrary {
  return shiftSymbol(
    lib,
    skeletonId,
    variantId,
    deltaRow,
    0,
    deltaRow < 0
      ? 'Cannot shift up: symbol cells already at row 0'
      : 'Cannot shift down: symbol cells already at bottom row',
  );
}

export const DEFAULT_MODIFIER_ZONE_COLS: Record<ModifierZone, number> = {
  left: 3,
  middle: 5,
  right: 3,
};

export function hasZonedModifierData(mod: ModifierPreset): boolean {
  return (
    mod.leftCells !== undefined ||
    mod.middleCells !== undefined ||
    mod.rightCells !== undefined
  );
}

export function getModifierZoneCells(mod: ModifierPreset, zone: ModifierZone): CellMap {
  if (zone === 'left') return mod.leftCells ?? {};
  if (zone === 'right') return mod.rightCells ?? {};
  return mod.middleCells ?? (!hasZonedModifierData(mod) ? (mod.cells ?? {}) : {});
}

export function getModifierZoneConfiguredCols(
  mod: ModifierPreset,
  zone: ModifierZone,
  fallbackDefaultCols = 9,
): number {
  const explicit =
    zone === 'left'
      ? mod.leftCols
      : zone === 'right'
        ? mod.rightCols
        : mod.middleCols;
  if (explicit !== undefined) {
    return explicit;
  }
  if (!hasZonedModifierData(mod) && zone === 'middle') {
    return fallbackDefaultCols + (mod.widthDelta ?? 0);
  }
  const map = getModifierZoneCells(mod, zone);
  let maxCol = -1;
  for (const key of Object.keys(map)) {
    const parsed = parseCellKey(key);
    if (parsed && parsed.col > maxCol) {
      maxCol = parsed.col;
    }
  }
  return Math.max(DEFAULT_MODIFIER_ZONE_COLS[zone], maxCol + 1);
}

export function getModifierZoneRenderCols(mod: ModifierPreset, zone: ModifierZone): number {
  const map = getModifierZoneCells(mod, zone);
  const explicit =
    zone === 'left'
      ? mod.leftCols
      : zone === 'right'
        ? mod.rightCols
        : mod.middleCols;
  let maxCol = -1;
  for (const key of Object.keys(map)) {
    const parsed = parseCellKey(key);
    if (parsed && parsed.col > maxCol) {
      maxCol = parsed.col;
    }
  }
  if (maxCol < 0) {
    return 0;
  }
  return Math.max(explicit ?? 1, maxCol + 1);
}

export function getModifierTotalCellCount(mod: ModifierPreset): number {
  if (hasZonedModifierData(mod)) {
    return (
      Object.keys(mod.leftCells ?? {}).length +
      Object.keys(mod.middleCells ?? {}).length +
      Object.keys(mod.rightCells ?? {}).length
    );
  }
  return Object.keys(mod.cells ?? {}).length;
}

function canShiftModifier(
  lib: GlyphLibrary,
  modifierId: string,
  deltaRow: number,
  deltaCol: number,
  zone?: ModifierZone,
): boolean {
  if (deltaRow === 0 && deltaCol === 0) return true;
  const mod = lib.modifiers.find((m) => m.id === modifierId);
  if (!mod) return false;
  const rows = lib.gridConfig.rows;
  if (zone !== undefined || hasZonedModifierData(mod)) {
    const targetZone = zone ?? 'middle';
    const map = getModifierZoneCells(mod, targetZone);
    const cols = getModifierZoneConfiguredCols(mod, targetZone, lib.gridConfig.defaultCols);
    return canShiftMap(map, deltaRow, deltaCol, rows, cols);
  }
  const cols = lib.gridConfig.defaultCols + (mod.widthDelta ?? 0);
  return canShiftMap(mod.cells ?? {}, deltaRow, deltaCol, rows, cols);
}

function shiftModifier(
  lib: GlyphLibrary,
  modifierId: string,
  deltaRow: number,
  deltaCol: number,
  boundaryError: string,
  zone?: ModifierZone,
): GlyphLibrary {
  if (deltaRow === 0 && deltaCol === 0) return cloneLibrary(lib);
  if (!canShiftModifier(lib, modifierId, deltaRow, deltaCol, zone)) {
    throw new Error(boundaryError);
  }
  const nextLib = cloneLibrary(lib);
  const mod = nextLib.modifiers.find((m) => m.id === modifierId);
  if (!mod) throw new Error(`Unknown modifier: "${modifierId}"`);

  const rows = nextLib.gridConfig.rows;
  if (zone !== undefined || hasZonedModifierData(mod)) {
    const targetZone = zone ?? 'middle';
    const map = getModifierZoneCells(mod, targetZone);
    const cols = getModifierZoneConfiguredCols(mod, targetZone, nextLib.gridConfig.defaultCols);
    const shifted = shiftMap(map, deltaRow, deltaCol, rows, cols);
    if (targetZone === 'left') {
      mod.leftCells = shifted;
      mod.leftCols = cols;
    } else if (targetZone === 'right') {
      mod.rightCells = shifted;
      mod.rightCols = cols;
    } else {
      mod.middleCells = shifted;
      mod.middleCols = cols;
    }
    return nextLib;
  }

  const cols = nextLib.gridConfig.defaultCols + (mod.widthDelta ?? 0);
  mod.cells = shiftMap(mod.cells ?? {}, deltaRow, deltaCol, rows, cols);
  return nextLib;
}

export function canShiftModifierHorizontal(
  lib: GlyphLibrary,
  modifierId: string,
  deltaCol: number,
  zone?: ModifierZone,
): boolean {
  return canShiftModifier(lib, modifierId, 0, deltaCol, zone);
}

export function shiftModifierHorizontal(
  lib: GlyphLibrary,
  modifierId: string,
  deltaCol: number,
  zone?: ModifierZone,
): GlyphLibrary {
  return shiftModifier(
    lib,
    modifierId,
    0,
    deltaCol,
    deltaCol < 0
      ? 'Cannot shift left: modifier cells already at column 0'
      : 'Cannot shift right: modifier cells already at rightmost column',
    zone,
  );
}

export function canShiftModifierVertical(
  lib: GlyphLibrary,
  modifierId: string,
  deltaRow: number,
  zone?: ModifierZone,
): boolean {
  return canShiftModifier(lib, modifierId, deltaRow, 0, zone);
}

export function shiftModifierVertical(
  lib: GlyphLibrary,
  modifierId: string,
  deltaRow: number,
  zone?: ModifierZone,
): GlyphLibrary {
  return shiftModifier(
    lib,
    modifierId,
    deltaRow,
    0,
    deltaRow < 0
      ? 'Cannot shift up: modifier cells already at row 0'
      : 'Cannot shift down: modifier cells already at bottom row',
    zone,
  );
}
