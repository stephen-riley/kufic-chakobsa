import { buildSpecimenToken, composeLetterTile } from '../engine/composer';
import { getLettersForSkeleton } from '../model/skeletonSets';
import {
  parseCellKey,
  type CellMap,
  type CellShape,
  type ComposedTile,
  type FrameLayout,
  type GlyphLibrary,
  type LinearLayout,
  type RenderOptions,
  type SpecimenFilter,
} from '../model/types';

function fmt(value: number): string {
  const rounded = Math.round(value * 10000) / 10000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderCellShape(
  shape: CellShape,
  x: number,
  y: number,
  s: number,
  fill: string,
  scale = 1,
  extraAttrs = '',
): string {
  const attrSuffix = extraAttrs.length > 0 ? ` ${extraAttrs}` : '';

  if (shape === 'full') {
    if (scale === 1) {
      return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(s)}" height="${fmt(s)}" fill="${fill}"${attrSuffix} />`;
    }
    const offset = ((1 - scale) / 2) * s;
    const size = scale * s;
    return `<rect x="${fmt(x + offset)}" y="${fmt(y + offset)}" width="${fmt(size)}" height="${fmt(size)}" fill="${fill}"${attrSuffix} />`;
  }

  let pts: Array<[number, number]>;
  if (shape === 'tl') {
    pts = [
      [x, y],
      [x + s, y],
      [x, y + s],
    ];
  } else if (shape === 'tr') {
    pts = [
      [x, y],
      [x + s, y],
      [x + s, y + s],
    ];
  } else if (shape === 'br') {
    pts = [
      [x + s, y],
      [x + s, y + s],
      [x, y + s],
    ];
  } else {
    // 'bl'
    pts = [
      [x, y],
      [x, y + s],
      [x + s, y + s],
    ];
  }

  if (scale !== 1) {
    const cx = x + 0.5 * s;
    const cy = y + 0.5 * s;
    pts = pts.map(([vx, vy]) => [
      cx + scale * (vx - cx),
      cy + scale * (vy - cy),
    ]);
  }

  const pointsAttr = pts.map(([vx, vy]) => `${fmt(vx)},${fmt(vy)}`).join(' ');
  return `<polygon points="${pointsAttr}" fill="${fill}"${attrSuffix} />`;
}

function renderCellMapShapes(
  map: CellMap,
  s: number,
  offsetX: number,
  offsetY: number,
  fill: string,
  scale = 1,
  extraAttrs = '',
): string[] {
  const shapes: string[] = [];
  for (const [key, shape] of Object.entries(map)) {
    const parsed = parseCellKey(key);
    if (!parsed) {
      continue;
    }
    const x = offsetX + parsed.col * s;
    const y = offsetY + parsed.row * s;
    shapes.push(renderCellShape(shape, x, y, s, fill, scale, extraAttrs));
  }
  return shapes;
}

function renderGridGuides(
  rows: number,
  cols: number,
  railRow: number,
  s: number,
  offsetX: number,
  offsetY: number,
  tickLaneCols: number[] = [0],
  darkMode = false,
): string {
  if (rows <= 0 || cols <= 0) {
    return '<g data-layer="guides"></g>';
  }

  const width = cols * s;
  const height = rows * s;
  const parts: string[] = [];
  const accentFill = darkMode ? '#60a5fa' : '#0d47a1';
  const subFill = darkMode ? '#94a3b8' : '#64748b';
  const lineStroke = darkMode ? '#2b3648' : '#d0d7de';

  for (const tickCol of tickLaneCols) {
    if (tickCol >= 0 && tickCol < cols) {
      parts.push(
        `<rect x="${fmt(offsetX + tickCol * s)}" y="${fmt(offsetY)}" width="${fmt(s)}" height="${fmt(height)}" fill="${accentFill}" fill-opacity="${darkMode ? '0.09' : '0.06'}" />`,
      );
    }
  }

  if (railRow >= 0 && railRow < rows) {
    parts.push(
      `<rect x="${fmt(offsetX)}" y="${fmt(offsetY + railRow * s)}" width="${fmt(width)}" height="${fmt(s)}" fill="${accentFill}" fill-opacity="${darkMode ? '0.12' : '0.08'}" />`,
    );
  }

  const subStartRow = railRow >= 0 ? railRow + 1 : rows - 1;
  if (subStartRow >= 0 && subStartRow < rows) {
    parts.push(
      `<rect x="${fmt(offsetX)}" y="${fmt(offsetY + subStartRow * s)}" width="${fmt(width)}" height="${fmt((rows - subStartRow) * s)}" fill="${subFill}" fill-opacity="${darkMode ? '0.12' : '0.08'}" />`,
    );
  }

  for (let c = 0; c <= cols; c += 1) {
    const gx = offsetX + c * s;
    parts.push(
      `<line x1="${fmt(gx)}" y1="${fmt(offsetY)}" x2="${fmt(gx)}" y2="${fmt(offsetY + height)}" stroke="${lineStroke}" stroke-width="1" />`,
    );
  }

  for (let r = 0; r <= rows; r += 1) {
    const gy = offsetY + r * s;
    parts.push(
      `<line x1="${fmt(offsetX)}" y1="${fmt(gy)}" x2="${fmt(offsetX + width)}" y2="${fmt(gy)}" stroke="${lineStroke}" stroke-width="1" />`,
    );
  }

  return `<g data-layer="guides">${parts.join('')}</g>`;
}

interface LayerColors {
  rail: string;
  skeleton: string;
  dots: string;
  modifiers: string;
  highlights: string;
}

function getLayerColors(options: RenderOptions): LayerColors {
  if (options.monochromeClean) {
    return {
      rail: '#000000',
      skeleton: '#000000',
      dots: '#000000',
      modifiers: '#000000',
      highlights: '#000000',
    };
  }
  if (options.darkMode) {
    const ink = '#f1f5f9';
    return {
      rail: options.railSameColor
        ? ink
        : options.railMode === 'baked'
          ? '#94a3b8'
          : '#64748b',
      skeleton: ink,
      dots: ink,
      modifiers: '#60a5fa',
      highlights: '#f87171',
    };
  }
  return {
    rail: options.railSameColor
      ? '#000000'
      : options.railMode === 'baked'
        ? '#334155'
        : '#78909c',
    skeleton: '#000000',
    dots: '#000000',
    modifiers: '#0d47a1',
    highlights: '#c62828',
  };
}

function renderDotsLayer(
  map: CellMap,
  s: number,
  offsetX: number,
  offsetY: number,
  fill: string,
  dotMode: RenderOptions['dotMode'],
): string[] {
  if (dotMode === 'hidden') {
    return [];
  }
  const scale = dotMode === 'minimized' ? 0.4 : 1;
  return renderCellMapShapes(map, s, offsetX, offsetY, fill, scale);
}

export function renderTileInnerGroups(
  tile: ComposedTile,
  options: RenderOptions,
  offsetX = 0,
  offsetY = 0,
): string {
  const s = options.cellSize ?? 24;
  const clean = options.monochromeClean === true;
  const colors = getLayerColors(options);

  const groups: string[] = [];

  if (!clean && options.showGuides) {
    groups.push(
      renderGridGuides(
        tile.rows,
        tile.cols,
        tile.railRow,
        s,
        offsetX,
        offsetY,
        options.proportional ? [] : [0],
        Boolean(options.darkMode),
      ),
    );
  }

  const railShapes = renderCellMapShapes(tile.layers.rail, s, offsetX, offsetY, colors.rail);
  groups.push(`<g data-layer="rail">${railShapes.join('')}</g>`);

  const skeletonShapes = renderCellMapShapes(
    tile.layers.skeleton,
    s,
    offsetX,
    offsetY,
    colors.skeleton,
  );
  groups.push(`<g data-layer="skeleton">${skeletonShapes.join('')}</g>`);

  const dotShapes = renderDotsLayer(
    tile.layers.dots,
    s,
    offsetX,
    offsetY,
    colors.dots,
    options.dotMode,
  );
  groups.push(`<g data-layer="dots">${dotShapes.join('')}</g>`);

  const modifierShapes = renderCellMapShapes(
    tile.layers.modifiers,
    s,
    offsetX,
    offsetY,
    colors.modifiers,
  );
  groups.push(`<g data-layer="modifiers">${modifierShapes.join('')}</g>`);

  if (!clean && options.showHighlights !== false) {
    const highlightShapes = renderCellMapShapes(
      tile.layers.highlights,
      s,
      offsetX,
      offsetY,
      colors.highlights,
      1,
      'fill-opacity="0.35"',
    );
    groups.push(`<g data-layer="highlights">${highlightShapes.join('')}</g>`);
  }

  return groups.join('');
}

export function renderTileSvg(tile: ComposedTile, options: RenderOptions): string {
  const s = options.cellSize ?? 24;
  const width = tile.cols * s;
  const height = tile.rows * s;
  const body = renderTileInnerGroups(tile, options, 0, 0);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}">${body}</svg>`;
}

function renderLinearInnerGroups(layout: LinearLayout, options: RenderOptions): string {
  const s = options.cellSize ?? 24;
  const clean = options.monochromeClean === true;
  const colors = getLayerColors(options);

  const groups: string[] = [];

  if (!clean && options.showGuides) {
    const tickCols = options.proportional ? [] : layout.placed.map((p) => p.xCol);
    groups.push(
      renderGridGuides(
        layout.rows,
        layout.totalCols,
        layout.railRow,
        s,
        0,
        0,
        tickCols,
        Boolean(options.darkMode),
      ),
    );
  }

  const railShapes: string[] = [];
  const skeletonShapes: string[] = [];
  const dotShapes: string[] = [];
  const modifierShapes: string[] = [];
  const highlightShapes: string[] = [];

  for (const placed of layout.placed) {
    const ox = placed.xCol * s;
    railShapes.push(...renderCellMapShapes(placed.tile.layers.rail, s, ox, 0, colors.rail));
    skeletonShapes.push(
      ...renderCellMapShapes(placed.tile.layers.skeleton, s, ox, 0, colors.skeleton),
    );
    dotShapes.push(
      ...renderDotsLayer(placed.tile.layers.dots, s, ox, 0, colors.dots, options.dotMode),
    );
    modifierShapes.push(
      ...renderCellMapShapes(placed.tile.layers.modifiers, s, ox, 0, colors.modifiers),
    );
    if (!clean && options.showHighlights !== false) {
      highlightShapes.push(
        ...renderCellMapShapes(
          placed.tile.layers.highlights,
          s,
          ox,
          0,
          colors.highlights,
          1,
          'fill-opacity="0.35"',
        ),
      );
    }
  }

  railShapes.push(...renderCellMapShapes(layout.railBridges, s, 0, 0, colors.rail));

  groups.push(`<g data-layer="rail">${railShapes.join('')}</g>`);
  groups.push(`<g data-layer="skeleton">${skeletonShapes.join('')}</g>`);
  groups.push(`<g data-layer="dots">${dotShapes.join('')}</g>`);
  groups.push(`<g data-layer="modifiers">${modifierShapes.join('')}</g>`);

  if (!clean && options.showHighlights !== false) {
    groups.push(`<g data-layer="highlights">${highlightShapes.join('')}</g>`);
  }

  return groups.join('');
}

export function renderLinearSvg(layout: LinearLayout, options: RenderOptions): string {
  const s = options.cellSize ?? 24;
  const width = layout.totalCols * s;
  const height = layout.rows * s;
  const body = renderLinearInnerGroups(layout, options);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}">${body}</svg>`;
}

export function renderFrameSvg(frame: FrameLayout, options: RenderOptions): string {
  const s = options.cellSize ?? 24;
  const clean = options.monochromeClean === true;
  const colors = getLayerColors(options);
  const width = frame.totalWidthCols * s;
  const height = frame.totalHeightRows * s;

  const parts: string[] = [];

  const sideOrder: Array<'top' | 'right' | 'bottom' | 'left'> = [
    'top',
    'right',
    'bottom',
    'left',
  ];

  for (const sideKey of sideOrder) {
    const side = frame.sides[sideKey];
    const px = side.x * s;
    const py = side.y * s;
    const pw = side.width * s;
    const ph = side.height * s;

    let transform: string;
    if (side.rotationDeg === 0) {
      transform = `translate(${fmt(px)}, ${fmt(py)})`;
    } else if (side.rotationDeg === 90) {
      transform = `translate(${fmt(px + pw)}, ${fmt(py)}) rotate(90)`;
    } else if (side.rotationDeg === 180) {
      transform = `translate(${fmt(px + pw)}, ${fmt(py + ph)}) rotate(180)`;
    } else {
      transform = `translate(${fmt(px)}, ${fmt(py + ph)}) rotate(270)`;
    }

    const inner = renderLinearInnerGroups(side.layout, options);
    parts.push(`<g data-frame-side="${side.side}" transform="${transform}">${inner}</g>`);
  }

  const cornerOrder: Array<'tl' | 'tr' | 'br' | 'bl'> = ['tl', 'tr', 'br', 'bl'];
  for (const cornerKey of cornerOrder) {
    const corner = frame.corners[cornerKey];
    const cx = corner.x * s;
    const cy = corner.y * s;
    const cornerParts: string[] = [];

    if (!clean && options.showGuides) {
      cornerParts.push(
        renderGridGuides(corner.size, corner.size, -1, s, 0, 0, [], Boolean(options.darkMode)),
      );
    }

    const railShapes = renderCellMapShapes(corner.cells, s, 0, 0, colors.rail);
    cornerParts.push(`<g data-layer="rail">${railShapes.join('')}</g>`);

    parts.push(
      `<g data-frame-corner="${corner.corner}" transform="translate(${fmt(cx)}, ${fmt(cy)})">${cornerParts.join('')}</g>`,
    );
  }

  if (!clean) {
    const cp = frame.centerPanel;
    const cpx = cp.x * s;
    const cpy = cp.y * s;
    const cpw = cp.width * s;
    const cph = cp.height * s;
    const midX = cpx + cpw / 2;
    const midY = cpy + cph / 2;
    const titleSize = Math.max(12, Math.min(28, Math.round(Math.min(cpw, cph) * 0.08)));
    const subtitleSize = Math.max(10, Math.round(titleSize * 0.65));
    const dark = Boolean(options.darkMode);

    parts.push(
      `<g data-layer="centerpiece">` +
        `<rect x="${fmt(cpx)}" y="${fmt(cpy)}" width="${fmt(cpw)}" height="${fmt(cph)}" fill="${dark ? '#131c2b' : '#f8f9fa'}" stroke="${dark ? '#253349' : '#e2e6ea'}" stroke-width="1" />` +
        `<text x="${fmt(midX)}" y="${fmt(midY - subtitleSize * 0.4)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fmt(titleSize)}" font-weight="700" fill="${dark ? '#60a5fa' : '#0d47a1'}">${escapeXml(cp.title)}</text>` +
        `<text x="${fmt(midX)}" y="${fmt(midY + titleSize * 0.9)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fmt(subtitleSize)}" fill="${dark ? '#8fa3bd' : '#475569'}">${escapeXml(cp.subtitle)}</text>` +
        `</g>`,
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}" height="${fmt(height)}" viewBox="0 0 ${fmt(width)} ${fmt(height)}">${parts.join('')}</svg>`;
}

interface SpecimenItem {
  title: string;
  subtitle: string;
  flagged: boolean;
  tile: ComposedTile;
}

function composeSpecimenItemTile(
  lib: GlyphLibrary,
  letterId: string,
  baseLabel: string,
  label: string,
  options: RenderOptions,
  vowelModifier: string | undefined,
  variantId?: string,
): { title: string; tile: ComposedTile } {
  if (vowelModifier === undefined) {
    return {
      title: options.showCaBase ? baseLabel : label,
      tile: composeLetterTile(lib, { letterId, variantId, modifiers: [] }, options),
    };
  }
  const { token, showCaBase } = buildSpecimenToken(letterId, vowelModifier, variantId);
  const title =
    vowelModifier === 'a'
      ? baseLabel
      : vowelModifier === ''
        ? label
        : vowelModifier === '#'
          ? `${label}#`
          : `${label}:${vowelModifier}`;
  return {
    title,
    tile: composeLetterTile(lib, token, { ...options, showCaBase }),
  };
}

function collectSpecimenItems(
  lib: GlyphLibrary,
  options: RenderOptions,
  filter: SpecimenFilter,
  vowelModifier?: string,
): SpecimenItem[] {
  const skeletonById = new Map(lib.skeletons.map((s) => [s.id, s]));
  const items: SpecimenItem[] = [];

  if (filter === 'all') {
    for (const letter of lib.letters) {
      const { title, tile } = composeSpecimenItemTile(
        lib,
        letter.id,
        letter.baseLabel,
        letter.label,
        options,
        vowelModifier,
      );
      items.push({
        title,
        subtitle: `${tile.skeleton.name} · ${tile.variant.name}`,
        flagged: Boolean(tile.variant.flagged),
        tile,
      });
    }
    return items;
  }

  if (filter === 'shared') {
    const sharedSkeletonIds = new Set(
      lib.skeletons
        .filter((s) => getLettersForSkeleton(lib, s.id).length > 1)
        .map((s) => s.id),
    );
    for (const letter of lib.letters) {
      if (!sharedSkeletonIds.has(letter.skeletonId)) {
        continue;
      }
      const { title, tile } = composeSpecimenItemTile(
        lib,
        letter.id,
        letter.baseLabel,
        letter.label,
        options,
        vowelModifier,
      );
      items.push({
        title,
        subtitle: `${tile.skeleton.name} · ${tile.variant.name}`,
        flagged: Boolean(tile.variant.flagged),
        tile,
      });
    }
    return items;
  }

  if (filter === 'flagged') {
    for (const letter of lib.letters) {
      const skeleton = skeletonById.get(letter.skeletonId);
      if (!skeleton) {
        continue;
      }
      for (const variant of skeleton.variants) {
        if (!variant.flagged) {
          continue;
        }
        const { title, tile } = composeSpecimenItemTile(
          lib,
          letter.id,
          letter.baseLabel,
          letter.label,
          options,
          vowelModifier,
          variant.id,
        );
        items.push({
          title,
          subtitle: `${variant.name}`,
          flagged: true,
          tile,
        });
      }
    }
    return items;
  }

  // filter === 'variants'
  for (const letter of lib.letters) {
    const skeleton = skeletonById.get(letter.skeletonId);
    if (!skeleton || skeleton.variants.length <= 1) {
      continue;
    }
    for (const variant of skeleton.variants) {
      const { title, tile } = composeSpecimenItemTile(
        lib,
        letter.id,
        letter.baseLabel,
        letter.label,
        options,
        vowelModifier,
        variant.id,
      );
      items.push({
        title,
        subtitle: variant.name,
        flagged: Boolean(variant.flagged),
        tile,
      });
    }
  }
  return items;
}

export function renderSpecimenSvg(
  lib: GlyphLibrary,
  options: RenderOptions,
  filter: SpecimenFilter = 'all',
  vowelModifier?: string,
): string {
  const s = options.cellSize ?? 16;
  const clean = options.monochromeClean === true;
  const items = collectSpecimenItems(lib, options, filter, vowelModifier);

  const colsPerRow = 4;
  const outerPad = 20;
  const gap = 16;
  const cardPad = 12;
  const headerHeight = clean ? 0 : 34;

  const dark = Boolean(options.darkMode);
  if (items.length === 0) {
    const emptyW = 320;
    const emptyH = 120;
    const emptyBody = clean
      ? ''
      : `<text x="160" y="64" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" fill="${dark ? '#8fa3bd' : '#64748b'}">No specimen items match filter "${escapeXml(filter)}"</text>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${emptyW}" height="${emptyH}" viewBox="0 0 ${emptyW} ${emptyH}">${emptyBody}</svg>`;
  }

  let maxTileW = 0;
  let maxTileH = 0;
  for (const item of items) {
    maxTileW = Math.max(maxTileW, item.tile.cols * s);
    maxTileH = Math.max(maxTileH, item.tile.rows * s);
  }

  const cellW = Math.max(maxTileW + cardPad * 2, clean ? maxTileW + cardPad * 2 : 160);
  const cellH = maxTileH + cardPad * 2 + headerHeight;

  const numCols = Math.min(colsPerRow, items.length);
  const numRows = Math.ceil(items.length / colsPerRow);

  const totalW = outerPad * 2 + numCols * cellW + (numCols - 1) * gap;
  const totalH = outerPad * 2 + numRows * cellH + (numRows - 1) * gap;

  const parts: string[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const colIdx = i % colsPerRow;
    const rowIdx = Math.floor(i / colsPerRow);
    const x = outerPad + colIdx * (cellW + gap);
    const y = outerPad + rowIdx * (cellH + gap);

    const tileW = item.tile.cols * s;
    const tileX = x + (cellW - tileW) / 2;
    const tileY = y + cardPad;

    if (!clean) {
      const borderStroke = item.flagged
        ? dark
          ? '#f87171'
          : '#c62828'
        : dark
          ? '#253349'
          : '#e2e6ea';
      parts.push(
        `<g data-specimen-item="${escapeXml(item.tile.letter.id)}">` +
          `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(cellW)}" height="${fmt(cellH)}" rx="4" fill="${dark ? '#131c2b' : '#ffffff'}" stroke="${borderStroke}" stroke-width="1" />` +
          renderTileInnerGroups(item.tile, options, tileX, tileY) +
          `<text x="${fmt(x + cellW / 2)}" y="${fmt(tileY + maxTileH + 16)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700" fill="${dark ? '#e8eef7' : '#0f172a'}">${escapeXml(item.title)}</text>` +
          `<text x="${fmt(x + cellW / 2)}" y="${fmt(tileY + maxTileH + 30)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="${item.flagged ? (dark ? '#f87171' : '#c62828') : dark ? '#8fa3bd' : '#64748b'}">${escapeXml(item.subtitle)}</text>` +
          `</g>`,
      );
    } else {
      parts.push(
        `<g data-specimen-item="${escapeXml(item.tile.letter.id)}">${renderTileInnerGroups(item.tile, options, tileX, tileY)}</g>`,
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(totalW)}" height="${fmt(totalH)}" viewBox="0 0 ${fmt(totalW)} ${fmt(totalH)}">${parts.join('')}</svg>`;
}
