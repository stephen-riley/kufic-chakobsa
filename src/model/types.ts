export type GridRows = 5 | 7 | 9 | 11;

export type CellShape = 'full' | 'tl' | 'tr' | 'br' | 'bl';

export type CellKey = `${number},${number}`;

export type CellMap = Record<string, CellShape>;

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

const CELL_KEY_RE = /^([0-9]+),([0-9]+)$/;

export function parseCellKey(key: string): { row: number; col: number } | null {
  const match = CELL_KEY_RE.exec(key);
  if (!match) {
    return null;
  }
  return {
    row: Number(match[1]),
    col: Number(match[2]),
  };
}

export interface GridConfig {
  rows: GridRows;
  defaultCols: number;
  defaultGapCols: number;
  /** Deprecated legacy field retained optionally for importing older JSON exports */
  railRowOffsetFromBottom?: number;
}

export interface SkeletonVariant {
  id: string;
  name: string;
  cols?: number;
  cells: CellMap;
  /** Deprecated legacy field retained optionally for importing older JSON exports */
  railCells?: CellMap;
  highlightCells?: CellMap;
  flagged?: boolean;
  flagNote?: string;
}

export interface SkeletonSet {
  id: string;
  name: string;
  kind: 'consonant' | 'anchor';
  rows?: GridRows;
  defaultCols?: number;
  variants: SkeletonVariant[];
}

export interface DotOffset {
  dRow: number;
  dCol: number;
}

export interface LetterEntry {
  id: string;
  label: string;
  baseLabel: string;
  skeletonId: string;
  dots: CellMap;
  dotOffsetsByVariant?: Record<string, DotOffset>;
  defaultVariantId?: string;
}

export type ModifierCategory = 'vowel' | 'final' | 'geminate';
export type ModifierZone = 'left' | 'middle' | 'right';

export interface ModifierPreset {
  id: string;
  tokenKey: string;
  label: string;
  category: ModifierCategory;
  /** Legacy flat cells (optional fallback when zone maps are not used) */
  cells?: CellMap;
  leftCells?: CellMap;
  leftCols?: number;
  middleCells?: CellMap;
  middleCols?: number;
  rightCells?: CellMap;
  rightCols?: number;
  widthDelta?: number;
  flagged?: boolean;
  notes?: string;
}

export interface PhrasePreset {
  id: string;
  name: string;
  notation: string;
  notes?: string;
}

export interface GlyphLibrary {
  schemaVersion: '1.0.0';
  name?: string;
  gridConfig: GridConfig;
  skeletons: SkeletonSet[];
  letters: LetterEntry[];
  modifiers: ModifierPreset[];
  phrases: PhrasePreset[];
}

export type DotDisplayMode = 'normal' | 'minimized' | 'hidden';

export type SpecimenFilter = 'all' | 'flagged' | 'shared' | 'variants';

export interface RenderOptions {
  dotMode: DotDisplayMode;
  showChain?: boolean;
  chainSameColor?: boolean;
  darkMode?: boolean;
  proportional?: boolean;
  interGlyphGap: 0 | 1 | 2 | 3;
  showCaBase?: boolean;
  showGuides?: boolean;
  showHighlights?: boolean;
  monochromeClean?: boolean;
  cellSize?: number;
}

export interface PhraseToken {
  letterId: string;
  variantId?: string;
  dropDot?: boolean;
  geminate?: 3;
  modifiers: string[];
  finalMark?: boolean;
}

export interface ClusterUnit {
  tokens: PhraseToken[];
}

export interface ComposedTile {
  rows: number;
  cols: number;
  chainRow: number;
  token: PhraseToken;
  letter: LetterEntry;
  skeleton: SkeletonSet;
  variant: SkeletonVariant;
  layers: {
    skeleton: CellMap;
    dots: CellMap;
    modifiers: CellMap;
    highlights: CellMap;
  };
}

export interface PlacedGlyph {
  tile: ComposedTile;
  xCol: number;
  clusterIndex: number;
  tokenIndexInCluster: number;
}

export interface LinearLayout {
  rows: number;
  totalCols: number;
  chainRow: number;
  placed: PlacedGlyph[];
  chainBridges: CellMap;
}

export type FrameSide = 'top' | 'right' | 'bottom' | 'left';

export type CornerId = 'tl' | 'tr' | 'br' | 'bl';

export interface CornerStub {
  corner: CornerId;
  x: number;
  y: number;
  size: number;
  chainEntrySide: FrameSide;
  chainExitSide: FrameSide;
  cells: CellMap;
}

export interface FrameSidePlacement {
  side: FrameSide;
  x: number;
  y: number;
  width: number;
  height: number;
  rotationDeg: 0 | 90 | 180 | 270;
  layout: LinearLayout;
}

export interface FrameOptions {
  renderOptions: RenderOptions;
  horizontalRepeats: number;
  verticalRepeats: number;
  bottomUpright: boolean;
  centerTitle?: string;
  centerSubtitle?: string;
}

export interface FrameLayout {
  rows: number;
  totalWidthCols: number;
  totalHeightRows: number;
  horizontalRepeats: number;
  verticalRepeats: number;
  bottomUpright: boolean;
  sides: Record<FrameSide, FrameSidePlacement>;
  corners: Record<CornerId, CornerStub>;
  centerPanel: {
    x: number;
    y: number;
    width: number;
    height: number;
    title: string;
    subtitle: string;
  };
}
