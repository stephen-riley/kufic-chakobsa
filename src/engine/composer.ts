import {
  getModifierZoneRenderCols,
  hasZonedModifierData,
} from '../model/skeletonSets';
import {
  cellKey,
  parseCellKey,
  type CellMap,
  type CellShape,
  type ClusterUnit,
  type ComposedTile,
  type CornerId,
  type CornerStub,
  type FrameLayout,
  type FrameOptions,
  type FrameSide,
  type FrameSidePlacement,
  type GlyphLibrary,
  type LinearLayout,
  type ModifierPreset,
  type PhraseToken,
  type PlacedGlyph,
  type RenderOptions,
} from '../model/types';

function inBounds(row: number, col: number, rows: number, cols: number): boolean {
  return row >= 0 && row < rows && col >= 0 && col < cols;
}

function filterCellMap(source: CellMap | undefined, rows: number, cols: number): CellMap {
  const out: CellMap = {};
  if (!source) {
    return out;
  }
  for (const [key, shape] of Object.entries(source)) {
    const parsed = parseCellKey(key);
    if (!parsed) {
      continue;
    }
    if (inBounds(parsed.row, parsed.col, rows, cols)) {
      out[cellKey(parsed.row, parsed.col)] = shape;
    }
  }
  return out;
}

function fillRowSpan(
  target: CellMap,
  row: number,
  startCol: number,
  endColInclusive: number,
  rows: number,
  cols: number,
): void {
  if (row < 0 || row >= rows) {
    return;
  }
  const lo = Math.max(0, startCol);
  const hi = Math.min(cols - 1, endColInclusive);
  for (let c = lo; c <= hi; c += 1) {
    target[cellKey(row, c)] = 'full';
  }
}

export function composeLetterTile(
  lib: GlyphLibrary,
  token: PhraseToken,
  options: RenderOptions,
): ComposedTile {
  const letter = lib.letters.find((l) => l.id === token.letterId);
  if (!letter) {
    throw new Error(`Unknown letterId "${token.letterId}"`);
  }

  const skeleton = lib.skeletons.find((s) => s.id === letter.skeletonId);
  if (!skeleton) {
    throw new Error(
      `Missing skeleton "${letter.skeletonId}" referenced by letter "${letter.id}"`,
    );
  }

  if (skeleton.variants.length === 0) {
    throw new Error(`Skeleton "${skeleton.id}" has no variants`);
  }

  const requestedVariantId = token.variantId ?? letter.defaultVariantId;
  const variant =
    (requestedVariantId !== undefined
      ? skeleton.variants.find((v) => v.id === requestedVariantId)
      : undefined) ?? skeleton.variants[0]!;

  const rows = skeleton.rows ?? lib.gridConfig.rows;
  const railRow = rows - lib.gridConfig.railRowOffsetFromBottom;
  const baseCols = variant.cols ?? skeleton.defaultCols ?? lib.gridConfig.defaultCols;

  const modifierByTokenKey = new Map<string, ModifierPreset>();
  for (const mod of lib.modifiers) {
    modifierByTokenKey.set(mod.tokenKey, mod);
  }

  const activeModifiers: ModifierPreset[] = [];

  for (const modKey of token.modifiers) {
    const mod = modifierByTokenKey.get(modKey);
    if (!mod) {
      throw new Error(`Unknown modifier ":${modKey}" on letter "${token.letterId}"`);
    }
    activeModifiers.push(mod);
  }

  if (
    options.showCaBase &&
    token.modifiers.length === 0 &&
    !token.finalMark &&
    skeleton.kind === 'consonant'
  ) {
    const caBaseMod = modifierByTokenKey.get('a');
    if (caBaseMod) {
      activeModifiers.push(caBaseMod);
    }
  }

  if (token.geminate !== undefined) {
    const gemMod = modifierByTokenKey.get(`^${token.geminate}`);
    if (gemMod) {
      activeModifiers.push(gemMod);
    }
  }

  if (token.finalMark) {
    const finalMod = modifierByTokenKey.get('#');
    if (finalMod) {
      activeModifiers.push(finalMod);
    }
  }

  const baseSkeletonLayer = filterCellMap(variant.cells, rows, baseCols);
  const baseHighlightsLayer = filterCellMap(variant.highlightCells, rows, baseCols);

  const baseDotsLayer: CellMap = {};
  if (!token.dropDot) {
    const dotOffset = letter.dotOffsetsByVariant?.[variant.id];
    const dRow = dotOffset?.dRow ?? 0;
    const dCol = dotOffset?.dCol ?? 0;
    for (const [key, shape] of Object.entries(letter.dots)) {
      const parsed = parseCellKey(key);
      if (!parsed) {
        continue;
      }
      const targetRow = parsed.row + dRow;
      const targetCol = parsed.col + dCol;
      if (inBounds(targetRow, targetCol, rows, baseCols)) {
        baseDotsLayer[cellKey(targetRow, targetCol)] = shape;
      }
    }
  }

  const useZonedPath =
    activeModifiers.some((mod) => hasZonedModifierData(mod));

  if (!useZonedPath) {
    let widthDelta = 0;
    for (const mod of activeModifiers) {
      widthDelta += mod.widthDelta ?? 0;
    }

    const cols = baseCols + widthDelta;

    const skeletonLayer = filterCellMap(variant.cells, rows, cols);
    const highlightsLayer = filterCellMap(variant.highlightCells, rows, cols);
    const dotsLayer: CellMap = {};
    if (!token.dropDot) {
      const dotOffset = letter.dotOffsetsByVariant?.[variant.id];
      const dRow = dotOffset?.dRow ?? 0;
      const dCol = dotOffset?.dCol ?? 0;
      for (const [key, shape] of Object.entries(letter.dots)) {
        const parsed = parseCellKey(key);
        if (!parsed) continue;
        const targetRow = parsed.row + dRow;
        const targetCol = parsed.col + dCol;
        if (inBounds(targetRow, targetCol, rows, cols)) {
          dotsLayer[cellKey(targetRow, targetCol)] = shape;
        }
      }
    }

    const modifiersLayer: CellMap = {};
    let cumulativeDelta = 0;
    for (const mod of activeModifiers) {
      for (const [key, shape] of Object.entries(mod.cells ?? {})) {
        const parsed = parseCellKey(key);
        if (!parsed) {
          continue;
        }
        const targetCol =
          parsed.col >= lib.gridConfig.defaultCols
            ? parsed.col + (baseCols - lib.gridConfig.defaultCols) + cumulativeDelta
            : parsed.col;
        if (inBounds(parsed.row, targetCol, rows, cols)) {
          modifiersLayer[cellKey(parsed.row, targetCol)] = shape;
        }
      }
      cumulativeDelta += mod.widthDelta ?? 0;
    }

    let railLayer: CellMap = {};
    if (options.railMode === 'hidden') {
      railLayer = {};
    } else if (options.railMode === 'overlay') {
      fillRowSpan(railLayer, railRow, 0, cols - 1, rows, cols);
    } else {
      if (variant.railCells === undefined) {
        fillRowSpan(railLayer, railRow, 0, cols - 1, rows, cols);
      } else {
        railLayer = filterCellMap(variant.railCells, rows, cols);
        if (widthDelta > 0) {
          fillRowSpan(railLayer, railRow, baseCols, cols - 1, rows, cols);
        }
      }
    }

    const tile: ComposedTile = {
      rows,
      cols,
      railRow,
      token: {
        ...token,
        modifiers: [...token.modifiers],
      },
      letter,
      skeleton,
      variant,
      layers: {
        rail: railLayer,
        skeleton: skeletonLayer,
        dots: dotsLayer,
        modifiers: modifiersLayer,
        highlights: highlightsLayer,
      },
    };

    return options.proportional ? trimTileProportionally(tile, options) : tile;
  }

  return applyZonedModifiersToBase({
    lib,
    rows,
    railRow,
    baseCols,
    hasBakedRail: variant.railCells !== undefined,
    baseRailLayer: filterCellMap(variant.railCells, rows, baseCols),
    baseSkeletonLayer,
    baseDotsLayer,
    baseHighlightsLayer,
    activeModifiers,
    token,
    letter,
    skeleton,
    variant,
    options,
  });
}

/**
 * Builds a specimen composition token and effective `showCaBase` flag for a
 * selected vowel/final key (`''` bare, `'a'` C-a base, `'#'` final, or vowel tokenKey).
 */
export function buildSpecimenToken(
  letterId: string,
  vowelModifier: string,
  variantId?: string,
): { token: PhraseToken; showCaBase: boolean } {
  if (vowelModifier === '') {
    return {
      token: { letterId, variantId, modifiers: [] },
      showCaBase: false,
    };
  }
  if (vowelModifier === '#') {
    return {
      token: { letterId, variantId, modifiers: [], finalMark: true },
      showCaBase: false,
    };
  }
  if (vowelModifier === 'a') {
    return {
      token: { letterId, variantId, modifiers: [] },
      showCaBase: true,
    };
  }
  return {
    token: { letterId, variantId, modifiers: [vowelModifier] },
    showCaBase: false,
  };
}

function applyZonedModifiersToBase(params: {
  lib: GlyphLibrary;
  rows: number;
  railRow: number;
  baseCols: number;
  hasBakedRail: boolean;
  baseRailLayer: CellMap;
  baseSkeletonLayer: CellMap;
  baseDotsLayer: CellMap;
  baseHighlightsLayer: CellMap;
  activeModifiers: ModifierPreset[];
  token: PhraseToken;
  letter: ComposedTile['letter'];
  skeleton: ComposedTile['skeleton'];
  variant: ComposedTile['variant'];
  options: RenderOptions;
}): ComposedTile {
  const {
    lib,
    rows,
    railRow,
    baseCols,
    hasBakedRail,
    baseRailLayer,
    baseSkeletonLayer,
    baseDotsLayer,
    baseHighlightsLayer,
    activeModifiers,
    token,
    letter,
    skeleton,
    variant,
    options,
  } = params;

  // Three-zone modifier composition (non-proportional per zone):
  // - left zone butts against left edge of skeleton (+ dots)
  // - middle zone centers on skeleton (+ dots), overwriting skeleton pixels
  // - right zone butts against right edge of skeleton (+ dots)
  let skelMinCol = Number.POSITIVE_INFINITY;
  let skelMaxCol = -1;
  for (const map of [baseSkeletonLayer, baseDotsLayer]) {
    for (const key of Object.keys(map)) {
      const parsed = parseCellKey(key);
      if (!parsed) continue;
      if (parsed.col < skelMinCol) skelMinCol = parsed.col;
      if (parsed.col > skelMaxCol) skelMaxCol = parsed.col;
    }
  }
  if (skelMaxCol < skelMinCol) {
    skelMinCol = 0;
    skelMaxCol = Math.max(0, baseCols - 1);
  }
  const skelWidth = skelMaxCol - skelMinCol + 1;

  let rawMinBound = options.proportional ? skelMinCol : 0;
  let rawMaxBound = options.proportional ? skelMaxCol : Math.max(0, baseCols - 1);

  let leftCursor = skelMinCol;
  let rightCursor = skelMaxCol + 1;

  const placedModCells: Array<{
    row: number;
    col: number;
    shape: CellShape;
    overwriteSkeleton: boolean;
  }> = [];

  for (const mod of activeModifiers) {
    if (hasZonedModifierData(mod)) {
      const leftCols = getModifierZoneRenderCols(mod, 'left');
      if (leftCols > 0 && mod.leftCells) {
        const leftStart = leftCursor - leftCols;
        for (const [key, shape] of Object.entries(mod.leftCells)) {
          const parsed = parseCellKey(key);
          if (!parsed || parsed.row < 0 || parsed.row >= rows) continue;
          placedModCells.push({
            row: parsed.row,
            col: leftStart + parsed.col,
            shape,
            overwriteSkeleton: false,
          });
        }
        rawMinBound = Math.min(rawMinBound, leftStart);
        leftCursor = leftStart;
      }

      const middleCols = getModifierZoneRenderCols(mod, 'middle');
      if (middleCols > 0 && mod.middleCells) {
        const middleStart = skelMinCol + Math.floor((skelWidth - middleCols) / 2);
        for (const [key, shape] of Object.entries(mod.middleCells)) {
          const parsed = parseCellKey(key);
          if (!parsed || parsed.row < 0 || parsed.row >= rows) continue;
          placedModCells.push({
            row: parsed.row,
            col: middleStart + parsed.col,
            shape,
            overwriteSkeleton: true,
          });
        }
        rawMinBound = Math.min(rawMinBound, middleStart);
        rawMaxBound = Math.max(rawMaxBound, middleStart + middleCols - 1);
      }

      const rightCols = getModifierZoneRenderCols(mod, 'right');
      if (rightCols > 0 && mod.rightCells) {
        const rightStart = rightCursor;
        for (const [key, shape] of Object.entries(mod.rightCells)) {
          const parsed = parseCellKey(key);
          if (!parsed || parsed.row < 0 || parsed.row >= rows) continue;
          placedModCells.push({
            row: parsed.row,
            col: rightStart + parsed.col,
            shape,
            overwriteSkeleton: false,
          });
        }
        rawMaxBound = Math.max(rawMaxBound, rightStart + rightCols - 1);
        rightCursor = rightStart + rightCols;
      }
    } else if (mod.cells) {
      for (const [key, shape] of Object.entries(mod.cells)) {
        const parsed = parseCellKey(key);
        if (!parsed || parsed.row < 0 || parsed.row >= rows) continue;
        const col =
          parsed.col >= lib.gridConfig.defaultCols
            ? rightCursor + (parsed.col - lib.gridConfig.defaultCols)
            : parsed.col;
        placedModCells.push({
          row: parsed.row,
          col,
          shape,
          overwriteSkeleton: false,
        });
        rawMinBound = Math.min(rawMinBound, col);
        rawMaxBound = Math.max(rawMaxBound, col);
      }
      rightCursor += mod.widthDelta ?? 0;
    }
  }

  const finalCols = Math.max(1, rawMaxBound - rawMinBound + 1);
  const dx = -rawMinBound;

  const skeletonLayer = shiftCellMapCols(baseSkeletonLayer, dx, rows, finalCols);
  const dotsLayer = shiftCellMapCols(baseDotsLayer, dx, rows, finalCols);
  const highlightsLayer = shiftCellMapCols(baseHighlightsLayer, dx, rows, finalCols);
  const modifiersLayer: CellMap = {};

  for (const item of placedModCells) {
    const targetCol = item.col + dx;
    if (!inBounds(item.row, targetCol, rows, finalCols)) {
      continue;
    }
    const targetKey = cellKey(item.row, targetCol);
    modifiersLayer[targetKey] = item.shape;
    if (item.overwriteSkeleton) {
      delete skeletonLayer[targetKey];
    }
  }

  let railLayer: CellMap = {};
  if (options.railMode === 'hidden') {
    railLayer = {};
  } else if (options.railMode === 'overlay' || !hasBakedRail) {
    fillRowSpan(railLayer, railRow, 0, finalCols - 1, rows, finalCols);
  } else {
    railLayer = shiftCellMapCols(baseRailLayer, dx, rows, finalCols);
    const skelSpanStart = Math.max(0, dx);
    const skelSpanEnd = Math.min(finalCols - 1, baseCols - 1 + dx);
    if (skelSpanStart > 0) {
      fillRowSpan(railLayer, railRow, 0, skelSpanStart - 1, rows, finalCols);
    }
    if (skelSpanEnd < finalCols - 1) {
      fillRowSpan(railLayer, railRow, skelSpanEnd + 1, finalCols - 1, rows, finalCols);
    }
  }

  return {
    rows,
    cols: finalCols,
    railRow,
    token: {
      ...token,
      modifiers: [...token.modifiers],
    },
    letter,
    skeleton,
    variant,
    layers: {
      rail: railLayer,
      skeleton: skeletonLayer,
      dots: dotsLayer,
      modifiers: modifiersLayer,
      highlights: highlightsLayer,
    },
  };
}

function shiftCellMapCols(
  source: CellMap,
  dx: number,
  rows: number,
  cols: number,
): CellMap {
  const out: CellMap = {};
  for (const [key, shape] of Object.entries(source)) {
    const parsed = parseCellKey(key);
    if (!parsed) {
      continue;
    }
    const targetCol = parsed.col + dx;
    if (inBounds(parsed.row, targetCol, rows, cols)) {
      out[cellKey(parsed.row, targetCol)] = shape;
    }
  }
  return out;
}

export function trimTileProportionally(
  tile: ComposedTile,
  options: RenderOptions,
): ComposedTile {
  let minCol = Number.POSITIVE_INFINITY;
  let maxCol = -1;

  for (const map of [tile.layers.skeleton, tile.layers.dots, tile.layers.modifiers]) {
    for (const key of Object.keys(map)) {
      const parsed = parseCellKey(key);
      if (!parsed) continue;
      if (parsed.col < minCol) minCol = parsed.col;
      if (parsed.col > maxCol) maxCol = parsed.col;
    }
  }

  if (maxCol < minCol) {
    minCol = 0;
    maxCol = 0;
  }

  const trimmedCols = Math.max(1, maxCol - minCol + 1);
  const dx = -minCol;

  let railLayer: CellMap = {};
  if (options.railMode === 'hidden') {
    railLayer = {};
  } else if (options.railMode === 'overlay' || tile.variant.railCells === undefined) {
    fillRowSpan(railLayer, tile.railRow, 0, trimmedCols - 1, tile.rows, trimmedCols);
  } else {
    railLayer = shiftCellMapCols(tile.layers.rail, dx, tile.rows, trimmedCols);
  }

  return {
    ...tile,
    cols: trimmedCols,
    layers: {
      rail: railLayer,
      skeleton: shiftCellMapCols(tile.layers.skeleton, dx, tile.rows, trimmedCols),
      dots: shiftCellMapCols(tile.layers.dots, dx, tile.rows, trimmedCols),
      modifiers: shiftCellMapCols(tile.layers.modifiers, dx, tile.rows, trimmedCols),
      highlights: shiftCellMapCols(tile.layers.highlights, dx, tile.rows, trimmedCols),
    },
  };
}

export interface ModifierZonePreviewLayout {
  rows: number;
  cols: number;
  railRow: number;
  placeholderStartCol: number;
  placeholderCols: number;
  cells: CellMap;
}

export function composeModifierZonePreview(
  lib: GlyphLibrary,
  mod: ModifierPreset,
): ModifierZonePreviewLayout {
  const rows = lib.gridConfig.rows;
  const railRow = rows - lib.gridConfig.railRowOffsetFromBottom;

  if (!hasZonedModifierData(mod)) {
    const cols = lib.gridConfig.defaultCols + (mod.widthDelta ?? 0);
    return {
      rows,
      cols,
      railRow,
      placeholderStartCol: 2,
      placeholderCols: Math.max(1, lib.gridConfig.defaultCols - 4),
      cells: filterCellMap(mod.cells, rows, cols),
    };
  }

  const placeholderCols = 5;
  const leftCols = getModifierZoneRenderCols(mod, 'left');
  const middleCols = getModifierZoneRenderCols(mod, 'middle');
  const rightCols = getModifierZoneRenderCols(mod, 'right');

  let rawMin = 0;
  let rawMax = placeholderCols - 1;
  const rawCells: Array<{ row: number; col: number; shape: CellShape }> = [];

  if (leftCols > 0 && mod.leftCells) {
    const leftStart = -leftCols;
    rawMin = Math.min(rawMin, leftStart);
    for (const [k, shape] of Object.entries(mod.leftCells)) {
      const p = parseCellKey(k);
      if (!p || p.row < 0 || p.row >= rows) continue;
      rawCells.push({ row: p.row, col: leftStart + p.col, shape });
    }
  }

  if (middleCols > 0 && mod.middleCells) {
    const middleStart = Math.floor((placeholderCols - middleCols) / 2);
    rawMin = Math.min(rawMin, middleStart);
    rawMax = Math.max(rawMax, middleStart + middleCols - 1);
    for (const [k, shape] of Object.entries(mod.middleCells)) {
      const p = parseCellKey(k);
      if (!p || p.row < 0 || p.row >= rows) continue;
      rawCells.push({ row: p.row, col: middleStart + p.col, shape });
    }
  }

  if (rightCols > 0 && mod.rightCells) {
    const rightStart = placeholderCols;
    rawMax = Math.max(rawMax, rightStart + rightCols - 1);
    for (const [k, shape] of Object.entries(mod.rightCells)) {
      const p = parseCellKey(k);
      if (!p || p.row < 0 || p.row >= rows) continue;
      rawCells.push({ row: p.row, col: rightStart + p.col, shape });
    }
  }

  const cols = Math.max(1, rawMax - rawMin + 1);
  const dx = -rawMin;
  const cells: CellMap = {};
  for (const item of rawCells) {
    const targetCol = item.col + dx;
    if (inBounds(item.row, targetCol, rows, cols)) {
      cells[cellKey(item.row, targetCol)] = item.shape;
    }
  }

  return {
    rows,
    cols,
    railRow,
    placeholderStartCol: dx,
    placeholderCols,
    cells,
  };
}

export function composeCluster(
  lib: GlyphLibrary,
  cluster: ClusterUnit,
  options: RenderOptions,
): LinearLayout {
  return composeLinearPhrase(lib, [cluster], options);
}

function shiftCellMapRows(
  source: CellMap,
  dy: number,
  rows: number,
  cols: number,
): CellMap {
  const out: CellMap = {};
  for (const [key, shape] of Object.entries(source)) {
    const parsed = parseCellKey(key);
    if (!parsed) {
      continue;
    }
    const targetRow = parsed.row + dy;
    if (inBounds(targetRow, parsed.col, rows, cols)) {
      out[cellKey(targetRow, parsed.col)] = shape;
    }
  }
  return out;
}

function alignTileToLayoutRows(
  tile: ComposedTile,
  targetRows: number,
  targetRailRow: number,
): ComposedTile {
  if (tile.rows === targetRows && tile.railRow === targetRailRow) {
    return tile;
  }
  const dy = targetRailRow - tile.railRow;
  return {
    ...tile,
    rows: targetRows,
    railRow: targetRailRow,
    layers: {
      rail: shiftCellMapRows(tile.layers.rail, dy, targetRows, tile.cols),
      skeleton: shiftCellMapRows(tile.layers.skeleton, dy, targetRows, tile.cols),
      dots: shiftCellMapRows(tile.layers.dots, dy, targetRows, tile.cols),
      modifiers: shiftCellMapRows(tile.layers.modifiers, dy, targetRows, tile.cols),
      highlights: shiftCellMapRows(tile.layers.highlights, dy, targetRows, tile.cols),
    },
  };
}

export function composeConjunctTile(
  lib: GlyphLibrary,
  tokens: PhraseToken[],
  options: RenderOptions,
): ComposedTile {
  if (tokens.length === 0) {
    throw new Error('Cannot compose an empty conjunct cluster');
  }
  if (tokens.length === 1) {
    return composeLetterTile(lib, tokens[0]!, options);
  }

  const vowelKeys = new Set(
    lib.modifiers.filter((m) => m.category === 'vowel').map((m) => m.tokenKey),
  );
  const modifierByTokenKey = new Map<string, ModifierPreset>();
  for (const mod of lib.modifiers) {
    modifierByTokenKey.set(mod.tokenKey, mod);
  }

  // Compose each consonant skeleton tightly (proportional: true) so they abut at 0 gap
  const rawBareTiles = tokens.map((tok) =>
    composeLetterTile(
      lib,
      {
        letterId: tok.letterId,
        variantId: tok.variantId,
        dropDot: tok.dropDot,
        modifiers: [],
      },
      { ...options, showCaBase: false, proportional: true },
    ),
  );

  const rows = Math.max(lib.gridConfig.rows, ...rawBareTiles.map((t) => t.rows));
  const railRow = rows - lib.gridConfig.railRowOffsetFromBottom;
  const alignedBare = rawBareTiles.map((t) => alignTileToLayoutRows(t, rows, railRow));

  const combinedSkeleton: CellMap = {};
  const combinedDots: CellMap = {};
  const combinedHighlights: CellMap = {};
  const combinedRail: CellMap = {};
  let hasBakedRail = false;
  let cursorCol = 0;

  for (const part of alignedBare) {
    if (part.variant.railCells !== undefined) {
      hasBakedRail = true;
    }
    for (const [k, shape] of Object.entries(part.layers.skeleton)) {
      const p = parseCellKey(k);
      if (p) combinedSkeleton[cellKey(p.row, cursorCol + p.col)] = shape;
    }
    for (const [k, shape] of Object.entries(part.layers.dots)) {
      const p = parseCellKey(k);
      if (p) combinedDots[cellKey(p.row, cursorCol + p.col)] = shape;
    }
    for (const [k, shape] of Object.entries(part.layers.highlights)) {
      const p = parseCellKey(k);
      if (p) combinedHighlights[cellKey(p.row, cursorCol + p.col)] = shape;
    }
    for (const [k, shape] of Object.entries(part.layers.rail)) {
      const p = parseCellKey(k);
      if (p) combinedRail[cellKey(p.row, cursorCol + p.col)] = shape;
    }
    cursorCol += part.cols;
  }

  const combinedCols = Math.max(1, cursorCol);
  const lastIdx = tokens.length - 1;
  const lastToken = tokens[lastIdx]!;
  const lastTile = alignedBare[lastIdx]!;

  // Collect modifiers so vowels apply to the combined conjunct block (last token's vowel)
  const activeModifiers: ModifierPreset[] = [];
  let hasGeminate = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!;
    if (tok.geminate === 3) {
      hasGeminate = true;
    }
    const mods = i < lastIdx ? tok.modifiers.filter((m) => !vowelKeys.has(m)) : tok.modifiers;
    for (const modKey of mods) {
      const mod = modifierByTokenKey.get(modKey);
      if (!mod) {
        throw new Error(`Unknown modifier ":${modKey}" on letter "${tok.letterId}"`);
      }
      activeModifiers.push(mod);
    }
  }

  if (
    options.showCaBase &&
    lastToken.modifiers.length === 0 &&
    lastTile.skeleton.kind === 'consonant'
  ) {
    const caBaseMod = modifierByTokenKey.get('a');
    if (caBaseMod) {
      activeModifiers.push(caBaseMod);
    }
  }

  if (hasGeminate) {
    const gemMod = modifierByTokenKey.get('^3');
    if (gemMod) {
      activeModifiers.push(gemMod);
    }
  }

  if (lastToken.finalMark) {
    const finalMod = modifierByTokenKey.get('#');
    if (finalMod) {
      activeModifiers.push(finalMod);
    }
  }

  const usesZones = activeModifiers.some((mod) => hasZonedModifierData(mod));
  if (!usesZones && activeModifiers.length === 0) {
    return {
      rows,
      cols: combinedCols,
      railRow,
      token: {
        ...lastToken,
        modifiers: [...lastToken.modifiers],
      },
      letter: lastTile.letter,
      skeleton: lastTile.skeleton,
      variant: lastTile.variant,
      layers: {
        rail: combinedRail,
        skeleton: combinedSkeleton,
        dots: combinedDots,
        modifiers: {},
        highlights: combinedHighlights,
      },
    };
  }

  return applyZonedModifiersToBase({
    lib,
    rows,
    railRow,
    baseCols: combinedCols,
    hasBakedRail,
    baseRailLayer: combinedRail,
    baseSkeletonLayer: combinedSkeleton,
    baseDotsLayer: combinedDots,
    baseHighlightsLayer: combinedHighlights,
    activeModifiers,
    token: {
      ...lastToken,
      geminate: hasGeminate ? 3 : undefined,
      modifiers: [...lastToken.modifiers],
    },
    letter: lastTile.letter,
    skeleton: lastTile.skeleton,
    variant: lastTile.variant,
    options,
  });
}

export function composeLinearPhrase(
  lib: GlyphLibrary,
  clusters: ClusterUnit[],
  options: RenderOptions,
): LinearLayout {
  const gap = Math.max(0, Math.min(2, Math.round(options.interGlyphGap)));

  const rawPlaced: PlacedGlyph[] = [];
  const gapSpans: Array<{ startCol: number; count: number }> = [];

  let xCol = 0;
  let placedClusterCount = 0;

  for (let clusterIndex = 0; clusterIndex < clusters.length; clusterIndex += 1) {
    const cluster = clusters[clusterIndex]!;
    if (cluster.tokens.length === 0) {
      continue;
    }

    if (placedClusterCount > 0 && gap > 0) {
      gapSpans.push({ startCol: xCol, count: gap });
      xCol += gap;
    }

    const tile =
      cluster.tokens.length === 1
        ? composeLetterTile(lib, cluster.tokens[0]!, options)
        : composeConjunctTile(lib, cluster.tokens, options);
    rawPlaced.push({
      tile,
      xCol,
      clusterIndex,
      tokenIndexInCluster: 0,
    });
    xCol += tile.cols;

    placedClusterCount += 1;
  }

  const rows =
    rawPlaced.length === 0
      ? lib.gridConfig.rows
      : Math.max(lib.gridConfig.rows, ...rawPlaced.map((p) => p.tile.rows));
  const railRow = rows - lib.gridConfig.railRowOffsetFromBottom;

  const placed: PlacedGlyph[] = rawPlaced.map((entry) => ({
    ...entry,
    tile: alignTileToLayoutRows(entry.tile, rows, railRow),
  }));

  const railBridges: CellMap = {};
  if (options.railMode !== 'hidden' && railRow >= 0 && railRow < rows) {
    for (const span of gapSpans) {
      for (let g = 0; g < span.count; g += 1) {
        railBridges[cellKey(railRow, span.startCol + g)] = 'full';
      }
    }
  }

  return {
    rows,
    totalCols: xCol,
    railRow,
    placed,
    railBridges,
  };
}

function buildCornerCells(
  corner: CornerId,
  n: number,
  rIn: number,
  rOut: number,
  bottomUpright: boolean,
  railHidden: boolean,
): CellMap {
  const cells: CellMap = {};
  if (railHidden) {
    return cells;
  }

  const addFull = (r: number, c: number): void => {
    if (inBounds(r, c, n, n)) {
      cells[cellKey(r, c)] = 'full';
    }
  };

  if (corner === 'tl') {
    for (let r = rIn; r <= n - 1; r += 1) {
      addFull(r, rIn);
    }
    for (let c = rIn; c <= n - 1; c += 1) {
      addFull(rIn, c);
    }
    return cells;
  }

  if (corner === 'tr') {
    for (let c = 0; c <= rOut; c += 1) {
      addFull(rIn, c);
    }
    for (let r = rIn; r <= n - 1; r += 1) {
      addFull(r, rOut);
    }
    return cells;
  }

  if (corner === 'br') {
    const brRow = bottomUpright ? rIn : rOut;
    for (let r = 0; r <= brRow; r += 1) {
      addFull(r, rOut);
    }
    for (let c = 0; c <= rOut; c += 1) {
      addFull(brRow, c);
    }
    return cells;
  }

  // 'bl'
  const blRow = bottomUpright ? rIn : rOut;
  for (let c = rIn; c <= n - 1; c += 1) {
    addFull(blRow, c);
  }
  for (let r = 0; r <= blRow; r += 1) {
    addFull(r, rIn);
  }
  return cells;
}

export function composeFrameLayout(
  lib: GlyphLibrary,
  clusters: ClusterUnit[],
  frameOpts: FrameOptions,
): FrameLayout {
  const horizontalRepeats = Math.max(1, Math.floor(frameOpts.horizontalRepeats));
  const verticalRepeats = Math.max(1, Math.floor(frameOpts.verticalRepeats));

  const hClusters: ClusterUnit[] = [];
  for (let i = 0; i < horizontalRepeats; i += 1) {
    hClusters.push(...clusters);
  }

  const vClusters: ClusterUnit[] = [];
  for (let i = 0; i < verticalRepeats; i += 1) {
    vClusters.push(...clusters);
  }

  const topLayout = composeLinearPhrase(lib, hClusters, frameOpts.renderOptions);
  const bottomLayout = composeLinearPhrase(lib, hClusters, frameOpts.renderOptions);
  const rightLayout = composeLinearPhrase(lib, vClusters, frameOpts.renderOptions);
  const leftLayout = composeLinearPhrase(lib, vClusters, frameOpts.renderOptions);

  const n = lib.gridConfig.rows;
  const h = topLayout.totalCols;
  const v = rightLayout.totalCols;

  const totalWidthCols = 2 * n + h;
  const totalHeightRows = 2 * n + v;

  const sides: Record<FrameSide, FrameSidePlacement> = {
    top: {
      side: 'top',
      x: n,
      y: 0,
      width: h,
      height: n,
      rotationDeg: 0,
      layout: topLayout,
    },
    right: {
      side: 'right',
      x: n + h,
      y: n,
      width: n,
      height: v,
      rotationDeg: 90,
      layout: rightLayout,
    },
    bottom: {
      side: 'bottom',
      x: n,
      y: n + v,
      width: h,
      height: n,
      rotationDeg: frameOpts.bottomUpright ? 0 : 180,
      layout: bottomLayout,
    },
    left: {
      side: 'left',
      x: 0,
      y: n,
      width: n,
      height: v,
      rotationDeg: 270,
      layout: leftLayout,
    },
  };

  const rIn = n - lib.gridConfig.railRowOffsetFromBottom;
  const rOut = n - 1 - rIn;
  const railHidden = frameOpts.renderOptions.railMode === 'hidden';

  const corners: Record<CornerId, CornerStub> = {
    tl: {
      corner: 'tl',
      x: 0,
      y: 0,
      size: n,
      railEntrySide: 'left',
      railExitSide: 'top',
      cells: buildCornerCells('tl', n, rIn, rOut, frameOpts.bottomUpright, railHidden),
    },
    tr: {
      corner: 'tr',
      x: n + h,
      y: 0,
      size: n,
      railEntrySide: 'top',
      railExitSide: 'right',
      cells: buildCornerCells('tr', n, rIn, rOut, frameOpts.bottomUpright, railHidden),
    },
    br: {
      corner: 'br',
      x: n + h,
      y: n + v,
      size: n,
      railEntrySide: 'right',
      railExitSide: 'bottom',
      cells: buildCornerCells('br', n, rIn, rOut, frameOpts.bottomUpright, railHidden),
    },
    bl: {
      corner: 'bl',
      x: 0,
      y: n + v,
      size: n,
      railEntrySide: 'bottom',
      railExitSide: 'left',
      cells: buildCornerCells('bl', n, rIn, rOut, frameOpts.bottomUpright, railHidden),
    },
  };

  return {
    rows: n,
    totalWidthCols,
    totalHeightRows,
    horizontalRepeats,
    verticalRepeats,
    bottomUpright: frameOpts.bottomUpright,
    sides,
    corners,
    centerPanel: {
      x: n,
      y: n,
      width: h,
      height: v,
      title: frameOpts.centerTitle ?? 'DUNE: PART 3',
      subtitle: frameOpts.centerSubtitle ?? 'Chakobsa War Chant Panel',
    },
  };
}
