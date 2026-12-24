import { getModifierReferenceGlyphUrl, getReferenceGlyphUrl } from '../data/referenceGlyphs';
import { composeLetterTile, composeModifierZonePreview } from '../engine/composer';
import { serializeToken } from '../engine/parser';
import {
  addVariant,
  canShiftModifierHorizontal,
  canShiftModifierVertical,
  canShiftSymbolHorizontal,
  canShiftSymbolVertical,
  combineLetters,
  deleteVariant,
  duplicateVariant,
  getLettersForSkeleton,
  getModifierTotalCellCount,
  getModifierZoneCells,
  getModifierZoneConfiguredCols,
  renameVariant,
  reorderVariants,
  shiftModifierHorizontal,
  shiftModifierVertical,
  shiftSymbolHorizontal,
  shiftSymbolVertical,
  toggleVariantFlag,
  uncombineLetter,
} from '../model/skeletonSets';
import {
  cellKey,
  parseCellKey,
  type CellMap,
  type CellShape,
  type GlyphLibrary,
  type GridRows,
  type LetterEntry,
  type ModifierPreset,
  type ModifierZone,
  type PhraseToken,
  type SkeletonSet,
  type SkeletonVariant,
} from '../model/types';
import { renderTileSvg } from '../render/svgRenderer';
import type { Store } from '../state/store';

type SidebarTab = 'letters' | 'modifiers';
type EditLayer = 'skeleton' | 'dots' | 'rail' | 'highlights';

interface ZoneGuideState {
  tickLane: boolean;
  railLane: boolean;
  subBaseline: boolean;
  gridLines: boolean;
}

interface TesterState {
  vowel: string;
  geminate: boolean;
  dropDot: boolean;
}

const BRUSH_SHAPES: Array<{ shape: CellShape; label: string }> = [
  { shape: 'full', label: 'Full' },
  { shape: 'tl', label: 'TL ◢' },
  { shape: 'tr', label: 'TR ◣' },
  { shape: 'br', label: 'BR ◤' },
  { shape: 'bl', label: 'BL ◥' },
];

const LAYERS: Array<{ id: EditLayer; label: string }> = [
  { id: 'skeleton', label: 'Skeleton' },
  { id: 'dots', label: 'Dots' },
  { id: 'rail', label: 'Rail' },
  { id: 'highlights', label: 'Highlights' },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function brushIconSvg(shape: CellShape): string {
  if (shape === 'full') {
    return '<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><rect x="1" y="1" width="10" height="10" fill="currentColor"/></svg>';
  }
  const pts =
    shape === 'tl'
      ? '1,1 11,1 1,11'
      : shape === 'tr'
        ? '1,1 11,1 11,11'
        : shape === 'br'
          ? '11,1 11,11 1,11'
          : '1,1 1,11 11,11';
  return `<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><polygon points="${pts}" fill="currentColor"/></svg>`;
}

function cellPolygonSvg(
  shape: CellShape,
  x: number,
  y: number,
  s: number,
  fill: string,
  opacity = 1,
): string {
  const opAttr = opacity < 1 ? ` fill-opacity="${opacity}"` : '';
  if (shape === 'full') {
    return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${fill}"${opAttr} pointer-events="none"/>`;
  }
  const pts =
    shape === 'tl'
      ? `${x},${y} ${x + s},${y} ${x},${y + s}`
      : shape === 'tr'
        ? `${x},${y} ${x + s},${y} ${x + s},${y + s}`
        : shape === 'br'
          ? `${x + s},${y} ${x + s},${y + s} ${x},${y + s}`
          : `${x},${y} ${x},${y + s} ${x + s},${y + s}`;
  return `<polygon points="${pts}" fill="${fill}"${opAttr} pointer-events="none"/>`;
}

function makeUniqueLetterSkeletonId(lib: GlyphLibrary, baseId: string): string {
  const cleaned = baseId
    .trim()
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const root = cleaned.length > 0 ? `rasm-${cleaned}` : 'rasm-custom';
  const existing = new Set(lib.skeletons.map((s) => s.id));
  if (!existing.has(root)) {
    return root;
  }
  let n = 2;
  while (existing.has(`${root}-${n}`)) {
    n += 1;
  }
  return `${root}-${n}`;
}

export class GridEditorView {
  private readonly container: HTMLElement;
  private readonly store: Store;
  private sidebarTab: SidebarTab = 'letters';
  private activeLayer: EditLayer = 'skeleton';
  private activeBrush: CellShape = 'full';
  private eraseToolActive = false;
  private selectedModifierId = 'a';
  private selectedModifierZone: ModifierZone = 'middle';
  private scrollTopByTab: Record<SidebarTab, number> = {
    letters: 0,
    modifiers: 0,
  };
  private zones: ZoneGuideState = {
    tickLane: true,
    railLane: true,
    subBaseline: true,
    gridLines: true,
  };
  private tester: TesterState = {
    vowel: 'a',
    geminate: false,
    dropDot: false,
  };

  // Drag-painting draft state (committed once on pointerup)
  private isDragging = false;
  private dragMode: 'paint' | 'erase' = 'paint';
  private dragDirty = false;
  private dragWorkingLib: GlyphLibrary | null = null;
  private lastDragCellKey: string | null = null;

  // Modals hosted inside view root so they aren't destroyed on re-render
  private readonly rootEl: HTMLDivElement;
  private readonly layoutEl: HTMLDivElement;
  private readonly combineDialog: HTMLDialogElement;
  private readonly newLetterDialog: HTMLDialogElement;
  private readonly variantDialog: HTMLDialogElement;
  private variantDialogMode: 'add' | 'rename' = 'add';

  private onStatus?: (msg: string) => void;

  constructor(container: HTMLElement, store: Store, onStatus?: (msg: string) => void) {
    this.container = container;
    this.store = store;
    this.onStatus = onStatus;

    this.rootEl = document.createElement('div');
    this.layoutEl = document.createElement('div');
    this.layoutEl.className = 'editor-layout';

    this.combineDialog = document.createElement('dialog');
    this.combineDialog.setAttribute('aria-labelledby', 'combine-dialog-title');

    this.newLetterDialog = document.createElement('dialog');
    this.newLetterDialog.setAttribute('aria-labelledby', 'new-letter-dialog-title');

    this.variantDialog = document.createElement('dialog');
    this.variantDialog.setAttribute('aria-labelledby', 'variant-dialog-title');

    this.rootEl.append(
      this.layoutEl,
      this.combineDialog,
      this.newLetterDialog,
      this.variantDialog,
    );
    this.container.appendChild(this.rootEl);

    window.addEventListener('pointerup', this.handleWindowPointerUp);
    window.addEventListener('pointercancel', this.handleWindowPointerUp);
    this.render();
  }

  destroy(): void {
    window.removeEventListener('pointerup', this.handleWindowPointerUp);
    window.removeEventListener('pointercancel', this.handleWindowPointerUp);
  }

  private announce(msg: string): void {
    this.onStatus?.(msg);
  }

  private getActiveSelection(): {
    lib: GlyphLibrary;
    letter: LetterEntry | undefined;
    skeleton: SkeletonSet | undefined;
    variant: SkeletonVariant | undefined;
    modifier: ModifierPreset | undefined;
  } {
    const state = this.store.getState();
    const lib = state.library;
    const letter = lib.letters.find((l) => l.id === state.selectedLetterId) ?? lib.letters[0];
    const skeleton = letter
      ? lib.skeletons.find((s) => s.id === letter.skeletonId)
      : lib.skeletons[0];
    const variant =
      skeleton?.variants.find((v) => v.id === state.selectedVariantId) ??
      skeleton?.variants[0];
    const modifier =
      lib.modifiers.find((m) => m.id === this.selectedModifierId) ?? lib.modifiers[0];
    if (modifier) {
      this.selectedModifierId = modifier.id;
    }
    return { lib, letter, skeleton, variant, modifier };
  }

  render(): void {
    const prevLetterList = this.layoutEl.querySelector<HTMLElement>('.letter-list');
    if (prevLetterList) {
      this.scrollTopByTab.letters = prevLetterList.scrollTop;
    }
    const prevModList = this.layoutEl.querySelector<HTMLElement>('.modifier-list');
    if (prevModList) {
      this.scrollTopByTab.modifiers = prevModList.scrollTop;
    }

    const { lib, letter, skeleton, variant, modifier } = this.getActiveSelection();

    const leftPanel = this.buildLeftPanel(lib, letter, modifier);
    const centerPanel = this.buildCenterPanel(lib, letter, skeleton, variant, modifier);
    const rightPanel = this.buildRightPanel(lib, letter, skeleton, variant);

    this.layoutEl.replaceChildren(leftPanel, centerPanel, rightPanel);

    const nextList = leftPanel.querySelector<HTMLElement>(
      this.sidebarTab === 'letters' ? '.letter-list' : '.modifier-list',
    );
    if (nextList) {
      nextList.scrollTop = this.scrollTopByTab[this.sidebarTab];
    }
  }

  private buildLeftPanel(
    lib: GlyphLibrary,
    activeLetter: LetterEntry | undefined,
    activeModifier: ModifierPreset | undefined,
  ): HTMLElement {
    const aside = document.createElement('aside');
    aside.className = 'panel';
    aside.setAttribute('aria-label', 'Alphabet and modifiers');

    const tablist = document.createElement('div');
    tablist.className = 'tablist';
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Library categories');

    const lettersTabBtn = document.createElement('button');
    lettersTabBtn.type = 'button';
    lettersTabBtn.id = 'editor-tab-letters';
    lettersTabBtn.className = 'tab-btn';
    lettersTabBtn.setAttribute('role', 'tab');
    lettersTabBtn.setAttribute('aria-selected', String(this.sidebarTab === 'letters'));
    lettersTabBtn.textContent = 'Letters / Sets';

    const modsTabBtn = document.createElement('button');
    modsTabBtn.type = 'button';
    modsTabBtn.id = 'editor-tab-modifiers';
    modsTabBtn.className = 'tab-btn';
    modsTabBtn.setAttribute('role', 'tab');
    modsTabBtn.setAttribute('aria-selected', String(this.sidebarTab === 'modifiers'));
    modsTabBtn.textContent = 'Modifiers';

    lettersTabBtn.addEventListener('click', () => {
      this.sidebarTab = 'letters';
      this.render();
    });
    modsTabBtn.addEventListener('click', () => {
      this.sidebarTab = 'modifiers';
      this.render();
    });

    tablist.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        this.sidebarTab = this.sidebarTab === 'letters' ? 'modifiers' : 'letters';
        this.render();
        const targetId =
          this.sidebarTab === 'letters' ? 'editor-tab-letters' : 'editor-tab-modifiers';
        this.layoutEl.querySelector<HTMLButtonElement>(`#${targetId}`)?.focus();
      }
    });

    tablist.append(lettersTabBtn, modsTabBtn);
    aside.appendChild(tablist);

    const body = document.createElement('div');
    body.className = 'panel-body';
    body.setAttribute('role', 'tabpanel');
    body.setAttribute(
      'aria-labelledby',
      this.sidebarTab === 'letters' ? 'editor-tab-letters' : 'editor-tab-modifiers',
    );

    if (this.sidebarTab === 'letters') {
      const actions = document.createElement('div');
      actions.className = 'sidebar-actions';

      const combineBtn = document.createElement('button');
      combineBtn.type = 'button';
      combineBtn.className = 'btn btn-sm';
      combineBtn.textContent = '+ Combine';
      combineBtn.disabled = lib.letters.length < 2;
      combineBtn.addEventListener('click', () => this.openCombineDialog());

      const peers = activeLetter
        ? getLettersForSkeleton(lib, activeLetter.skeletonId)
        : [];
      const uncombineBtn = document.createElement('button');
      uncombineBtn.type = 'button';
      uncombineBtn.className = 'btn btn-sm';
      uncombineBtn.textContent = 'Un-combine (Fork)';
      uncombineBtn.disabled = !activeLetter || peers.length <= 1;
      uncombineBtn.title =
        peers.length <= 1
          ? 'Active letter is the sole user of its skeleton'
          : 'Fork an independent copy of this shared rasm';
      uncombineBtn.addEventListener('click', () => {
        if (!activeLetter) return;
        try {
          const next = uncombineLetter(lib, activeLetter.id);
          this.store.commitLibrary(next);
          this.announce(`Forked skeleton for "${activeLetter.baseLabel}"`);
        } catch (err) {
          this.announce(err instanceof Error ? err.message : String(err));
        }
      });

      const newLetterBtn = document.createElement('button');
      newLetterBtn.type = 'button';
      newLetterBtn.className = 'btn btn-sm btn-primary';
      newLetterBtn.textContent = '+ New Letter';
      newLetterBtn.addEventListener('click', () => this.openNewLetterDialog());

      actions.append(combineBtn, uncombineBtn, newLetterBtn);
      body.appendChild(actions);

      const list = document.createElement('div');
      list.className = 'letter-list';
      list.setAttribute('aria-label', 'Alphabet letters');
      list.addEventListener(
        'scroll',
        () => {
          this.scrollTopByTab.letters = list.scrollTop;
        },
        { passive: true },
      );

      for (const letter of lib.letters) {
        const skel = lib.skeletons.find((s) => s.id === letter.skeletonId);
        const skelPeers = getLettersForSkeleton(lib, letter.skeletonId);
        const isShared = skelPeers.length > 1;
        const isSelected = activeLetter?.id === letter.id;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `letter-item${isSelected ? ' selected' : ''}`;
        btn.setAttribute('aria-pressed', String(isSelected));

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'item-thumb';
        const renderOpts = this.store.getState().renderOptions;
        const railSameColor = Boolean(renderOpts.railSameColor);
        const darkMode = Boolean(renderOpts.darkMode);
        try {
          const tile = composeLetterTile(
            lib,
            { letterId: letter.id, modifiers: [] },
            {
              dotMode: renderOpts.dotMode,
              railMode: 'overlay',
              railSameColor,
              darkMode,
              interGlyphGap: 1,
              showCaBase: true,
              showGuides: false,
              showHighlights: false,
              cellSize: 5,
            },
          );
          thumbWrap.innerHTML = renderTileSvg(tile, {
            dotMode: renderOpts.dotMode,
            railMode: 'overlay',
            railSameColor,
            darkMode,
            interGlyphGap: 1,
            showCaBase: true,
            showGuides: false,
            showHighlights: false,
            cellSize: 5,
          });
        } catch {
          thumbWrap.textContent = letter.label;
        }

        const refWrap = document.createElement('div');
        refWrap.className = 'item-ref-glyph';
        const refUrl = getReferenceGlyphUrl(letter.id, letter.baseLabel);
        if (refUrl) {
          const img = document.createElement('img');
          img.className = 'chakobsa-ref-img';
          img.src = refUrl;
          img.alt = `${letter.baseLabel} Chakobsa glyph`;
          img.title = `Chakobsa orthography: ${letter.baseLabel}`;
          refWrap.appendChild(img);
        } else {
          const ph = document.createElement('span');
          ph.className = 'ref-glyph-placeholder';
          ph.textContent = '—';
          ph.title = 'Custom letter (no table sprite)';
          refWrap.appendChild(ph);
        }

        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.innerHTML =
          `<span class="item-title-row">` +
          `<span class="item-base-label">${escapeHtml(letter.baseLabel)}</span>` +
          `<span class="item-id-code">${escapeHtml(letter.id)}</span>` +
          `</span>` +
          `<span class="item-sub">${escapeHtml(skel?.name ?? letter.skeletonId)}</span>`;

        const badges = document.createElement('div');
        badges.className = 'item-badges';
        const peerText = isShared
          ? skelPeers.map((p) => p.label).join(' / ')
          : 'Solo';
        const shareBadge = document.createElement('span');
        shareBadge.className = `badge${isShared ? ' badge-blueprint' : ''}`;
        shareBadge.textContent = peerText;
        badges.appendChild(shareBadge);

        if (skel && skel.variants.some((v) => v.flagged)) {
          const flagBadge = document.createElement('span');
          flagBadge.className = 'badge badge-flag';
          flagBadge.textContent = 'Flagged';
          badges.appendChild(flagBadge);
        }

        btn.append(refWrap, thumbWrap, meta, badges);
        btn.addEventListener('click', () => {
          this.store.selectLetter(letter.id);
        });
        list.appendChild(btn);
      }

      body.appendChild(list);
    } else {
      const hint = document.createElement('div');
      hint.className = 'info-banner';
      hint.textContent =
        'Edit Left, Middle (centered, overwrites skeleton), and Right zones independently.';
      body.appendChild(hint);

      const list = document.createElement('div');
      list.className = 'modifier-list';
      list.setAttribute('aria-label', 'Modifiers');
      list.addEventListener(
        'scroll',
        () => {
          this.scrollTopByTab.modifiers = list.scrollTop;
        },
        { passive: true },
      );

      for (const mod of lib.modifiers) {
        const isSelected = activeModifier?.id === mod.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `modifier-item${isSelected ? ' selected' : ''}`;
        btn.setAttribute('aria-pressed', String(isSelected));

        const thumb = document.createElement('div');
        thumb.className = 'item-thumb';
        thumb.innerHTML = this.renderModifierThumbSvg(lib, mod);

        const refWrap = document.createElement('div');
        refWrap.className = 'item-ref-glyph';
        const modRefUrl = getModifierReferenceGlyphUrl(mod.tokenKey, mod.id);
        if (modRefUrl) {
          const img = document.createElement('img');
          img.className = 'chakobsa-ref-img';
          img.src = modRefUrl;
          img.alt = `${mod.label} Chakobsa vowel-only glyph`;
          img.title = `Chakobsa vowel-only form: ${mod.label}`;
          refWrap.appendChild(img);
        } else {
          const ph = document.createElement('span');
          ph.className = 'ref-glyph-placeholder';
          ph.textContent = '—';
          ph.title = 'Structural modifier (no vowel table sprite)';
          refWrap.appendChild(ph);
        }

        const zoneTags: string[] = [];
        if (Object.keys(mod.leftCells ?? {}).length > 0) zoneTags.push('L');
        if (Object.keys(mod.middleCells ?? {}).length > 0) zoneTags.push('M');
        if (Object.keys(mod.rightCells ?? {}).length > 0) zoneTags.push('R');
        const zoneSub = zoneTags.length > 0 ? ` · ${zoneTags.join('·')}` : ' · empty';

        const meta = document.createElement('div');
        meta.className = 'item-meta';
        meta.innerHTML =
          `<span class="item-title-row">` +
          `<span class="item-base-label">${escapeHtml(mod.label)}</span>` +
          `<span class="item-id-code">${escapeHtml(mod.tokenKey)}</span>` +
          `</span>` +
          `<span class="item-sub">${escapeHtml(mod.category)}${zoneSub} (${getModifierTotalCellCount(mod)})</span>`;

        const badges = document.createElement('div');
        badges.className = 'item-badges';
        const catBadge = document.createElement('span');
        catBadge.className = 'badge badge-blueprint';
        catBadge.textContent = mod.tokenKey;
        badges.appendChild(catBadge);

        btn.append(refWrap, thumb, meta, badges);
        btn.addEventListener('click', () => {
          this.selectedModifierId = mod.id;
          if (Object.keys(mod.leftCells ?? {}).length > 0) {
            this.selectedModifierZone = 'left';
          } else if (Object.keys(mod.middleCells ?? {}).length > 0) {
            this.selectedModifierZone = 'middle';
          } else if (Object.keys(mod.rightCells ?? {}).length > 0) {
            this.selectedModifierZone = 'right';
          } else {
            this.selectedModifierZone = 'middle';
          }
          this.render();
        });
        list.appendChild(btn);
      }

      body.appendChild(list);
    }

    aside.appendChild(body);
    return aside;
  }

  private renderModifierThumbSvg(lib: GlyphLibrary, mod: ModifierPreset): string {
    const s = 4;
    const preview = composeModifierZonePreview(lib, mod);
    const { rows, cols, railRow, placeholderStartCol, placeholderCols, cells } = preview;
    const renderOpts = this.store.getState().renderOptions;
    const dark = Boolean(renderOpts.darkMode);
    const modColor = dark ? '#60a5fa' : '#0d47a1';
    const guideFill = dark ? '#334155' : '#cbd5e1';
    const shapes: string[] = [];
    for (const [k, shape] of Object.entries(cells)) {
      const p = parseCellKey(k);
      if (!p || p.row < 0 || p.row >= rows || p.col < 0 || p.col >= cols) continue;
      shapes.push(cellPolygonSvg(shape, p.col * s, p.row * s, s, modColor));
    }
    const railColor = renderOpts.railSameColor
      ? dark
        ? '#f1f5f9'
        : '#000000'
      : dark
        ? '#64748b'
        : '#78909c';
    const railOpacity = renderOpts.railSameColor ? '0.95' : '0.35';
    const bodyTop = Math.max(0, railRow - 4);
    const bodyH = Math.max(1, railRow - bodyTop + 1);
    return (
      `<svg aria-hidden="true" width="${cols * s}" height="${rows * s}" viewBox="0 0 ${cols * s} ${rows * s}">` +
      `<rect x="0" y="${railRow * s}" width="${cols * s}" height="${s}" fill="${railColor}" fill-opacity="${railOpacity}"/>` +
      `<rect x="${placeholderStartCol * s}" y="${bodyTop * s}" width="${placeholderCols * s}" height="${bodyH * s}" fill="${guideFill}" fill-opacity="0.28"/>` +
      `${shapes.join('')}</svg>`
    );
  }

  private buildCenterPanel(
    lib: GlyphLibrary,
    letter: LetterEntry | undefined,
    skeleton: SkeletonSet | undefined,
    variant: SkeletonVariant | undefined,
    modifier: ModifierPreset | undefined,
  ): HTMLElement {
    const section = document.createElement('section');
    section.className = 'panel';
    section.setAttribute('aria-label', 'Drafting canvas');

    const header = document.createElement('div');
    header.className = 'panel-header';
    const title = document.createElement('h2');
    if (this.sidebarTab === 'modifiers' && modifier) {
      title.textContent = `Modifier Canvas — ${modifier.label} (${modifier.tokenKey}) · ${this.selectedModifierZone.toUpperCase()} Zone`;
    } else if (letter && skeleton && variant) {
      title.textContent = `Grid Canvas — ${letter.baseLabel} (${skeleton.name} · ${variant.name})`;
    } else {
      title.textContent = 'Grid Canvas';
    }

    const modeBadge = document.createElement('span');
    modeBadge.className = 'badge badge-blueprint';
    if (this.sidebarTab === 'modifiers' && modifier) {
      const zCols = getModifierZoneConfiguredCols(
        modifier,
        this.selectedModifierZone,
        lib.gridConfig.defaultCols,
      );
      modeBadge.textContent = `${this.selectedModifierZone} ${zCols}×${lib.gridConfig.rows}`;
    } else if (skeleton && variant) {
      const rows = skeleton.rows ?? lib.gridConfig.rows;
      const cols = variant.cols ?? skeleton.defaultCols ?? lib.gridConfig.defaultCols;
      modeBadge.textContent = `${cols}×${rows} · rail r${rows - lib.gridConfig.railRowOffsetFromBottom}`;
    }

    header.append(title, modeBadge);
    section.appendChild(header);

    const body = document.createElement('div');
    body.className = 'panel-body';

    // Toolbar row 1: Brushes + Layers (or Modifier WidthDelta)
    const toolbar1 = document.createElement('div');
    toolbar1.className = 'canvas-toolbar';

    const brushGroup = document.createElement('div');
    brushGroup.className = 'tool-group';
    brushGroup.setAttribute('role', 'group');
    brushGroup.setAttribute('aria-label', 'Brush shape');
    const brushLbl = document.createElement('span');
    brushLbl.className = 'tool-group-label';
    brushLbl.textContent = 'Brush';
    brushGroup.appendChild(brushLbl);

    for (const item of BRUSH_SHAPES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'brush-btn';
      btn.setAttribute(
        'aria-pressed',
        String(!this.eraseToolActive && this.activeBrush === item.shape),
      );
      btn.innerHTML = `${brushIconSvg(item.shape)}<span>${item.label}</span>`;
      btn.addEventListener('click', () => {
        this.eraseToolActive = false;
        this.activeBrush = item.shape;
        this.render();
      });
      brushGroup.appendChild(btn);
    }

    const eraseBtn = document.createElement('button');
    eraseBtn.type = 'button';
    eraseBtn.className = 'brush-btn';
    eraseBtn.setAttribute('aria-pressed', String(this.eraseToolActive));
    eraseBtn.textContent = 'Erase';
    eraseBtn.title = 'Erase with left click (or right-click anywhere on grid)';
    eraseBtn.addEventListener('click', () => {
      this.eraseToolActive = !this.eraseToolActive;
      this.render();
    });
    brushGroup.appendChild(eraseBtn);
    toolbar1.appendChild(brushGroup);

    if (this.sidebarTab === 'letters') {
      const layerGroup = document.createElement('div');
      layerGroup.className = 'tool-group';
      layerGroup.setAttribute('role', 'group');
      layerGroup.setAttribute('aria-label', 'Active layer');
      const layerLbl = document.createElement('span');
      layerLbl.className = 'tool-group-label';
      layerLbl.textContent = 'Layer';
      layerGroup.appendChild(layerLbl);

      for (const layer of LAYERS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm btn-toggle';
        btn.setAttribute('aria-pressed', String(this.activeLayer === layer.id));
        btn.textContent = layer.label;
        btn.addEventListener('click', () => {
          this.activeLayer = layer.id;
          this.render();
        });
        layerGroup.appendChild(btn);
      }

      if (this.activeLayer === 'rail' && variant) {
        const resetRailBtn = document.createElement('button');
        resetRailBtn.type = 'button';
        resetRailBtn.className = 'btn btn-sm';
        resetRailBtn.textContent = 'Reset Rail';
        resetRailBtn.disabled = variant.railCells === undefined;
        resetRailBtn.title = 'Restore automatic full connector rail across railRow';
        resetRailBtn.addEventListener('click', () => {
          if (!skeleton || !variant) return;
          const nextLib = structuredClone(lib);
          const targetSkel = nextLib.skeletons.find((s) => s.id === skeleton.id);
          const targetVar = targetSkel?.variants.find((v) => v.id === variant.id);
          if (targetVar) {
            delete targetVar.railCells;
            this.store.commitLibrary(nextLib);
            this.announce('Reset variant railCells to automatic default');
          }
        });
        layerGroup.appendChild(resetRailBtn);
      }

      toolbar1.appendChild(layerGroup);
    } else if (this.sidebarTab === 'modifiers' && modifier) {
      const zoneGroup = document.createElement('div');
      zoneGroup.className = 'tool-group';
      zoneGroup.setAttribute('role', 'group');
      zoneGroup.setAttribute('aria-label', 'Modifier zone');
      const zoneLbl = document.createElement('span');
      zoneLbl.className = 'tool-group-label';
      zoneLbl.textContent = 'Zone';
      zoneGroup.appendChild(zoneLbl);

      const modZones: Array<{ id: ModifierZone; label: string }> = [
        { id: 'left', label: 'Left' },
        { id: 'middle', label: 'Middle' },
        { id: 'right', label: 'Right' },
      ];
      for (const mz of modZones) {
        const count = Object.keys(getModifierZoneCells(modifier, mz.id)).length;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm btn-toggle';
        btn.setAttribute('aria-pressed', String(this.selectedModifierZone === mz.id));
        btn.textContent = count > 0 ? `${mz.label} (${count})` : mz.label;
        btn.title =
          mz.id === 'left'
            ? 'Left Zone — butts directly against the left side of the glyph'
            : mz.id === 'middle'
              ? 'Middle Zone — centers on the skeleton glyph and overwrites it'
              : 'Right Zone — butts directly against the right side of the glyph';
        btn.addEventListener('click', () => {
          this.selectedModifierZone = mz.id;
          this.render();
        });
        zoneGroup.appendChild(btn);
      }

      toolbar1.appendChild(zoneGroup);
    }

    body.appendChild(toolbar1);

    // Toolbar row 2: Grid height N, Cols / widthDelta, Zone Guide toggles
    const toolbar2 = document.createElement('div');
    toolbar2.className = 'canvas-toolbar';

    const dimGroup = document.createElement('div');
    dimGroup.className = 'tool-group';

    const heightField = document.createElement('div');
    heightField.className = 'inline-field';
    const heightLabel = document.createElement('label');
    heightLabel.htmlFor = 'grid-rows-select';
    heightLabel.textContent = 'Height N';
    const heightSelect = document.createElement('select');
    heightSelect.id = 'grid-rows-select';
    heightSelect.className = 'select';
    for (const n of [5, 7, 9, 11] as GridRows[]) {
      const opt = document.createElement('option');
      opt.value = String(n);
      opt.textContent = `${n} rows`;
      opt.selected = lib.gridConfig.rows === n;
      heightSelect.appendChild(opt);
    }
    heightSelect.addEventListener('change', () => {
      const val = Number(heightSelect.value) as GridRows;
      this.store.setGridRows(val);
      this.announce(`Grid height set to ${val} rows`);
    });
    heightField.append(heightLabel, heightSelect);
    dimGroup.appendChild(heightField);

    if (this.sidebarTab === 'letters' && skeleton && variant) {
      const colsField = document.createElement('div');
      colsField.className = 'inline-field';
      const colsLabel = document.createElement('label');
      colsLabel.htmlFor = 'variant-cols-input';
      colsLabel.textContent = 'Cols';
      const colsInput = document.createElement('input');
      colsInput.id = 'variant-cols-input';
      colsInput.type = 'number';
      colsInput.className = 'input';
      colsInput.min = '5';
      colsInput.max = '16';
      colsInput.style.width = '64px';
      const currentCols =
        variant.cols ?? skeleton.defaultCols ?? lib.gridConfig.defaultCols;
      colsInput.value = String(currentCols);
      colsInput.addEventListener('change', () => {
        const parsed = Number(colsInput.value);
        const nextCols =
          Number.isFinite(parsed) && colsInput.value.trim() !== ''
            ? Math.max(5, Math.min(16, Math.round(parsed)))
            : 7;
        colsInput.value = String(nextCols);
        const nextLib = structuredClone(lib);
        const s = nextLib.skeletons.find((sk) => sk.id === skeleton.id);
        const v = s?.variants.find((vr) => vr.id === variant.id);
        if (v) {
          v.cols = nextCols;
          this.store.commitLibrary(nextLib);
          this.announce(`Set variant width to ${nextCols} cols`);
        }
      });
      colsField.append(colsLabel, colsInput);
      dimGroup.appendChild(colsField);
    } else if (this.sidebarTab === 'modifiers' && modifier) {
      const zColsField = document.createElement('div');
      zColsField.className = 'inline-field';
      const zColsLabel = document.createElement('label');
      zColsLabel.htmlFor = 'modifier-zone-cols-input';
      zColsLabel.textContent = 'Zone Cols';
      const zColsInput = document.createElement('input');
      zColsInput.id = 'modifier-zone-cols-input';
      zColsInput.type = 'number';
      zColsInput.className = 'input';
      zColsInput.min = '1';
      zColsInput.max = '12';
      zColsInput.style.width = '64px';
      zColsInput.value = String(
        getModifierZoneConfiguredCols(
          modifier,
          this.selectedModifierZone,
          lib.gridConfig.defaultCols,
        ),
      );
      zColsInput.addEventListener('change', () => {
        const parsed = Math.max(1, Math.min(12, Math.round(Number(zColsInput.value) || 1)));
        zColsInput.value = String(parsed);
        const nextLib = structuredClone(lib);
        const m = nextLib.modifiers.find((mod) => mod.id === modifier.id);
        if (m) {
          if (this.selectedModifierZone === 'left') m.leftCols = parsed;
          else if (this.selectedModifierZone === 'middle') m.middleCols = parsed;
          else m.rightCols = parsed;
          this.store.commitLibrary(nextLib);
          this.announce(
            `Set "${modifier.label}" ${this.selectedModifierZone} zone width to ${parsed} cols`,
          );
        }
      });
      zColsField.append(zColsLabel, zColsInput);
      dimGroup.appendChild(zColsField);
    }

    // Horizontal & vertical shift controls for entire symbol / modifier
    const shiftDefs = [
      { label: '← Shift', axis: 'h' as const, delta: -1, dirWord: 'left 1 column' },
      { label: '↑ Shift', axis: 'v' as const, delta: -1, dirWord: 'up 1 row' },
      { label: 'Shift ↓', axis: 'v' as const, delta: 1, dirWord: 'down 1 row' },
      { label: 'Shift →', axis: 'h' as const, delta: 1, dirWord: 'right 1 column' },
    ];

    if (this.sidebarTab === 'modifiers' && modifier) {
      for (const def of shiftDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm';
        btn.textContent = def.label;
        btn.title = `Shift all cells in this modifier zone ${def.dirWord}`;
        btn.disabled =
          def.axis === 'h'
            ? !canShiftModifierHorizontal(lib, modifier.id, def.delta, this.selectedModifierZone)
            : !canShiftModifierVertical(lib, modifier.id, def.delta, this.selectedModifierZone);
        btn.addEventListener('click', () => {
          try {
            const next =
              def.axis === 'h'
                ? shiftModifierHorizontal(lib, modifier.id, def.delta, this.selectedModifierZone)
                : shiftModifierVertical(lib, modifier.id, def.delta, this.selectedModifierZone);
            this.store.commitLibrary(next);
            this.announce(
              `Shifted "${modifier.label}" (${this.selectedModifierZone}) ${def.dirWord}`,
            );
          } catch (err) {
            this.announce(err instanceof Error ? err.message : String(err));
          }
        });
        dimGroup.appendChild(btn);
      }
    } else if (skeleton && variant) {
      for (const def of shiftDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-sm';
        btn.textContent = def.label;
        btn.title = `Shift all cells in this symbol ${def.dirWord}`;
        btn.disabled =
          def.axis === 'h'
            ? !canShiftSymbolHorizontal(lib, skeleton.id, variant.id, def.delta)
            : !canShiftSymbolVertical(lib, skeleton.id, variant.id, def.delta);
        btn.addEventListener('click', () => {
          try {
            const next =
              def.axis === 'h'
                ? shiftSymbolHorizontal(lib, skeleton.id, variant.id, def.delta)
                : shiftSymbolVertical(lib, skeleton.id, variant.id, def.delta);
            this.store.commitLibrary(next);
            this.announce(`Shifted "${skeleton.name}" ${def.dirWord}`);
          } catch (err) {
            this.announce(err instanceof Error ? err.message : String(err));
          }
        });
        dimGroup.appendChild(btn);
      }
    }

    toolbar2.appendChild(dimGroup);

    const guidesGroup = document.createElement('div');
    guidesGroup.className = 'tool-group';
    const railRowNum = lib.gridConfig.rows - lib.gridConfig.railRowOffsetFromBottom;
    const subStartRowNum = railRowNum + 1;
    const subLastRowNum = lib.gridConfig.rows - 1;
    const subLabel =
      subStartRowNum < subLastRowNum
        ? `Rows ${subStartRowNum}–${subLastRowNum} Sub`
        : `Row ${subLastRowNum} Sub`;
    const guideItems: Array<{ key: keyof ZoneGuideState; label: string }> = [
      ...(this.sidebarTab === 'letters'
        ? [{ key: 'tickLane' as const, label: 'Col 0 Ticks' }]
        : []),
      { key: 'railLane', label: `Row ${railRowNum} Rail` },
      { key: 'subBaseline', label: subLabel },
      { key: 'gridLines', label: 'Grid' },
    ];
    for (const g of guideItems) {
      const lbl = document.createElement('label');
      lbl.className = 'checkbox-label';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = this.zones[g.key];
      cb.addEventListener('change', () => {
        this.zones[g.key] = cb.checked;
        this.renderCanvasSvgOnly();
      });
      lbl.append(cb, document.createTextNode(g.label));
      guidesGroup.appendChild(lbl);
    }

    const railSameLbl = document.createElement('label');
    railSameLbl.className = 'checkbox-label';
    railSameLbl.title =
      'Render the connector rail in the same ink color as glyph pixels (always #000000 in clean exports)';
    const railSameCb = document.createElement('input');
    railSameCb.type = 'checkbox';
    railSameCb.checked = Boolean(this.store.getState().renderOptions.railSameColor);
    railSameCb.addEventListener('change', () => {
      this.store.updateRenderOptions({ railSameColor: railSameCb.checked });
    });
    railSameLbl.append(railSameCb, document.createTextNode('Rail = Ink'));
    guidesGroup.appendChild(railSameLbl);

    toolbar2.appendChild(guidesGroup);
    body.appendChild(toolbar2);

    // Drafting Stage
    const stage = document.createElement('div');
    stage.className = 'drafting-stage';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'drafting-grid-svg';
    svg.classList.add('grid-canvas-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Interactive Kufic drafting grid');
    this.populateGridSvg(svg, lib, letter, skeleton, variant, modifier);

    svg.addEventListener('contextmenu', (e) => e.preventDefault());
    svg.addEventListener('pointerdown', (e) => this.handleCanvasPointerDown(e, svg));
    svg.addEventListener('pointermove', (e) => this.handleCanvasPointerMove(e, svg));

    stage.appendChild(svg);
    body.appendChild(stage);

    const renderOpts = this.store.getState().renderOptions;
    const dark = Boolean(renderOpts.darkMode);
    const inkColor = dark ? '#f1f5f9' : '#000000';
    const railLegendColor = renderOpts.railSameColor
      ? inkColor
      : dark
        ? '#64748b'
        : '#78909c';
    const modLegendColor = dark ? '#60a5fa' : '#0d47a1';
    const hlLegendColor = dark ? '#f87171' : '#c62828';
    const legend = document.createElement('div');
    legend.className = 'canvas-legend';
    legend.innerHTML =
      `<span>Left-drag: paint (${this.eraseToolActive ? 'Erase' : this.activeBrush}) · Right-drag: erase</span>` +
      `<span class="tool-group">` +
      `<span class="legend-swatch"><span class="swatch-box" style="background:${inkColor}"></span>Skeleton</span>` +
      `<span class="legend-swatch"><span class="swatch-box" style="background:${railLegendColor}"></span>Rail</span>` +
      `<span class="legend-swatch"><span class="swatch-box" style="background:${modLegendColor}"></span>Dots/Mod</span>` +
      `<span class="legend-swatch"><span class="swatch-box" style="background:${hlLegendColor}"></span>Highlight</span>` +
      `</span>`;
    body.appendChild(legend);

    section.appendChild(body);
    return section;
  }

  private renderCanvasSvgOnly(): void {
    const svg = this.layoutEl.querySelector<SVGSVGElement>('#drafting-grid-svg');
    if (!svg) return;
    const lib = this.dragWorkingLib ?? this.store.getState().library;
    const state = this.store.getState();
    const letter = lib.letters.find((l) => l.id === state.selectedLetterId) ?? lib.letters[0];
    const skeleton = letter
      ? lib.skeletons.find((s) => s.id === letter.skeletonId)
      : lib.skeletons[0];
    const variant =
      skeleton?.variants.find((v) => v.id === state.selectedVariantId) ??
      skeleton?.variants[0];
    const modifier =
      lib.modifiers.find((m) => m.id === this.selectedModifierId) ?? lib.modifiers[0];
    this.populateGridSvg(svg, lib, letter, skeleton, variant, modifier);
  }

  private populateGridSvg(
    svg: SVGSVGElement,
    lib: GlyphLibrary,
    letter: LetterEntry | undefined,
    skeleton: SkeletonSet | undefined,
    variant: SkeletonVariant | undefined,
    modifier: ModifierPreset | undefined,
  ): void {
    const s = 44;
    const isModMode = this.sidebarTab === 'modifiers' && modifier !== undefined;
    const rows = isModMode
      ? lib.gridConfig.rows
      : (skeleton?.rows ?? lib.gridConfig.rows);
    const cols = isModMode
      ? getModifierZoneConfiguredCols(
          modifier,
          this.selectedModifierZone,
          lib.gridConfig.defaultCols,
        )
      : (variant?.cols ?? skeleton?.defaultCols ?? lib.gridConfig.defaultCols);
    const railRow = rows - lib.gridConfig.railRowOffsetFromBottom;
    const subStartRow = railRow >= 0 ? railRow + 1 : rows - 1;

    const width = cols * s;
    const height = rows * s;
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    const parts: string[] = [];

    const renderOpts = this.store.getState().renderOptions;
    const dark = Boolean(renderOpts.darkMode);
    const inkColor = dark ? '#f1f5f9' : '#000000';
    const accentColor = dark ? '#60a5fa' : '#0d47a1';
    const subTintColor = dark ? '#94a3b8' : '#64748b';
    const flagColor = dark ? '#f87171' : '#c62828';
    const gridStroke = dark ? '#2b3648' : '#cbd5e1';
    const coordColor = dark ? '#64748b' : '#94a3b8';

    // Zone tints
    if (!isModMode && this.zones.tickLane && cols > 0) {
      parts.push(
        `<rect x="0" y="0" width="${s}" height="${height}" fill="${accentColor}" fill-opacity="${dark ? '0.1' : '0.06'}" pointer-events="none"/>`,
      );
    }
    if (isModMode && cols > 0) {
      const bodyTop = Math.max(0, railRow - 4);
      const bodyRows = Math.max(1, railRow - bodyTop + 1);
      if (this.selectedModifierZone === 'left') {
        parts.push(
          `<line x1="${width - 2}" y1="0" x2="${width - 2}" y2="${height}" stroke="${accentColor}" stroke-width="4" stroke-opacity="0.7" pointer-events="none"/>`,
        );
      } else if (this.selectedModifierZone === 'right') {
        parts.push(
          `<line x1="2" y1="0" x2="2" y2="${height}" stroke="${accentColor}" stroke-width="4" stroke-opacity="0.7" pointer-events="none"/>`,
        );
      } else {
        parts.push(
          `<rect x="2" y="${bodyTop * s + 2}" width="${width - 4}" height="${bodyRows * s - 4}" fill="${accentColor}" fill-opacity="0.06" stroke="${accentColor}" stroke-width="1.5" stroke-dasharray="4 3" pointer-events="none"/>`,
        );
      }
    }
    if (this.zones.railLane && railRow >= 0 && railRow < rows) {
      parts.push(
        `<rect x="0" y="${railRow * s}" width="${width}" height="${s}" fill="${accentColor}" fill-opacity="${dark ? '0.13' : '0.09'}" pointer-events="none"/>`,
      );
    }
    if (this.zones.subBaseline && subStartRow >= 0 && subStartRow < rows) {
      parts.push(
        `<rect x="0" y="${subStartRow * s}" width="${width}" height="${(rows - subStartRow) * s}" fill="${subTintColor}" fill-opacity="${dark ? '0.12' : '0.08'}" pointer-events="none"/>`,
      );
    }

    const railSameColor = Boolean(renderOpts.railSameColor);
    const defaultRailFill = railSameColor ? inkColor : dark ? '#64748b' : '#78909c';
    const bakedRailFill = railSameColor ? inkColor : dark ? '#94a3b8' : '#334155';

    if (isModMode && modifier) {
      // Show subtle default rail reference
      if (railRow >= 0 && railRow < rows) {
        for (let c = 0; c < cols; c += 1) {
          parts.push(
            cellPolygonSvg(
              'full',
              c * s,
              railRow * s,
              s,
              defaultRailFill,
              railSameColor ? 0.95 : 0.25,
            ),
          );
        }
      }
      const zoneCells = getModifierZoneCells(modifier, this.selectedModifierZone);
      for (const [k, shape] of Object.entries(zoneCells)) {
        const p = parseCellKey(k);
        if (!p || p.row < 0 || p.row >= rows || p.col < 0 || p.col >= cols) continue;
        parts.push(cellPolygonSvg(shape, p.col * s, p.row * s, s, accentColor, 0.9));
      }
    } else if (letter && skeleton && variant) {
      // Rail layer
      if (variant.railCells === undefined) {
        if (railRow >= 0 && railRow < rows) {
          for (let c = 0; c < cols; c += 1) {
            parts.push(
              cellPolygonSvg(
                'full',
                c * s,
                railRow * s,
                s,
                defaultRailFill,
                railSameColor ? 0.95 : this.activeLayer === 'rail' ? 0.85 : 0.45,
              ),
            );
          }
        }
      } else {
        for (const [k, shape] of Object.entries(variant.railCells)) {
          const p = parseCellKey(k);
          if (!p || p.row < 0 || p.row >= rows || p.col < 0 || p.col >= cols) continue;
          parts.push(
            cellPolygonSvg(
              shape,
              p.col * s,
              p.row * s,
              s,
              bakedRailFill,
              railSameColor ? 0.95 : this.activeLayer === 'rail' ? 0.9 : 0.55,
            ),
          );
        }
      }

      // Skeleton layer
      for (const [k, shape] of Object.entries(variant.cells)) {
        const p = parseCellKey(k);
        if (!p || p.row < 0 || p.row >= rows || p.col < 0 || p.col >= cols) continue;
        parts.push(
          cellPolygonSvg(
            shape,
            p.col * s,
            p.row * s,
            s,
            inkColor,
            this.activeLayer === 'skeleton' ? 0.95 : 0.65,
          ),
        );
      }

      // Dots layer (applying dotOffset if defined)
      const dotOffset = letter.dotOffsetsByVariant?.[variant.id];
      const dRow = dotOffset?.dRow ?? 0;
      const dCol = dotOffset?.dCol ?? 0;
      for (const [k, shape] of Object.entries(letter.dots)) {
        const p = parseCellKey(k);
        if (!p) continue;
        const r = p.row + dRow;
        const c = p.col + dCol;
        if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
        parts.push(
          cellPolygonSvg(
            shape,
            c * s,
            r * s,
            s,
            accentColor,
            this.activeLayer === 'dots' ? 0.95 : 0.72,
          ),
        );
      }

      // Highlights layer
      if (variant.highlightCells) {
        for (const [k, shape] of Object.entries(variant.highlightCells)) {
          const p = parseCellKey(k);
          if (!p || p.row < 0 || p.row >= rows || p.col < 0 || p.col >= cols) continue;
          parts.push(
            cellPolygonSvg(
              shape,
              p.col * s,
              p.row * s,
              s,
              flagColor,
              this.activeLayer === 'highlights' ? 0.7 : 0.35,
            ),
          );
        }
      }
    }

    // Gridlines + coordinate labels
    if (this.zones.gridLines) {
      for (let c = 0; c <= cols; c += 1) {
        parts.push(
          `<line x1="${c * s}" y1="0" x2="${c * s}" y2="${height}" stroke="${gridStroke}" stroke-width="1" pointer-events="none"/>`,
        );
      }
      for (let r = 0; r <= rows; r += 1) {
        parts.push(
          `<line x1="0" y1="${r * s}" x2="${width}" y2="${r * s}" stroke="${gridStroke}" stroke-width="1" pointer-events="none"/>`,
        );
      }
    }

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        parts.push(
          `<text x="${c * s + 3}" y="${r * s + 11}" font-family="ui-monospace, monospace" font-size="9" fill="${coordColor}" pointer-events="none">${r},${c}</text>`,
        );
      }
    }

    svg.innerHTML = parts.join('');
  }

  private getCellFromPointerEvent(
    e: PointerEvent,
    svg: SVGSVGElement,
  ): { row: number; col: number } | null {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const vb = svg.viewBox.baseVal;
    const vbW = vb.width || Number(svg.getAttribute('width')) || 1;
    const vbH = vb.height || Number(svg.getAttribute('height')) || 1;
    const x = ((e.clientX - rect.left) / rect.width) * vbW;
    const y = ((e.clientY - rect.top) / rect.height) * vbH;
    const s = 44;
    const col = Math.floor(x / s);
    const row = Math.floor(y / s);
    const cols = Math.round(vbW / s);
    const rows = Math.round(vbH / s);
    if (row < 0 || row >= rows || col < 0 || col >= cols) {
      return null;
    }
    return { row, col };
  }

  private handleCanvasPointerDown(e: PointerEvent, svg: SVGSVGElement): void {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    const cell = this.getCellFromPointerEvent(e, svg);
    if (!cell) return;

    this.isDragging = true;
    this.dragMode = e.button === 2 || this.eraseToolActive ? 'erase' : 'paint';
    this.dragDirty = false;
    this.lastDragCellKey = null;
    this.dragWorkingLib = structuredClone(this.store.getState().library);

    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic PointerEvent without active pointerId
    }

    this.applyCellEditToDraft(cell.row, cell.col);
  }

  private handleCanvasPointerMove(e: PointerEvent, svg: SVGSVGElement): void {
    if (!this.isDragging || !this.dragWorkingLib) return;
    const cell = this.getCellFromPointerEvent(e, svg);
    if (!cell) return;
    this.applyCellEditToDraft(cell.row, cell.col);
  }

  private handleWindowPointerUp = (): void => {
    if (!this.isDragging) return;
    this.isDragging = false;
    const finishedLib = this.dragWorkingLib;
    const wasDirty = this.dragDirty;
    this.dragWorkingLib = null;
    this.dragDirty = false;
    this.lastDragCellKey = null;

    if (wasDirty && finishedLib) {
      this.store.commitLibrary(finishedLib);
    }
  };

  private applyCellEditToDraft(row: number, col: number): void {
    if (!this.dragWorkingLib) return;
    const key = cellKey(row, col);
    if (this.lastDragCellKey === key) return;
    this.lastDragCellKey = key;

    const lib = this.dragWorkingLib;
    const state = this.store.getState();

    if (this.sidebarTab === 'modifiers') {
      const mod = lib.modifiers.find((m) => m.id === this.selectedModifierId);
      if (!mod) return;
      const zone = this.selectedModifierZone;
      const ensureZoneMap = (): CellMap => {
        if (zone === 'left') {
          mod.leftCells ??= {};
          mod.leftCols ??= getModifierZoneConfiguredCols(mod, 'left', lib.gridConfig.defaultCols);
          return mod.leftCells;
        }
        if (zone === 'right') {
          mod.rightCells ??= {};
          mod.rightCols ??= getModifierZoneConfiguredCols(mod, 'right', lib.gridConfig.defaultCols);
          return mod.rightCells;
        }
        mod.middleCells ??= mod.cells ? structuredClone(mod.cells) : {};
        mod.middleCols ??= getModifierZoneConfiguredCols(mod, 'middle', lib.gridConfig.defaultCols);
        return mod.middleCells;
      };
      const targetMap = ensureZoneMap();
      if (this.dragMode === 'paint') {
        if (targetMap[key] !== this.activeBrush) {
          targetMap[key] = this.activeBrush;
          this.dragDirty = true;
        }
      } else if (key in targetMap) {
        delete targetMap[key];
        this.dragDirty = true;
      }
      if (this.dragDirty) {
        this.renderCanvasSvgOnly();
      }
      return;
    }

    const letter = lib.letters.find((l) => l.id === state.selectedLetterId);
    const skeleton = letter
      ? lib.skeletons.find((s) => s.id === letter.skeletonId)
      : undefined;
    const variant =
      skeleton?.variants.find((v) => v.id === state.selectedVariantId) ??
      skeleton?.variants[0];
    if (!letter || !skeleton || !variant) return;

    if (this.activeLayer === 'skeleton') {
      if (this.dragMode === 'paint') {
        if (variant.cells[key] !== this.activeBrush) {
          variant.cells[key] = this.activeBrush;
          this.dragDirty = true;
        }
      } else if (key in variant.cells) {
        delete variant.cells[key];
        this.dragDirty = true;
      }
    } else if (this.activeLayer === 'dots') {
      const dotOffset = letter.dotOffsetsByVariant?.[variant.id];
      const dRow = dotOffset?.dRow ?? 0;
      const dCol = dotOffset?.dCol ?? 0;
      const targetR = row - dRow;
      const targetC = col - dCol;
      if (targetR < 0 || targetC < 0) return;
      const dotKey = cellKey(targetR, targetC);
      if (this.dragMode === 'paint') {
        if (letter.dots[dotKey] !== this.activeBrush) {
          letter.dots[dotKey] = this.activeBrush;
          this.dragDirty = true;
        }
      } else if (dotKey in letter.dots) {
        delete letter.dots[dotKey];
        this.dragDirty = true;
      }
    } else if (this.activeLayer === 'rail') {
      // CRITICAL INVARIANT: Initialize railCells across 0 .. baseCols - 1 at railRow if undefined
      if (variant.railCells === undefined) {
        const rows = skeleton.rows ?? lib.gridConfig.rows;
        const railRow = rows - lib.gridConfig.railRowOffsetFromBottom;
        const baseCols =
          variant.cols ?? skeleton.defaultCols ?? lib.gridConfig.defaultCols;
        const initialized: CellMap = {};
        if (railRow >= 0 && railRow < rows) {
          for (let c = 0; c < baseCols; c += 1) {
            initialized[cellKey(railRow, c)] = 'full';
          }
        }
        variant.railCells = initialized;
        this.dragDirty = true;
      }

      if (this.dragMode === 'paint') {
        if (variant.railCells[key] !== this.activeBrush) {
          variant.railCells[key] = this.activeBrush;
          this.dragDirty = true;
        }
      } else if (key in variant.railCells) {
        delete variant.railCells[key];
        this.dragDirty = true;
      }
    } else if (this.activeLayer === 'highlights') {
      if (this.dragMode === 'paint') {
        variant.highlightCells = variant.highlightCells ?? {};
        if (variant.highlightCells[key] !== this.activeBrush) {
          variant.highlightCells[key] = this.activeBrush;
          this.dragDirty = true;
        }
      } else if (variant.highlightCells && key in variant.highlightCells) {
        delete variant.highlightCells[key];
        if (Object.keys(variant.highlightCells).length === 0) {
          delete variant.highlightCells;
        }
        this.dragDirty = true;
      }
    }

    if (this.dragDirty) {
      this.renderCanvasSvgOnly();
    }
  }

  private buildRightPanel(
    lib: GlyphLibrary,
    letter: LetterEntry | undefined,
    skeleton: SkeletonSet | undefined,
    variant: SkeletonVariant | undefined,
  ): HTMLElement {
    const aside = document.createElement('aside');
    aside.className = 'panel editor-right-panel';
    aside.setAttribute('aria-label', 'Variants and live preview');

    const header = document.createElement('div');
    header.className = 'panel-header';
    const h2 = document.createElement('h2');
    h2.textContent = 'Variants & Preview';
    header.appendChild(h2);
    aside.appendChild(header);

    const body = document.createElement('div');
    body.className = 'panel-body';

    if (!letter || !skeleton || !variant) {
      const empty = document.createElement('p');
      empty.textContent = 'Select a letter to inspect variants.';
      body.appendChild(empty);
      aside.appendChild(body);
      return aside;
    }

    // 1. Variants card
    const varCard = document.createElement('div');
    varCard.className = 'subcard';
    const varTitle = document.createElement('h3');
    varTitle.className = 'subcard-title';
    varTitle.textContent = `Variants (${skeleton.variants.length})`;
    varCard.appendChild(varTitle);

    const tabs = document.createElement('div');
    tabs.className = 'variant-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Skeleton variants');

    skeleton.variants.forEach((v) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'variant-tab';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(v.id === variant.id));
      btn.textContent = v.name;
      if (v.flagged) {
        const dot = document.createElement('span');
        dot.className = 'variant-tab-flag';
        dot.setAttribute('aria-label', 'Flagged');
        btn.appendChild(dot);
      }
      btn.addEventListener('click', () => {
        this.store.selectVariant(v.id);
      });
      tabs.appendChild(btn);
    });
    varCard.appendChild(tabs);

    const varActions = document.createElement('div');
    varActions.className = 'variant-actions-grid';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-sm';
    addBtn.textContent = '+ Add';
    addBtn.addEventListener('click', () => this.openVariantDialog('add', skeleton, variant));

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'btn btn-sm';
    dupBtn.textContent = 'Duplicate';
    dupBtn.addEventListener('click', () => {
      const next = duplicateVariant(lib, skeleton.id, variant.id);
      const updatedSkel = next.skeletons.find((s) => s.id === skeleton.id);
      const added = updatedSkel?.variants[updatedSkel.variants.length - 1];
      this.store.commitLibrary(next);
      if (added) this.store.selectVariant(added.id);
      this.announce(`Duplicated variant "${variant.name}"`);
    });

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'btn btn-sm';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', () =>
      this.openVariantDialog('rename', skeleton, variant),
    );

    const idx = skeleton.variants.findIndex((v) => v.id === variant.id);
    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.className = 'btn btn-sm';
    upBtn.textContent = 'Move Up';
    upBtn.disabled = idx <= 0;
    upBtn.addEventListener('click', () => {
      if (idx <= 0) return;
      const ids = skeleton.variants.map((v) => v.id);
      const tmp = ids[idx - 1]!;
      ids[idx - 1] = ids[idx]!;
      ids[idx] = tmp;
      this.store.commitLibrary(reorderVariants(lib, skeleton.id, ids));
    });

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.className = 'btn btn-sm';
    downBtn.textContent = 'Move Down';
    downBtn.disabled = idx < 0 || idx >= skeleton.variants.length - 1;
    downBtn.addEventListener('click', () => {
      if (idx < 0 || idx >= skeleton.variants.length - 1) return;
      const ids = skeleton.variants.map((v) => v.id);
      const tmp = ids[idx + 1]!;
      ids[idx + 1] = ids[idx]!;
      ids[idx] = tmp;
      this.store.commitLibrary(reorderVariants(lib, skeleton.id, ids));
    });

    const flagBtn = document.createElement('button');
    flagBtn.type = 'button';
    flagBtn.className = 'btn btn-sm btn-flag';
    flagBtn.setAttribute('aria-pressed', String(Boolean(variant.flagged)));
    flagBtn.textContent = variant.flagged ? 'Flagged Red' : 'Flag Red';
    flagBtn.addEventListener('click', () => {
      this.store.commitLibrary(toggleVariantFlag(lib, skeleton.id, variant.id));
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm';
    delBtn.textContent = 'Delete';
    delBtn.disabled = skeleton.variants.length <= 1;
    delBtn.title =
      skeleton.variants.length <= 1
        ? 'Cannot delete the last remaining variant'
        : 'Delete active variant';
    delBtn.addEventListener('click', () => {
      try {
        this.store.commitLibrary(deleteVariant(lib, skeleton.id, variant.id));
        this.announce(`Deleted variant "${variant.name}"`);
      } catch (err) {
        this.announce(err instanceof Error ? err.message : String(err));
      }
    });

    varActions.append(addBtn, dupBtn, renameBtn, upBtn, downBtn, flagBtn, delBtn);
    varCard.appendChild(varActions);

    // Flag note input
    const noteWrap = document.createElement('div');
    const noteLbl = document.createElement('label');
    noteLbl.className = 'field-label';
    noteLbl.htmlFor = 'variant-flag-note';
    noteLbl.textContent = 'Flag Note';
    const noteInput = document.createElement('input');
    noteInput.id = 'variant-flag-note';
    noteInput.type = 'text';
    noteInput.className = 'input';
    noteInput.style.width = '100%';
    noteInput.placeholder = 'Optional review note for flagged variant…';
    noteInput.value = variant.flagNote ?? '';
    noteInput.addEventListener('change', () => {
      const next = toggleVariantFlag(
        lib,
        skeleton.id,
        variant.id,
        Boolean(variant.flagged),
        noteInput.value,
      );
      this.store.commitLibrary(next);
      this.announce('Saved variant flag note');
    });
    noteWrap.append(noteLbl, noteInput);
    varCard.appendChild(noteWrap);
    body.appendChild(varCard);

    // 2. Prominent Orthographic Base (C-a) Preview
    const caCard = document.createElement('div');
    caCard.className = 'subcard';
    const caHead = document.createElement('div');
    caHead.className = 'specimen-card-header';
    caHead.innerHTML =
      `<h3 class="subcard-title">Orthographic Base (C-a)</h3>` +
      `<span class="badge badge-blueprint">${escapeHtml(letter.baseLabel)} · /${escapeHtml(letter.label)}/</span>`;
    caCard.appendChild(caHead);

    const caRow = document.createElement('div');
    caRow.className = 'ca-preview-row';
    const caSvgBox = document.createElement('div');
    caSvgBox.className = 'svg-preview-box';
    const renderOpts = this.store.getState().renderOptions;
    try {
      const caTile = composeLetterTile(
        lib,
        { letterId: letter.id, variantId: variant.id, modifiers: [] },
        { ...renderOpts, showCaBase: true, cellSize: 16 },
      );
      caSvgBox.innerHTML = renderTileSvg(caTile, {
        ...renderOpts,
        showCaBase: true,
        cellSize: 16,
      });
    } catch (err) {
      caSvgBox.textContent = err instanceof Error ? err.message : String(err);
    }

    const caRefUrl = getReferenceGlyphUrl(letter.id, letter.baseLabel);
    if (caRefUrl) {
      const refBox = document.createElement('div');
      refBox.className = 'item-ref-glyph';
      refBox.title = `Chakobsa orthography reference (${letter.baseLabel})`;
      const img = document.createElement('img');
      img.className = 'chakobsa-ref-img';
      img.src = caRefUrl;
      img.alt = `${letter.baseLabel} Chakobsa glyph`;
      refBox.appendChild(img);
      caRow.append(refBox, caSvgBox);
    } else {
      caRow.appendChild(caSvgBox);
    }

    const peers = getLettersForSkeleton(lib, skeleton.id);
    const caMeta = document.createElement('div');
    caMeta.className = 'specimen-card-meta';
    caMeta.innerHTML =
      `<span>Set: <strong>${escapeHtml(skeleton.name)}</strong></span>` +
      `<span>Shared with: ${escapeHtml(peers.map((p) => p.baseLabel).join(', '))}</span>` +
      `<span>Dots: ${Object.keys(letter.dots).length} cell(s)</span>`;

    caRow.appendChild(caMeta);
    caCard.appendChild(caRow);
    body.appendChild(caCard);

    // 3. Instant Composition Tester
    const testerCard = document.createElement('div');
    testerCard.className = 'subcard';
    const testerHead = document.createElement('div');
    testerHead.className = 'specimen-card-header';
    const testerTitle = document.createElement('h3');
    testerTitle.className = 'subcard-title';
    testerTitle.textContent = 'Composition Tester';

    const isFinalSelected = this.tester.vowel === '#';
    const token: PhraseToken = {
      letterId: letter.id,
      variantId: variant.id,
      modifiers: this.tester.vowel && !isFinalSelected ? [this.tester.vowel] : [],
      finalMark: isFinalSelected || undefined,
      geminate: this.tester.geminate ? 3 : undefined,
      dropDot: this.tester.dropDot || undefined,
    };

    const tokenCode = document.createElement('span');
    tokenCode.className = 'badge';
    tokenCode.textContent = serializeToken(token);
    testerHead.append(testerTitle, tokenCode);
    testerCard.appendChild(testerHead);

    const testerControls = document.createElement('div');
    testerControls.className = 'tester-controls';

    // Vowel / Final # select
    const vowelWrap = document.createElement('div');
    vowelWrap.style.gridColumn = '1 / -1';
    const vowelLbl = document.createElement('label');
    vowelLbl.className = 'field-label';
    vowelLbl.htmlFor = 'tester-vowel-select';
    vowelLbl.textContent = 'Vowel / Final';
    const vowelSelect = document.createElement('select');
    vowelSelect.id = 'tester-vowel-select';
    vowelSelect.className = 'select';
    vowelSelect.style.width = '100%';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '(bare skeleton)';
    noneOpt.selected = this.tester.vowel === '';
    vowelSelect.appendChild(noneOpt);
    const vowelAndFinalMods = lib.modifiers.filter(
      (m) => m.category === 'vowel' || m.category === 'final',
    );
    for (const mod of vowelAndFinalMods) {
      const opt = document.createElement('option');
      opt.value = mod.tokenKey;
      opt.textContent = mod.tokenKey === '#' ? '# — Final #' : `${mod.tokenKey} — ${mod.label}`;
      opt.selected = this.tester.vowel === mod.tokenKey;
      vowelSelect.appendChild(opt);
    }
    if (!vowelAndFinalMods.some((m) => m.tokenKey === '#')) {
      const finalOpt = document.createElement('option');
      finalOpt.value = '#';
      finalOpt.textContent = '# — Final #';
      finalOpt.selected = this.tester.vowel === '#';
      vowelSelect.appendChild(finalOpt);
    }
    vowelSelect.addEventListener('change', () => {
      this.tester.vowel = vowelSelect.value;
      this.render();
    });
    vowelWrap.append(vowelLbl, vowelSelect);

    // Geminate checkbox (^3)
    const gemCheckLbl = document.createElement('label');
    gemCheckLbl.className = 'checkbox-label';
    const gemCb = document.createElement('input');
    gemCb.type = 'checkbox';
    gemCb.checked = this.tester.geminate;
    gemCb.addEventListener('change', () => {
      this.tester.geminate = gemCb.checked;
      this.render();
    });
    gemCheckLbl.append(gemCb, document.createTextNode('Geminate (^3)'));

    const dropCheckLbl = document.createElement('label');
    dropCheckLbl.className = 'checkbox-label';
    const dropCb = document.createElement('input');
    dropCb.type = 'checkbox';
    dropCb.checked = this.tester.dropDot;
    dropCb.addEventListener('change', () => {
      this.tester.dropDot = dropCb.checked;
      this.render();
    });
    dropCheckLbl.append(dropCb, document.createTextNode('Drop Dot !'));

    testerControls.append(vowelWrap, gemCheckLbl, dropCheckLbl);
    testerCard.appendChild(testerControls);

    const testerSvgBox = document.createElement('div');
    testerSvgBox.className = 'svg-preview-box';
    try {
      const testOpts = {
        ...renderOpts,
        proportional: renderOpts.proportional !== false,
        showCaBase: false,
        cellSize: 18,
      };
      const composed = composeLetterTile(lib, token, testOpts);
      testerSvgBox.innerHTML = renderTileSvg(composed, testOpts);
    } catch (err) {
      testerSvgBox.textContent = err instanceof Error ? err.message : String(err);
    }
    testerCard.appendChild(testerSvgBox);
    body.appendChild(testerCard);

    aside.appendChild(body);
    return aside;
  }

  private openCombineDialog(): void {
    const lib = this.store.getState().library;
    const activeId = this.store.getState().selectedLetterId;
    const selectedIds = new Set<string>(activeId ? [activeId] : []);

    this.combineDialog.innerHTML =
      `<form method="dialog" class="dialog-inner">` +
      `<div class="dialog-header">` +
      `<h1 id="combine-dialog-title">Combine Letters onto Shared Rasm</h1>` +
      `<button type="button" class="btn btn-sm" id="combine-close-x" aria-label="Close dialog">×</button>` +
      `</div>` +
      `<div class="dialog-body">` +
      `<p class="mono" style="margin:0;font-size:11px;color:var(--text-muted)">Select 2 or more letters to share one skeleton while preserving each letter's distinct dots.</p>` +
      `<div class="combine-list" id="combine-letter-checks"></div>` +
      `<div>` +
      `<label class="field-label" for="combine-base-select">Base Skeleton Source</label>` +
      `<select class="select" id="combine-base-select" style="width:100%"></select>` +
      `</div>` +
      `<div class="alert-banner" id="combine-error" role="alert" hidden></div>` +
      `</div>` +
      `<div class="dialog-footer">` +
      `<button type="button" class="btn" id="combine-cancel-btn">Cancel</button>` +
      `<button type="submit" class="btn btn-primary" autofocus>Combine Selected</button>` +
      `</div>` +
      `</form>`;

    const checksWrap = this.combineDialog.querySelector('#combine-letter-checks')!;
    const baseSelect = this.combineDialog.querySelector<HTMLSelectElement>('#combine-base-select')!;
    const errorEl = this.combineDialog.querySelector<HTMLDivElement>('#combine-error')!;

    const refreshBaseSelect = () => {
      const prev = baseSelect.value;
      baseSelect.innerHTML = '';
      const chosen = lib.letters.filter((l) => selectedIds.has(l.id));
      const sourceList = chosen.length > 0 ? chosen : lib.letters;
      for (const l of sourceList) {
        const skel = lib.skeletons.find((s) => s.id === l.skeletonId);
        const opt = document.createElement('option');
        opt.value = l.skeletonId;
        opt.textContent = `${l.baseLabel} (${l.id}) — ${skel?.name ?? l.skeletonId}`;
        baseSelect.appendChild(opt);
      }
      if (Array.from(baseSelect.options).some((o) => o.value === prev)) {
        baseSelect.value = prev;
      }
    };

    for (const l of lib.letters) {
      const lbl = document.createElement('label');
      lbl.className = 'combine-option';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = l.id;
      cb.checked = selectedIds.has(l.id);
      cb.addEventListener('change', () => {
        if (cb.checked) selectedIds.add(l.id);
        else selectedIds.delete(l.id);
        refreshBaseSelect();
      });
      lbl.append(cb, document.createTextNode(`${l.baseLabel} (${l.id})`));
      checksWrap.appendChild(lbl);
    }

    refreshBaseSelect();

    const closeBtn = this.combineDialog.querySelector('#combine-close-x')!;
    const cancelBtn = this.combineDialog.querySelector('#combine-cancel-btn')!;
    closeBtn.addEventListener('click', () => this.combineDialog.close('cancel'));
    cancelBtn.addEventListener('click', () => this.combineDialog.close('cancel'));

    const form = this.combineDialog.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const ids = Array.from(selectedIds);
      if (ids.length < 2) {
        errorEl.hidden = false;
        errorEl.textContent = 'Select at least 2 letters to combine.';
        return;
      }
      try {
        const next = combineLetters(lib, ids, baseSelect.value);
        this.store.commitLibrary(next);
        this.combineDialog.returnValue = '';
        this.combineDialog.close();
        this.announce(`Combined ${ids.length} letters onto shared rasm`);
      } catch (err) {
        errorEl.hidden = false;
        errorEl.textContent = err instanceof Error ? err.message : String(err);
      }
    });

    this.combineDialog.showModal();
  }

  private openNewLetterDialog(): void {
    const lib = this.store.getState().library;

    this.newLetterDialog.innerHTML =
      `<form method="dialog" class="dialog-inner" novalidate>` +
      `<div class="dialog-header">` +
      `<h1 id="new-letter-dialog-title">New Chakobsa Letter</h1>` +
      `<button type="button" class="btn btn-sm" id="nl-close-x" aria-label="Close dialog">×</button>` +
      `</div>` +
      `<div class="dialog-body">` +
      `<div>` +
      `<label class="field-label" for="nl-id">Letter ID (notation key, required)</label>` +
      `<span id="nl-id-hint" class="mono" style="display:block;font-size:11px;color:var(--text-muted);margin-bottom:4px">Matches ^[A-Za-z0-9_']+$ (e.g. g, th, q)</span>` +
      `<input class="input" id="nl-id" type="text" required pattern="^[A-Za-z0-9_']+$" autocorrect="off" autocapitalize="none" spellcheck="false" aria-describedby="nl-id-hint nl-error" style="width:100%" autofocus>` +
      `</div>` +
      `<div>` +
      `<label class="field-label" for="nl-label">Phoneme Label (required)</label>` +
      `<input class="input" id="nl-label" type="text" required placeholder="e.g. g" style="width:100%">` +
      `</div>` +
      `<div>` +
      `<label class="field-label" for="nl-base-label">Orthographic C-a Base Label (required)</label>` +
      `<input class="input" id="nl-base-label" type="text" required placeholder="e.g. Ga" style="width:100%">` +
      `</div>` +
      `<div>` +
      `<label class="field-label" for="nl-kind">Skeleton Kind</label>` +
      `<select class="select" id="nl-kind" style="width:100%">` +
      `<option value="consonant">consonant (auto C-a base)</option>` +
      `<option value="anchor">anchor (standalone vowel/glottal)</option>` +
      `</select>` +
      `</div>` +
      `<div class="alert-banner" id="nl-error" role="alert" hidden></div>` +
      `</div>` +
      `<div class="dialog-footer">` +
      `<button type="button" class="btn" id="nl-cancel-btn">Cancel</button>` +
      `<button type="submit" class="btn btn-primary">Create Letter</button>` +
      `</div>` +
      `</form>`;

    const idInput = this.newLetterDialog.querySelector<HTMLInputElement>('#nl-id')!;
    const labelInput = this.newLetterDialog.querySelector<HTMLInputElement>('#nl-label')!;
    const baseInput = this.newLetterDialog.querySelector<HTMLInputElement>('#nl-base-label')!;
    const kindSelect = this.newLetterDialog.querySelector<HTMLSelectElement>('#nl-kind')!;
    const errorEl = this.newLetterDialog.querySelector<HTMLDivElement>('#nl-error')!;

    this.newLetterDialog.querySelector('#nl-close-x')!.addEventListener('click', () => {
      this.newLetterDialog.close('cancel');
    });
    this.newLetterDialog.querySelector('#nl-cancel-btn')!.addEventListener('click', () => {
      this.newLetterDialog.close('cancel');
    });

    const form = this.newLetterDialog.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = idInput.value.trim();
      const label = labelInput.value.trim();
      const baseLabel = baseInput.value.trim();
      const kind = kindSelect.value === 'anchor' ? 'anchor' : 'consonant';

      idInput.removeAttribute('aria-invalid');
      labelInput.removeAttribute('aria-invalid');
      baseInput.removeAttribute('aria-invalid');

      if (!/^[A-Za-z0-9_']+$/.test(id)) {
        idInput.setAttribute('aria-invalid', 'true');
        errorEl.hidden = false;
        errorEl.textContent = "Letter ID must match ^[A-Za-z0-9_']+$ (no spaces or symbols).";
        idInput.focus();
        return;
      }
      if (lib.letters.some((l) => l.id === id)) {
        idInput.setAttribute('aria-invalid', 'true');
        errorEl.hidden = false;
        errorEl.textContent = `Letter ID "${id}" already exists.`;
        idInput.focus();
        return;
      }
      if (!label) {
        labelInput.setAttribute('aria-invalid', 'true');
        errorEl.hidden = false;
        errorEl.textContent = 'Phoneme Label is required.';
        labelInput.focus();
        return;
      }
      if (!baseLabel) {
        baseInput.setAttribute('aria-invalid', 'true');
        errorEl.hidden = false;
        errorEl.textContent = 'Orthographic C-a Base Label is required.';
        baseInput.focus();
        return;
      }

      const nextLib = structuredClone(lib);
      const skeletonId = makeUniqueLetterSkeletonId(nextLib, id);
      nextLib.skeletons.push({
        id: skeletonId,
        name: `${label} Rasm`,
        kind,
        variants: [
          {
            id: 'default',
            name: 'Default',
            cells: {},
          },
        ],
      });
      nextLib.letters.push({
        id,
        label,
        baseLabel,
        skeletonId,
        dots: {},
      });

      this.store.commitLibrary(nextLib);
      this.store.selectLetter(id);
      this.newLetterDialog.returnValue = '';
      this.newLetterDialog.close();
      this.announce(`Created letter "${baseLabel}" (${id})`);
    });

    this.newLetterDialog.showModal();
  }

  private openVariantDialog(
    mode: 'add' | 'rename',
    skeleton: SkeletonSet,
    variant: SkeletonVariant,
  ): void {
    this.variantDialogMode = mode;
    const lib = this.store.getState().library;
    const title = mode === 'add' ? 'Add Skeleton Variant' : 'Rename Variant';

    this.variantDialog.innerHTML =
      `<form method="dialog" class="dialog-inner" novalidate>` +
      `<div class="dialog-header">` +
      `<h1 id="variant-dialog-title">${title}</h1>` +
      `<button type="button" class="btn btn-sm" id="vd-close-x" aria-label="Close dialog">×</button>` +
      `</div>` +
      `<div class="dialog-body">` +
      `<div>` +
      `<label class="field-label" for="vd-name">Variant Name</label>` +
      `<input class="input" id="vd-name" type="text" required style="width:100%" value="${mode === 'rename' ? escapeHtml(variant.name) : ''}" placeholder="e.g. Initial Swash" autofocus>` +
      `</div>` +
      (mode === 'add'
        ? `<label class="checkbox-label"><input type="checkbox" id="vd-clone" checked> Clone cells from "${escapeHtml(variant.name)}"</label>`
        : '') +
      `<div class="alert-banner" id="vd-error" role="alert" hidden></div>` +
      `</div>` +
      `<div class="dialog-footer">` +
      `<button type="button" class="btn" id="vd-cancel-btn">Cancel</button>` +
      `<button type="submit" class="btn btn-primary">${mode === 'add' ? 'Add Variant' : 'Save Name'}</button>` +
      `</div>` +
      `</form>`;

    const nameInput = this.variantDialog.querySelector<HTMLInputElement>('#vd-name')!;
    const errorEl = this.variantDialog.querySelector<HTMLDivElement>('#vd-error')!;

    this.variantDialog.querySelector('#vd-close-x')!.addEventListener('click', () => {
      this.variantDialog.close('cancel');
    });
    this.variantDialog.querySelector('#vd-cancel-btn')!.addEventListener('click', () => {
      this.variantDialog.close('cancel');
    });

    const form = this.variantDialog.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      if (!name) {
        nameInput.setAttribute('aria-invalid', 'true');
        errorEl.hidden = false;
        errorEl.textContent = 'Variant name cannot be empty.';
        nameInput.focus();
        return;
      }

      try {
        if (this.variantDialogMode === 'add') {
          const cloneCb = this.variantDialog.querySelector<HTMLInputElement>('#vd-clone');
          const next = addVariant(
            lib,
            skeleton.id,
            name,
            cloneCb?.checked ? variant.id : undefined,
          );
          const updatedSkel = next.skeletons.find((s) => s.id === skeleton.id);
          const added = updatedSkel?.variants[updatedSkel.variants.length - 1];
          this.store.commitLibrary(next);
          if (added) {
            this.store.selectVariant(added.id);
          }
          this.announce(`Added variant "${name}"`);
        } else {
          const next = renameVariant(lib, skeleton.id, variant.id, name);
          this.store.commitLibrary(next);
          this.announce(`Renamed variant to "${name}"`);
        }
        this.variantDialog.returnValue = '';
        this.variantDialog.close();
      } catch (err) {
        errorEl.hidden = false;
        errorEl.textContent = err instanceof Error ? err.message : String(err);
      }
    });

    this.variantDialog.showModal();
  }
}
