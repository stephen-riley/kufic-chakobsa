import {
  cellKey,
  parseCellKey,
  type CellMap,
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

  if (options.showCaBase && token.modifiers.length === 0 && skeleton.kind === 'consonant') {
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
      if (!parsed) {
        continue;
      }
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
    for (const [key, shape] of Object.entries(mod.cells)) {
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
    // 'baked'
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

  const vowelKeys = new Set(
    lib.modifiers.filter((m) => m.category === 'vowel').map((m) => m.tokenKey),
  );

  for (let clusterIndex = 0; clusterIndex < clusters.length; clusterIndex += 1) {
    const cluster = clusters[clusterIndex]!;
    if (cluster.tokens.length === 0) {
      continue;
    }

    if (placedClusterCount > 0 && gap > 0) {
      gapSpans.push({ startCol: xCol, count: gap });
      xCol += gap;
    }

    const lastIdx = cluster.tokens.length - 1;
    for (let tokenIndex = 0; tokenIndex < cluster.tokens.length; tokenIndex += 1) {
      const rawToken = cluster.tokens[tokenIndex]!;
      // In a conjunct cluster, vowel modifiers apply only to the last consonant letter
      const effectiveToken: PhraseToken =
        tokenIndex < lastIdx
          ? {
              ...rawToken,
              modifiers: rawToken.modifiers.filter((m) => !vowelKeys.has(m)),
            }
          : rawToken;
      const tile = composeLetterTile(lib, effectiveToken, options);
      rawPlaced.push({
        tile,
        xCol,
        clusterIndex,
        tokenIndexInCluster: tokenIndex,
      });
      xCol += tile.cols;
    }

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
