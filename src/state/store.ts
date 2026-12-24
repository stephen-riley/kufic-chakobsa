import { createSeedLibrary } from '../data/seedLibrary';
import { loadThemePreference, resolveTheme } from './theme';
import {
  cellKey,
  parseCellKey,
  type CellMap,
  type CellShape,
  type GlyphLibrary,
  type GridRows,
  type RenderOptions,
} from '../model/types';

export const STORAGE_KEY = 'kufic-chakobsa.library.v12';
const LEGACY_STORAGE_KEYS = [
  'kufic-chakobsa.library.v1',
  'kufic-chakobsa.library.v2',
  'kufic-chakobsa.library.v3',
  'kufic-chakobsa.library.v4',
  'kufic-chakobsa.library.v5',
  'kufic-chakobsa.library.v6',
  'kufic-chakobsa.library.v7',
  'kufic-chakobsa.library.v8',
  'kufic-chakobsa.library.v9',
  'kufic-chakobsa.library.v10',
  'kufic-chakobsa.library.v11',
];
export const MAX_HISTORY = 50;

export type ActiveView = 'editor' | 'specimen' | 'composer';

export interface StoreState {
  library: GlyphLibrary;
  activeView: ActiveView;
  selectedLetterId: string;
  selectedVariantId: string;
  renderOptions: RenderOptions;
  activePhraseNotation: string;
}

export type StoreListener = (state: StoreState) => void;

const ID_RE = /^[A-Za-z0-9_-]+$/;
const LETTER_ID_RE = /^[A-Za-z0-9_']+$/;
const CELL_KEY_RE = /^[0-9]+,[0-9]+$/;
const VALID_ROWS = new Set<number>([5, 7, 9, 11]);
const VALID_SHAPES = new Set<CellShape>(['full', 'tl', 'tr', 'br', 'bl']);
const VALID_MOD_CATEGORIES = new Set<string>(['vowel', 'final', 'geminate']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isGridRows(value: unknown): value is GridRows {
  return typeof value === 'number' && Number.isInteger(value) && VALID_ROWS.has(value);
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowed: string[],
  path: string,
): string | null {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    if (!allowedSet.has(key)) {
      return `Unexpected property "${key}" at ${path}`;
    }
  }
  return null;
}

function validateCellMap(value: unknown, path: string): string | null {
  if (!isPlainObject(value)) {
    return `${path} must be an object`;
  }
  for (const [k, v] of Object.entries(value)) {
    if (!CELL_KEY_RE.test(k)) {
      return `Invalid cell key "${k}" at ${path}`;
    }
    if (typeof v !== 'string' || !VALID_SHAPES.has(v as CellShape)) {
      return `Invalid cell shape "${String(v)}" at ${path}.${k}`;
    }
  }
  return null;
}

export function validateLibrary(
  data: unknown,
): { ok: true; library: GlyphLibrary } | { ok: false; error: string } {
  if (!isPlainObject(data)) {
    return { ok: false, error: 'Library root must be a JSON object' };
  }

  const rootExtra = checkAllowedKeys(
    data,
    ['schemaVersion', 'name', 'gridConfig', 'skeletons', 'letters', 'modifiers', 'phrases'],
    'root',
  );
  if (rootExtra) {
    return { ok: false, error: rootExtra };
  }

  if (data.schemaVersion !== '1.0.0') {
    return { ok: false, error: 'schemaVersion must equal "1.0.0"' };
  }

  if (data.name !== undefined && (typeof data.name !== 'string' || data.name.length < 1)) {
    return { ok: false, error: 'name must be a non-empty string when provided' };
  }

  if (!isPlainObject(data.gridConfig)) {
    return { ok: false, error: 'gridConfig must be an object' };
  }
  const gcExtra = checkAllowedKeys(
    data.gridConfig,
    ['rows', 'defaultCols', 'railRowOffsetFromBottom', 'defaultGapCols'],
    'gridConfig',
  );
  if (gcExtra) {
    return { ok: false, error: gcExtra };
  }
  if (!isGridRows(data.gridConfig.rows)) {
    return { ok: false, error: 'gridConfig.rows must be 5, 7, 9, or 11' };
  }
  if (!isIntInRange(data.gridConfig.defaultCols, 5, 16)) {
    return { ok: false, error: 'gridConfig.defaultCols must be an integer in 5..16' };
  }
  if (!isIntInRange(data.gridConfig.railRowOffsetFromBottom, 1, 4)) {
    return {
      ok: false,
      error: 'gridConfig.railRowOffsetFromBottom must be an integer in 1..4',
    };
  }
  if (!isIntInRange(data.gridConfig.defaultGapCols, 0, 2)) {
    return { ok: false, error: 'gridConfig.defaultGapCols must be an integer in 0..2' };
  }

  if (!Array.isArray(data.skeletons) || data.skeletons.length < 1) {
    return { ok: false, error: 'skeletons must be a non-empty array' };
  }

  const skeletonIds = new Set<string>();
  for (let i = 0; i < data.skeletons.length; i += 1) {
    const skel = data.skeletons[i];
    const path = `skeletons[${i}]`;
    if (!isPlainObject(skel)) {
      return { ok: false, error: `${path} must be an object` };
    }
    const extra = checkAllowedKeys(
      skel,
      ['id', 'name', 'kind', 'rows', 'defaultCols', 'variants'],
      path,
    );
    if (extra) {
      return { ok: false, error: extra };
    }
    if (typeof skel.id !== 'string' || !ID_RE.test(skel.id)) {
      return { ok: false, error: `${path}.id must match ^[A-Za-z0-9_-]+$` };
    }
    if (typeof skel.name !== 'string' || skel.name.length < 1) {
      return { ok: false, error: `${path}.name must be a non-empty string` };
    }
    if (skel.kind !== 'consonant' && skel.kind !== 'anchor') {
      return { ok: false, error: `${path}.kind must be "consonant" or "anchor"` };
    }
    if (skel.rows !== undefined && !isGridRows(skel.rows)) {
      return { ok: false, error: `${path}.rows must be 5, 7, 9, or 11` };
    }
    if (skel.defaultCols !== undefined && !isIntInRange(skel.defaultCols, 5, 16)) {
      return { ok: false, error: `${path}.defaultCols must be an integer in 5..16` };
    }
    if (!Array.isArray(skel.variants) || skel.variants.length < 1) {
      return { ok: false, error: `${path}.variants must be a non-empty array` };
    }

    for (let j = 0; j < skel.variants.length; j += 1) {
      const variant = skel.variants[j];
      const vPath = `${path}.variants[${j}]`;
      if (!isPlainObject(variant)) {
        return { ok: false, error: `${vPath} must be an object` };
      }
      const vExtra = checkAllowedKeys(
        variant,
        ['id', 'name', 'cols', 'cells', 'railCells', 'highlightCells', 'flagged', 'flagNote'],
        vPath,
      );
      if (vExtra) {
        return { ok: false, error: vExtra };
      }
      if (typeof variant.id !== 'string' || !ID_RE.test(variant.id)) {
        return { ok: false, error: `${vPath}.id must match ^[A-Za-z0-9_-]+$` };
      }
      if (typeof variant.name !== 'string' || variant.name.length < 1) {
        return { ok: false, error: `${vPath}.name must be a non-empty string` };
      }
      if (variant.cols !== undefined && !isIntInRange(variant.cols, 5, 16)) {
        return { ok: false, error: `${vPath}.cols must be an integer in 5..16` };
      }
      const cellsErr = validateCellMap(variant.cells, `${vPath}.cells`);
      if (cellsErr) {
        return { ok: false, error: cellsErr };
      }
      if (variant.railCells !== undefined) {
        const railErr = validateCellMap(variant.railCells, `${vPath}.railCells`);
        if (railErr) {
          return { ok: false, error: railErr };
        }
      }
      if (variant.highlightCells !== undefined) {
        const hlErr = validateCellMap(variant.highlightCells, `${vPath}.highlightCells`);
        if (hlErr) {
          return { ok: false, error: hlErr };
        }
      }
      if (variant.flagged !== undefined && typeof variant.flagged !== 'boolean') {
        return { ok: false, error: `${vPath}.flagged must be a boolean` };
      }
      if (variant.flagNote !== undefined && typeof variant.flagNote !== 'string') {
        return { ok: false, error: `${vPath}.flagNote must be a string` };
      }
    }

    skeletonIds.add(skel.id);
  }

  if (!Array.isArray(data.letters)) {
    return { ok: false, error: 'letters must be an array' };
  }
  for (let i = 0; i < data.letters.length; i += 1) {
    const letter = data.letters[i];
    const path = `letters[${i}]`;
    if (!isPlainObject(letter)) {
      return { ok: false, error: `${path} must be an object` };
    }
    const extra = checkAllowedKeys(
      letter,
      [
        'id',
        'label',
        'baseLabel',
        'skeletonId',
        'dots',
        'dotOffsetsByVariant',
        'defaultVariantId',
      ],
      path,
    );
    if (extra) {
      return { ok: false, error: extra };
    }
    if (typeof letter.id !== 'string' || !LETTER_ID_RE.test(letter.id)) {
      return { ok: false, error: `${path}.id must match ^[A-Za-z0-9_']+$` };
    }
    if (typeof letter.label !== 'string' || letter.label.length < 1) {
      return { ok: false, error: `${path}.label must be a non-empty string` };
    }
    if (typeof letter.baseLabel !== 'string' || letter.baseLabel.length < 1) {
      return { ok: false, error: `${path}.baseLabel must be a non-empty string` };
    }
    if (typeof letter.skeletonId !== 'string' || !ID_RE.test(letter.skeletonId)) {
      return { ok: false, error: `${path}.skeletonId must match ^[A-Za-z0-9_-]+$` };
    }
    if (!skeletonIds.has(letter.skeletonId)) {
      return {
        ok: false,
        error: `${path}.skeletonId "${letter.skeletonId}" does not reference a defined skeleton`,
      };
    }
    const dotsErr = validateCellMap(letter.dots, `${path}.dots`);
    if (dotsErr) {
      return { ok: false, error: dotsErr };
    }
    if (letter.dotOffsetsByVariant !== undefined) {
      if (!isPlainObject(letter.dotOffsetsByVariant)) {
        return { ok: false, error: `${path}.dotOffsetsByVariant must be an object` };
      }
      for (const [varId, offset] of Object.entries(letter.dotOffsetsByVariant)) {
        const oPath = `${path}.dotOffsetsByVariant.${varId}`;
        if (!isPlainObject(offset)) {
          return { ok: false, error: `${oPath} must be an object` };
        }
        const oExtra = checkAllowedKeys(offset, ['dRow', 'dCol'], oPath);
        if (oExtra) {
          return { ok: false, error: oExtra };
        }
        if (!isIntInRange(offset.dRow, -16, 16) || !isIntInRange(offset.dCol, -16, 16)) {
          return { ok: false, error: `${oPath}.dRow and dCol must be integers in -16..16` };
        }
      }
    }
    if (
      letter.defaultVariantId !== undefined &&
      (typeof letter.defaultVariantId !== 'string' || !ID_RE.test(letter.defaultVariantId))
    ) {
      return {
        ok: false,
        error: `${path}.defaultVariantId must match ^[A-Za-z0-9_-]+$`,
      };
    }
  }

  if (!Array.isArray(data.modifiers)) {
    return { ok: false, error: 'modifiers must be an array' };
  }
  for (let i = 0; i < data.modifiers.length; i += 1) {
    const mod = data.modifiers[i];
    const path = `modifiers[${i}]`;
    if (!isPlainObject(mod)) {
      return { ok: false, error: `${path} must be an object` };
    }
    const extra = checkAllowedKeys(
      mod,
      [
        'id',
        'tokenKey',
        'label',
        'category',
        'cells',
        'leftCells',
        'leftCols',
        'middleCells',
        'middleCols',
        'rightCells',
        'rightCols',
        'widthDelta',
        'flagged',
        'notes',
      ],
      path,
    );
    if (extra) {
      return { ok: false, error: extra };
    }
    if (typeof mod.id !== 'string' || !ID_RE.test(mod.id)) {
      return { ok: false, error: `${path}.id must match ^[A-Za-z0-9_-]+$` };
    }
    if (typeof mod.tokenKey !== 'string' || mod.tokenKey.length < 1) {
      return { ok: false, error: `${path}.tokenKey must be a non-empty string` };
    }
    if (typeof mod.label !== 'string' || mod.label.length < 1) {
      return { ok: false, error: `${path}.label must be a non-empty string` };
    }
    if (typeof mod.category !== 'string' || !VALID_MOD_CATEGORIES.has(mod.category)) {
      return { ok: false, error: `${path}.category must be "vowel", "final", or "geminate"` };
    }
    if (mod.cells !== undefined) {
      const cellsErr = validateCellMap(mod.cells, `${path}.cells`);
      if (cellsErr) {
        return { ok: false, error: cellsErr };
      }
    }
    if (mod.leftCells !== undefined) {
      const err = validateCellMap(mod.leftCells, `${path}.leftCells`);
      if (err) return { ok: false, error: err };
    }
    if (mod.leftCols !== undefined && !isIntInRange(mod.leftCols, 1, 12)) {
      return { ok: false, error: `${path}.leftCols must be an integer in 1..12` };
    }
    if (mod.middleCells !== undefined) {
      const err = validateCellMap(mod.middleCells, `${path}.middleCells`);
      if (err) return { ok: false, error: err };
    }
    if (mod.middleCols !== undefined && !isIntInRange(mod.middleCols, 1, 12)) {
      return { ok: false, error: `${path}.middleCols must be an integer in 1..12` };
    }
    if (mod.rightCells !== undefined) {
      const err = validateCellMap(mod.rightCells, `${path}.rightCells`);
      if (err) return { ok: false, error: err };
    }
    if (mod.rightCols !== undefined && !isIntInRange(mod.rightCols, 1, 12)) {
      return { ok: false, error: `${path}.rightCols must be an integer in 1..12` };
    }
    if (mod.widthDelta !== undefined && !isIntInRange(mod.widthDelta, 0, 8)) {
      return { ok: false, error: `${path}.widthDelta must be an integer in 0..8` };
    }
    if (mod.flagged !== undefined && typeof mod.flagged !== 'boolean') {
      return { ok: false, error: `${path}.flagged must be a boolean` };
    }
    if (mod.notes !== undefined && typeof mod.notes !== 'string') {
      return { ok: false, error: `${path}.notes must be a string` };
    }
  }

  if (!Array.isArray(data.phrases)) {
    return { ok: false, error: 'phrases must be an array' };
  }
  for (let i = 0; i < data.phrases.length; i += 1) {
    const phrase = data.phrases[i];
    const path = `phrases[${i}]`;
    if (!isPlainObject(phrase)) {
      return { ok: false, error: `${path} must be an object` };
    }
    const extra = checkAllowedKeys(phrase, ['id', 'name', 'notation', 'notes'], path);
    if (extra) {
      return { ok: false, error: extra };
    }
    if (typeof phrase.id !== 'string' || !ID_RE.test(phrase.id)) {
      return { ok: false, error: `${path}.id must match ^[A-Za-z0-9_-]+$` };
    }
    if (typeof phrase.name !== 'string' || phrase.name.length < 1) {
      return { ok: false, error: `${path}.name must be a non-empty string` };
    }
    if (typeof phrase.notation !== 'string') {
      return { ok: false, error: `${path}.notation must be a string` };
    }
    if (phrase.notes !== undefined && typeof phrase.notes !== 'string') {
      return { ok: false, error: `${path}.notes must be a string` };
    }
  }

  return { ok: true, library: structuredClone(data as unknown as GlyphLibrary) };
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

function repairSelection(
  library: GlyphLibrary,
  currentLetterId: string,
  currentVariantId: string,
): { selectedLetterId: string; selectedVariantId: string } {
  const letter =
    library.letters.find((l) => l.id === currentLetterId) ?? library.letters[0];
  if (!letter) {
    const firstSkeleton = library.skeletons[0];
    return {
      selectedLetterId: '',
      selectedVariantId: firstSkeleton?.variants[0]?.id ?? '',
    };
  }

  const skeleton = library.skeletons.find((s) => s.id === letter.skeletonId);
  if (!skeleton || skeleton.variants.length === 0) {
    return {
      selectedLetterId: letter.id,
      selectedVariantId: '',
    };
  }

  const variant =
    skeleton.variants.find((v) => v.id === currentVariantId) ??
    (letter.defaultVariantId !== undefined
      ? skeleton.variants.find((v) => v.id === letter.defaultVariantId)
      : undefined) ??
    skeleton.variants[0]!;

  return {
    selectedLetterId: letter.id,
    selectedVariantId: variant.id,
  };
}

export class Store {
  private state: StoreState;
  private undoStack: GlyphLibrary[] = [];
  private redoStack: GlyphLibrary[] = [];
  private listeners = new Set<StoreListener>();

  constructor(initialLibrary?: GlyphLibrary) {
    const library = initialLibrary
      ? structuredClone(initialLibrary)
      : this.loadInitialLibrary();

    const initialSelection = repairSelection(library, '', '');

    this.state = {
      library,
      activeView: 'editor',
      selectedLetterId: initialSelection.selectedLetterId,
      selectedVariantId: initialSelection.selectedVariantId,
      renderOptions: {
        dotMode: 'normal',
        railMode: 'overlay',
        railSameColor: false,
        darkMode: resolveTheme(loadThemePreference()) === 'dark',
        interGlyphGap: 1,
        proportional: true,
        showCaBase: true,
        showGuides: true,
        showHighlights: true,
      },
      activePhraseNotation: 'y:ai l:i s+n:i dh#',
    };
  }

  private loadInitialLibrary(): GlyphLibrary {
    const storage = getSafeLocalStorage();
    if (storage) {
      try {
        for (const oldKey of LEGACY_STORAGE_KEYS) {
          storage.removeItem(oldKey);
        }
        const raw = storage.getItem(STORAGE_KEY);
        if (raw !== null) {
          const parsed: unknown = JSON.parse(raw);
          const validated = validateLibrary(parsed);
          if (validated.ok) {
            const loaded = validated.library;
            const eLis = loaded.phrases.find((p) => p.id === 'e-lisnidh');
            if (eLis && eLis.notation === 'E l:i s+n:i dh#') {
              eLis.notation = 'y:ai l:i s+n:i dh#';
              eLis.notes =
                'Dune: Part 3 War Chant repeating border motif (vocative E spelled etymologically as yai)';
            }
            if (!loaded.phrases.some((p) => p.id === 'wa-nwa')) {
              loaded.phrases.push({
                id: 'wa-nwa',
                name: 'wa (spelled nwa)',
                notation: 'n:ua',
                notes:
                  'Preposition wa ("in front of / before"), spelled etymologically as n + ua/wa',
              });
            }
            if (!loaded.phrases.some((p) => p.id === 'addaam-reshii-a-zaanta')) {
              loaded.phrases.splice(1, 0, {
                id: 'addaam-reshii-a-zaanta',
                name: 'Addaam reshii a-zaanta',
                notation: 'E d^3:aa m# r:e sh:ii E z:aa n+t:a',
                notes:
                  'Tests geminate d^3:aa, word-final m#, long sh:ii, and zero-gap n+t conjunct',
              });
            }
            if (
              !loaded.letters.some((l) => l.id === 'gem') &&
              !loaded.skeletons.some((s) => s.id === 'rasm-geminate')
            ) {
              const seed = createSeedLibrary();
              const gemSkeleton = seed.skeletons.find((s) => s.id === 'rasm-geminate');
              const gemLetter = seed.letters.find((l) => l.id === 'gem');
              if (gemSkeleton && gemLetter) {
                loaded.skeletons.push(gemSkeleton);
                loaded.letters.push(gemLetter);
              }
            }
            return loaded;
          }
        }
      } catch {
        // Fall back to seed library on invalid JSON or storage access errors.
      }
    }
    return createSeedLibrary();
  }

  private persistLibrary(): void {
    const storage = getSafeLocalStorage();
    if (!storage) {
      return;
    }
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(this.state.library));
    } catch {
      // Ignore quota / security errors cleanly.
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  getState(): StoreState {
    return this.state;
  }

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setActiveView(view: ActiveView): void {
    if (this.state.activeView === view) {
      return;
    }
    this.state = {
      ...this.state,
      activeView: view,
    };
    this.notify();
  }

  selectLetter(letterId: string): void {
    const repaired = repairSelection(
      this.state.library,
      letterId,
      this.state.selectedVariantId,
    );
    const letter = this.state.library.letters.find((l) => l.id === letterId);
    const skeleton = letter
      ? this.state.library.skeletons.find((s) => s.id === letter.skeletonId)
      : undefined;
    const preferredVariant =
      (letter?.defaultVariantId !== undefined
        ? skeleton?.variants.find((v) => v.id === letter.defaultVariantId)?.id
        : undefined) ?? repaired.selectedVariantId;

    this.state = {
      ...this.state,
      selectedLetterId: repaired.selectedLetterId,
      selectedVariantId: preferredVariant,
    };
    this.notify();
  }

  selectVariant(variantId: string): void {
    const repaired = repairSelection(
      this.state.library,
      this.state.selectedLetterId,
      variantId,
    );
    this.state = {
      ...this.state,
      selectedLetterId: repaired.selectedLetterId,
      selectedVariantId: repaired.selectedVariantId,
    };
    this.notify();
  }

  updateRenderOptions(patch: Partial<RenderOptions>): void {
    this.state = {
      ...this.state,
      renderOptions: {
        ...this.state.renderOptions,
        ...patch,
      },
    };
    this.notify();
  }

  setActivePhraseNotation(notation: string): void {
    this.state = {
      ...this.state,
      activePhraseNotation: notation,
    };
    this.notify();
  }

  commitLibrary(nextLib: GlyphLibrary): void {
    this.undoStack.push(structuredClone(this.state.library));
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];

    const clonedNext = structuredClone(nextLib);
    const repaired = repairSelection(
      clonedNext,
      this.state.selectedLetterId,
      this.state.selectedVariantId,
    );

    this.state = {
      ...this.state,
      library: clonedNext,
      selectedLetterId: repaired.selectedLetterId,
      selectedVariantId: repaired.selectedVariantId,
    };

    this.persistLibrary();
    this.notify();
  }

  setGridRows(rows: GridRows): void {
    const nextLib = structuredClone(this.state.library);
    const oldRows = nextLib.gridConfig.rows;
    const offset = nextLib.gridConfig.railRowOffsetFromBottom;
    const oldRailRow = oldRows - offset;
    const newRailRow = rows - offset;

    nextLib.gridConfig.rows = rows;

    if (oldRailRow !== newRailRow) {
      for (const skeleton of nextLib.skeletons) {
        if (skeleton.rows !== undefined) {
          continue;
        }
        for (const variant of skeleton.variants) {
          if (variant.railCells === undefined) {
            continue;
          }
          const remapped: CellMap = {};
          const movedRailEntries: Array<[number, CellShape]> = [];
          for (const [key, shape] of Object.entries(variant.railCells)) {
            const parsed = parseCellKey(key);
            if (!parsed) {
              continue;
            }
            if (parsed.row === oldRailRow) {
              movedRailEntries.push([parsed.col, shape]);
            } else if (parsed.row >= 0 && parsed.row < rows && parsed.col >= 0) {
              remapped[cellKey(parsed.row, parsed.col)] = shape;
            }
          }
          if (newRailRow >= 0 && newRailRow < rows) {
            for (const [col, shape] of movedRailEntries) {
              if (col >= 0) {
                remapped[cellKey(newRailRow, col)] = shape;
              }
            }
          }
          variant.railCells = remapped;
        }
      }
    }

    this.commitLibrary(nextLib);
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) {
      return false;
    }
    this.redoStack.push(structuredClone(this.state.library));
    if (this.redoStack.length > MAX_HISTORY) {
      this.redoStack.shift();
    }

    const repaired = repairSelection(
      prev,
      this.state.selectedLetterId,
      this.state.selectedVariantId,
    );

    this.state = {
      ...this.state,
      library: prev,
      selectedLetterId: repaired.selectedLetterId,
      selectedVariantId: repaired.selectedVariantId,
    };

    this.persistLibrary();
    this.notify();
    return true;
  }

  redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) {
      return false;
    }
    this.undoStack.push(structuredClone(this.state.library));
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }

    const repaired = repairSelection(
      next,
      this.state.selectedLetterId,
      this.state.selectedVariantId,
    );

    this.state = {
      ...this.state,
      library: next,
      selectedLetterId: repaired.selectedLetterId,
      selectedVariantId: repaired.selectedVariantId,
    };

    this.persistLibrary();
    this.notify();
    return true;
  }

  resetToSeed(): void {
    this.commitLibrary(createSeedLibrary());
  }

  exportLibraryJson(): string {
    return JSON.stringify(this.state.library, null, 2);
  }

  importLibraryJson(raw: string): { ok: true } | { ok: false; error: string } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON',
      };
    }

    const validated = validateLibrary(parsed);
    if (!validated.ok) {
      return validated;
    }

    this.commitLibrary(validated.library);
    return { ok: true };
  }
}

export function createStore(initialLibrary?: GlyphLibrary): Store {
  return new Store(initialLibrary);
}
