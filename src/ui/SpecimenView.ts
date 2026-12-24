import { getModifierReferenceGlyphUrl, getReferenceGlyphUrl } from '../data/referenceGlyphs';
import {
  buildSpecimenToken,
  composeLetterTile,
  composeModifierZonePreview,
} from '../engine/composer';
import { serializeToken } from '../engine/parser';
import { getLettersForSkeleton, getModifierTotalCellCount } from '../model/skeletonSets';
import {
  parseCellKey,
  type CellShape,
  type DotDisplayMode,
  type GlyphLibrary,
  type ModifierPreset,
  type RailDisplayMode,
  type RenderOptions,
  type SpecimenFilter,
} from '../model/types';
import { downloadSvg, exportPng } from '../render/exporters';
import { renderSpecimenSvg, renderTileSvg } from '../render/svgRenderer';
import type { Store } from '../state/store';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseSvgDimensions(svg: string): { width: number; height: number } {
  const wMatch = /\bwidth="([0-9.]+)"/.exec(svg);
  const hMatch = /\bheight="([0-9.]+)"/.exec(svg);
  return {
    width: wMatch?.[1] ? Number(wMatch[1]) : 640,
    height: hMatch?.[1] ? Number(hMatch[1]) : 480,
  };
}

function renderModifierPreviewSvg(
  lib: GlyphLibrary,
  mod: ModifierPreset,
  railSameColor = false,
  darkMode = false,
): string {
  const s = 13;
  const preview = composeModifierZonePreview(lib, mod);
  const { rows, cols, railRow, placeholderStartCol, placeholderCols, cells } = preview;
  const w = cols * s;
  const h = rows * s;

  const railFill = railSameColor
    ? darkMode
      ? '#f1f5f9'
      : '#000000'
    : darkMode
      ? '#64748b'
      : '#78909c';
  const skelGuideStroke = darkMode ? '#475569' : '#94a3b8';
  const skelGuideFill = darkMode ? '#334155' : '#cbd5e1';
  const gridLine = darkMode ? '#2b3648' : '#e2e6ea';
  const modFill = darkMode ? '#60a5fa' : '#0d47a1';

  const parts: string[] = [];
  // Subtle grid, rail & placeholder glyph box context
  parts.push(
    `<rect x="0" y="${railRow * s}" width="${w}" height="${s}" fill="${railFill}" fill-opacity="${railSameColor ? '0.95' : '0.28'}"/>`,
  );
  const bodyTopRow = Math.max(0, railRow - 4);
  const bodyRows = Math.max(1, railRow - bodyTopRow + 1);
  parts.push(
    `<rect x="${placeholderStartCol * s + 1}" y="${bodyTopRow * s + 1}" width="${placeholderCols * s - 2}" height="${bodyRows * s - 2}" fill="${skelGuideFill}" fill-opacity="0.18" stroke="${skelGuideStroke}" stroke-width="1" stroke-dasharray="3 2"/>`,
  );
  for (let c = 0; c <= cols; c += 1) {
    parts.push(
      `<line x1="${c * s}" y1="0" x2="${c * s}" y2="${h}" stroke="${gridLine}" stroke-width="1"/>`,
    );
  }
  for (let r = 0; r <= rows; r += 1) {
    parts.push(
      `<line x1="0" y1="${r * s}" x2="${w}" y2="${r * s}" stroke="${gridLine}" stroke-width="1"/>`,
    );
  }

  const shapeSvg = (shape: CellShape, x: number, y: number): string => {
    if (shape === 'full') {
      return `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${modFill}"/>`;
    }
    const pts =
      shape === 'tl'
        ? `${x},${y} ${x + s},${y} ${x},${y + s}`
        : shape === 'tr'
          ? `${x},${y} ${x + s},${y} ${x + s},${y + s}`
          : shape === 'br'
            ? `${x + s},${y} ${x + s},${y + s} ${x},${y + s}`
            : `${x},${y} ${x},${y + s} ${x + s},${y + s}`;
    return `<polygon points="${pts}" fill="${modFill}"/>`;
  };

  for (const [k, shape] of Object.entries(cells)) {
    const p = parseCellKey(k);
    if (!p || p.row < 0 || p.row >= rows || p.col < 0 || p.col >= cols) continue;
    parts.push(shapeSvg(shape, p.col * s, p.row * s));
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${escapeHtml(mod.label)}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${parts.join('')}</svg>`;
}

export class SpecimenView {
  private readonly container: HTMLElement;
  private readonly store: Store;
  private activeFilter: SpecimenFilter = 'all';
  private selectedVowel: string;
  private exportScale: 1 | 2 | 3 | 4 = 2;
  private cleanExport = true;
  private onStatus?: (msg: string) => void;

  constructor(container: HTMLElement, store: Store, onStatus?: (msg: string) => void) {
    this.container = container;
    this.store = store;
    this.onStatus = onStatus;
    this.selectedVowel = store.getState().renderOptions.showCaBase !== false ? 'a' : '';
    this.render();
  }

  private announce(msg: string): void {
    this.onStatus?.(msg);
  }

  render(): void {
    const state = this.store.getState();
    const lib = state.library;
    const renderOptions = state.renderOptions;

    if (
      this.selectedVowel !== '' &&
      this.selectedVowel !== '#' &&
      !lib.modifiers.some((m) => m.tokenKey === this.selectedVowel)
    ) {
      this.selectedVowel = renderOptions.showCaBase !== false ? 'a' : '';
    }

    const root = document.createElement('div');

    // Controls Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar-bar';

    const leftControls = document.createElement('div');
    leftControls.className = 'tool-group';
    leftControls.style.gap = '10px';

    // Vowel / Final select (supports bare skeleton, C-a base, vowels, and # final)
    const vowelField = document.createElement('div');
    vowelField.className = 'inline-field';
    const vowelLbl = document.createElement('label');
    vowelLbl.htmlFor = 'specimen-vowel-select';
    vowelLbl.textContent = 'Vowel / Final';
    const vowelSelect = document.createElement('select');
    vowelSelect.id = 'specimen-vowel-select';
    vowelSelect.className = 'select';

    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = '(bare skeleton)';
    noneOpt.selected = this.selectedVowel === '';
    vowelSelect.appendChild(noneOpt);

    const vowelAndFinalMods = lib.modifiers.filter(
      (m) => m.category === 'vowel' || m.category === 'final',
    );
    for (const mod of vowelAndFinalMods) {
      const opt = document.createElement('option');
      opt.value = mod.tokenKey;
      opt.textContent = mod.tokenKey === '#' ? '# — Final #' : `${mod.tokenKey} — ${mod.label}`;
      opt.selected = this.selectedVowel === mod.tokenKey;
      vowelSelect.appendChild(opt);
    }
    if (!vowelAndFinalMods.some((m) => m.tokenKey === '#')) {
      const finalOpt = document.createElement('option');
      finalOpt.value = '#';
      finalOpt.textContent = '# — Final #';
      finalOpt.selected = this.selectedVowel === '#';
      vowelSelect.appendChild(finalOpt);
    }
    vowelSelect.addEventListener('change', () => {
      this.selectedVowel = vowelSelect.value;
      if (this.selectedVowel === '') {
        this.store.updateRenderOptions({ showCaBase: false });
      } else if (this.selectedVowel === 'a') {
        this.store.updateRenderOptions({ showCaBase: true });
      } else {
        this.render();
      }
    });
    vowelField.append(vowelLbl, vowelSelect);
    leftControls.appendChild(vowelField);

    // Filter select
    const filterField = document.createElement('div');
    filterField.className = 'inline-field';
    const filterLbl = document.createElement('label');
    filterLbl.htmlFor = 'specimen-filter-select';
    filterLbl.textContent = 'Filter';
    const filterSelect = document.createElement('select');
    filterSelect.id = 'specimen-filter-select';
    filterSelect.className = 'select';
    for (const optDef of [
      { v: 'all', l: 'All' },
      { v: 'flagged', l: 'Flagged Only' },
      { v: 'shared', l: 'Shared Sets' },
      { v: 'variants', l: 'Variants' },
    ] as const) {
      const opt = document.createElement('option');
      opt.value = optDef.v;
      opt.textContent = optDef.l;
      opt.selected = this.activeFilter === optDef.v;
      filterSelect.appendChild(opt);
    }
    filterSelect.addEventListener('change', () => {
      this.activeFilter = filterSelect.value as SpecimenFilter;
      this.render();
    });
    filterField.append(filterLbl, filterSelect);
    leftControls.appendChild(filterField);

    // Global Dots mode
    const dotsField = document.createElement('div');
    dotsField.className = 'inline-field';
    const dotsLbl = document.createElement('label');
    dotsLbl.htmlFor = 'specimen-dots-select';
    dotsLbl.textContent = 'Dots';
    const dotsSelect = document.createElement('select');
    dotsSelect.id = 'specimen-dots-select';
    dotsSelect.className = 'select';
    for (const m of ['normal', 'minimized', 'hidden'] as DotDisplayMode[]) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m.charAt(0).toUpperCase() + m.slice(1);
      opt.selected = renderOptions.dotMode === m;
      dotsSelect.appendChild(opt);
    }
    dotsSelect.addEventListener('change', () => {
      this.store.updateRenderOptions({ dotMode: dotsSelect.value as DotDisplayMode });
    });
    dotsField.append(dotsLbl, dotsSelect);
    leftControls.appendChild(dotsField);

    // Global Rail mode
    const railField = document.createElement('div');
    railField.className = 'inline-field';
    const railLbl = document.createElement('label');
    railLbl.htmlFor = 'specimen-rail-select';
    railLbl.textContent = 'Rail';
    const railSelect = document.createElement('select');
    railSelect.id = 'specimen-rail-select';
    railSelect.className = 'select';
    for (const m of ['overlay', 'baked', 'hidden'] as RailDisplayMode[]) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m.charAt(0).toUpperCase() + m.slice(1);
      opt.selected = renderOptions.railMode === m;
      railSelect.appendChild(opt);
    }
    railSelect.addEventListener('change', () => {
      this.store.updateRenderOptions({ railMode: railSelect.value as RailDisplayMode });
    });
    railField.append(railLbl, railSelect);
    leftControls.appendChild(railField);

    // Guides toggle
    const guidesLbl = document.createElement('label');
    guidesLbl.className = 'checkbox-label';
    const guidesCb = document.createElement('input');
    guidesCb.type = 'checkbox';
    guidesCb.checked = renderOptions.showGuides !== false;
    guidesCb.addEventListener('change', () => {
      this.store.updateRenderOptions({ showGuides: guidesCb.checked });
    });
    guidesLbl.append(guidesCb, document.createTextNode('Guides'));
    leftControls.appendChild(guidesLbl);

    // Rail = Ink toggle
    const blackRailLbl = document.createElement('label');
    blackRailLbl.className = 'checkbox-label';
    blackRailLbl.title =
      'Render the connector rail in the same ink color as glyph pixels (always #000000 in clean exports)';
    const blackRailCb = document.createElement('input');
    blackRailCb.type = 'checkbox';
    blackRailCb.checked = Boolean(renderOptions.railSameColor);
    blackRailCb.addEventListener('change', () => {
      this.store.updateRenderOptions({ railSameColor: blackRailCb.checked });
    });
    blackRailLbl.append(blackRailCb, document.createTextNode('Rail = Ink'));
    leftControls.appendChild(blackRailLbl);

    // Export controls
    const exportControls = document.createElement('div');
    exportControls.className = 'tool-group';
    exportControls.style.gap = '6px';

    const cleanLbl = document.createElement('label');
    cleanLbl.className = 'checkbox-label';
    const cleanCb = document.createElement('input');
    cleanCb.type = 'checkbox';
    cleanCb.checked = this.cleanExport;
    cleanCb.addEventListener('change', () => {
      this.cleanExport = cleanCb.checked;
    });
    cleanLbl.append(cleanCb, document.createTextNode('Clean #000 Export'));

    const scaleField = document.createElement('div');
    scaleField.className = 'inline-field';
    const scaleLbl = document.createElement('label');
    scaleLbl.htmlFor = 'specimen-scale-select';
    scaleLbl.textContent = 'Scale';
    const scaleSelect = document.createElement('select');
    scaleSelect.id = 'specimen-scale-select';
    scaleSelect.className = 'select';
    for (const sc of [1, 2, 3, 4] as const) {
      const opt = document.createElement('option');
      opt.value = String(sc);
      opt.textContent = `${sc}×`;
      opt.selected = this.exportScale === sc;
      scaleSelect.appendChild(opt);
    }
    scaleSelect.addEventListener('change', () => {
      this.exportScale = Number(scaleSelect.value) as 1 | 2 | 3 | 4;
    });
    scaleField.append(scaleLbl, scaleSelect);

    const buildExportOpts = (): RenderOptions => ({
      ...renderOptions,
      monochromeClean: this.cleanExport,
      showGuides: this.cleanExport ? false : renderOptions.showGuides,
      showHighlights: this.cleanExport ? false : renderOptions.showHighlights,
      cellSize: 18,
    });

    const vowelSuffix = this.selectedVowel
      ? `-${this.selectedVowel === '#' ? 'final' : this.selectedVowel}`
      : '-bare';

    const svgBtn = document.createElement('button');
    svgBtn.type = 'button';
    svgBtn.className = 'btn btn-sm';
    svgBtn.textContent = 'Export Specimen SVG';
    svgBtn.addEventListener('click', () => {
      const svg = renderSpecimenSvg(lib, buildExportOpts(), this.activeFilter, this.selectedVowel);
      downloadSvg(svg, `chakobsa-specimen-${this.activeFilter}${vowelSuffix}.svg`);
      this.announce('Exported specimen SVG');
    });

    const pngBtn = document.createElement('button');
    pngBtn.type = 'button';
    pngBtn.className = 'btn btn-sm btn-primary';
    pngBtn.textContent = 'Export Specimen PNG';
    pngBtn.addEventListener('click', async () => {
      const svg = renderSpecimenSvg(lib, buildExportOpts(), this.activeFilter, this.selectedVowel);
      const dims = parseSvgDimensions(svg);
      try {
        await exportPng(
          svg,
          dims.width,
          dims.height,
          `chakobsa-specimen-${this.activeFilter}${vowelSuffix}-${this.exportScale}x.png`,
          this.exportScale,
        );
        this.announce(`Exported specimen PNG (${this.exportScale}×)`);
      } catch (err) {
        this.announce(err instanceof Error ? err.message : String(err));
      }
    });

    exportControls.append(cleanLbl, scaleField, svgBtn, pngBtn);
    toolbar.append(leftControls, exportControls);
    root.appendChild(toolbar);

    // Contact Sheet Sections
    const sections = document.createElement('div');
    sections.className = 'specimen-sections';

    sections.appendChild(this.buildLettersSection(lib, renderOptions));

    if (this.activeFilter === 'all' || this.activeFilter === 'shared') {
      sections.appendChild(this.buildSkeletonSetsSection(lib, renderOptions));
    }

    if (this.activeFilter === 'all') {
      sections.appendChild(this.buildModifiersSection(lib, renderOptions));
    }

    if (
      this.activeFilter === 'all' ||
      this.activeFilter === 'flagged' ||
      this.activeFilter === 'variants'
    ) {
      sections.appendChild(this.buildVariantsSection(lib, renderOptions));
    }

    root.appendChild(sections);
    this.container.replaceChildren(root);
  }

  private buildLettersSection(lib: GlyphLibrary, renderOptions: RenderOptions): HTMLElement {
    const panel = document.createElement('section');
    panel.className = 'panel';

    const header = document.createElement('div');
    header.className = 'panel-header';
    const vowel = this.selectedVowel;
    const isCa = vowel === 'a';
    const selectedMod = vowel
      ? lib.modifiers.find((m) => m.tokenKey === vowel)
      : undefined;
    const h2 = document.createElement('h2');
    if (vowel === '') {
      h2.textContent = 'Letters — Bare Skeleton (C)';
    } else if (vowel === 'a') {
      h2.textContent = 'Letters — Orthographic Base (C-a)';
    } else if (vowel === '#') {
      h2.textContent = 'Letters — Word Final (C-#)';
    } else {
      h2.textContent = selectedMod
        ? `Letters — With :${selectedMod.tokenKey} (${selectedMod.label})`
        : `Letters — With :${vowel}`;
    }

    const filteredLetters = lib.letters.filter((letter) => {
      const skel = lib.skeletons.find((s) => s.id === letter.skeletonId);
      const peers = getLettersForSkeleton(lib, letter.skeletonId);
      if (this.activeFilter === 'shared') return peers.length > 1;
      if (this.activeFilter === 'flagged') {
        return Boolean(skel?.variants.some((v) => v.flagged));
      }
      if (this.activeFilter === 'variants') {
        return Boolean(skel && skel.variants.length > 1);
      }
      return true;
    });

    const countBadge = document.createElement('span');
    countBadge.className = 'badge badge-blueprint';
    countBadge.textContent = `${filteredLetters.length} letter(s)`;
    header.append(h2, countBadge);
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'panel-body';

    if (filteredLetters.length === 0) {
      const p = document.createElement('p');
      p.className = 'mono';
      p.textContent = 'No letters match the active filter.';
      body.appendChild(p);
      panel.appendChild(body);
      return panel;
    }

    const grid = document.createElement('div');
    grid.className = 'specimen-grid';

    for (const letter of filteredLetters) {
      const skel = lib.skeletons.find((s) => s.id === letter.skeletonId);
      const peers = getLettersForSkeleton(lib, letter.skeletonId);
      const isShared = peers.length > 1;

      const card = document.createElement('article');
      card.className = 'specimen-card';

      const cardHead = document.createElement('div');
      cardHead.className = 'specimen-card-header';
      const titleGroup = document.createElement('div');
      titleGroup.className = 'tool-group';
      const refUrl = getReferenceGlyphUrl(letter.id, letter.baseLabel);
      if (refUrl) {
        const refPill = document.createElement('span');
        refPill.className = 'specimen-ref-pill';
        refPill.title = `Chakobsa reference: ${letter.baseLabel}`;
        const img = document.createElement('img');
        img.className = 'chakobsa-ref-img';
        img.src = refUrl;
        img.alt = `${letter.baseLabel} Chakobsa glyph`;
        refPill.appendChild(img);
        titleGroup.appendChild(refPill);
      }
      const { token, showCaBase } = buildSpecimenToken(letter.id, this.selectedVowel);

      const titleSpan = document.createElement('span');
      titleSpan.className = 'specimen-card-title';
      titleSpan.textContent = isCa ? letter.baseLabel : letter.label;
      titleGroup.appendChild(titleSpan);

      const idBadge = document.createElement('span');
      idBadge.className = 'badge';
      idBadge.textContent =
        this.selectedVowel === '' || this.selectedVowel === 'a'
          ? letter.id
          : serializeToken(token);
      cardHead.append(titleGroup, idBadge);

      const svgWrap = document.createElement('div');
      svgWrap.className = 'specimen-card-svg';
      try {
        const tileOpts: RenderOptions = { ...renderOptions, showCaBase, cellSize: 13 };
        const tile = composeLetterTile(lib, token, tileOpts);
        svgWrap.innerHTML = renderTileSvg(tile, tileOpts);
      } catch (err) {
        svgWrap.textContent = err instanceof Error ? err.message : String(err);
      }

      const meta = document.createElement('div');
      meta.className = 'specimen-card-meta';
      meta.innerHTML =
        `<span>Rasm: ${escapeHtml(skel?.name ?? letter.skeletonId)}</span>` +
        `<span>Dots: ${Object.keys(letter.dots).length} · ${isShared ? `Shared (${peers.map((p) => p.label).join('/')})` : 'Solo'}</span>`;

      const footer = document.createElement('div');
      footer.className = 'specimen-card-footer';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-sm';
      editBtn.textContent = 'Edit in Grid';
      editBtn.addEventListener('click', () => {
        this.store.selectLetter(letter.id);
        this.store.setActiveView('editor');
      });
      footer.appendChild(editBtn);

      if (isShared) {
        const badge = document.createElement('span');
        badge.className = 'badge badge-blueprint';
        badge.textContent = 'Shared Rasm';
        footer.appendChild(badge);
      }

      card.append(cardHead, svgWrap, meta, footer);
      grid.appendChild(card);
    }

    body.appendChild(grid);
    panel.appendChild(body);
    return panel;
  }

  private buildSkeletonSetsSection(
    lib: GlyphLibrary,
    renderOptions: RenderOptions,
  ): HTMLElement {
    const panel = document.createElement('section');
    panel.className = 'panel';

    const sets = lib.skeletons.filter((s) => {
      if (this.activeFilter === 'shared') {
        return getLettersForSkeleton(lib, s.id).length > 1;
      }
      return true;
    });

    const header = document.createElement('div');
    header.className = 'panel-header';
    header.innerHTML =
      `<h2>Skeleton Sets (*Rasm* Groups)</h2>` +
      `<span class="badge badge-blueprint">${sets.length} set(s)</span>`;
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'panel-body';
    const grid = document.createElement('div');
    grid.className = 'specimen-grid';

    for (const skel of sets) {
      const peers = getLettersForSkeleton(lib, skel.id);
      const isShared = peers.length > 1;
      const firstLetter = peers[0];

      const card = document.createElement('article');
      card.className = 'specimen-card';

      const cardHead = document.createElement('div');
      cardHead.className = 'specimen-card-header';
      cardHead.innerHTML =
        `<span class="specimen-card-title">${escapeHtml(skel.name)}</span>` +
        `<span class="badge${isShared ? ' badge-blueprint' : ''}">${isShared ? `Shared (${peers.length})` : 'Solo'}</span>`;

      const svgWrap = document.createElement('div');
      svgWrap.className = 'specimen-card-svg';
      if (firstLetter) {
        try {
          const tileOpts: RenderOptions = {
            ...renderOptions,
            showCaBase: false,
            dotMode: 'hidden',
            cellSize: 12,
          };
          const tile = composeLetterTile(
            lib,
            { letterId: firstLetter.id, modifiers: [] },
            tileOpts,
          );
          svgWrap.innerHTML = renderTileSvg(tile, tileOpts);
        } catch {
          svgWrap.textContent = skel.id;
        }
      }

      const meta = document.createElement('div');
      meta.className = 'specimen-card-meta';
      meta.innerHTML =
        `<span>Members: ${escapeHtml(peers.map((p) => `${p.baseLabel} (${p.id})`).join(', ') || 'None')}</span>` +
        `<span>Kind: ${escapeHtml(skel.kind)} · Variants: ${skel.variants.length}</span>`;

      card.append(cardHead, svgWrap, meta);
      grid.appendChild(card);
    }

    body.appendChild(grid);
    panel.appendChild(body);
    return panel;
  }

  private buildModifiersSection(lib: GlyphLibrary, renderOptions: RenderOptions): HTMLElement {
    const panel = document.createElement('section');
    panel.className = 'panel';

    const header = document.createElement('div');
    header.className = 'panel-header';
    header.innerHTML =
      `<h2>Modifiers (Vowels, Final &amp; Geminate Ticks)</h2>` +
      `<span class="badge badge-blueprint">${lib.modifiers.length} modifier(s)</span>`;
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'panel-body';
    const grid = document.createElement('div');
    grid.className = 'specimen-grid';

    for (const mod of lib.modifiers) {
      const card = document.createElement('article');
      card.className = 'specimen-card';

      const cardHead = document.createElement('div');
      cardHead.className = 'specimen-card-header';
      const titleGroup = document.createElement('div');
      titleGroup.className = 'tool-group';
      const modRefUrl = getModifierReferenceGlyphUrl(mod.tokenKey, mod.id);
      if (modRefUrl) {
        const refPill = document.createElement('span');
        refPill.className = 'specimen-ref-pill';
        refPill.title = `Chakobsa vowel-only form: ${mod.label}`;
        const img = document.createElement('img');
        img.className = 'chakobsa-ref-img';
        img.src = modRefUrl;
        img.alt = `${mod.label} Chakobsa glyph`;
        refPill.appendChild(img);
        titleGroup.appendChild(refPill);
      }
      const titleSpan = document.createElement('span');
      titleSpan.className = 'specimen-card-title';
      titleSpan.textContent = mod.label;
      titleGroup.appendChild(titleSpan);

      const tokBadge = document.createElement('span');
      tokBadge.className = 'badge badge-blueprint';
      tokBadge.textContent = mod.tokenKey;
      cardHead.append(titleGroup, tokBadge);

      const svgWrap = document.createElement('div');
      svgWrap.className = 'specimen-card-svg';
      svgWrap.innerHTML = renderModifierPreviewSvg(
        lib,
        mod,
        Boolean(renderOptions.railSameColor),
        Boolean(renderOptions.darkMode),
      );

      const zoneTags: string[] = [];
      if (Object.keys(mod.leftCells ?? {}).length > 0) zoneTags.push('L');
      if (Object.keys(mod.middleCells ?? {}).length > 0) zoneTags.push('M');
      if (Object.keys(mod.rightCells ?? {}).length > 0) zoneTags.push('R');
      const zoneSummary = zoneTags.length > 0 ? zoneTags.join('·') : 'None';

      const meta = document.createElement('div');
      meta.className = 'specimen-card-meta';
      meta.innerHTML =
        `<span>Category: ${escapeHtml(mod.category)} · Zones: ${zoneSummary}</span>` +
        `<span>Cells: ${getModifierTotalCellCount(mod)}</span>`;

      card.append(cardHead, svgWrap, meta);
      grid.appendChild(card);
    }

    body.appendChild(grid);
    panel.appendChild(body);
    return panel;
  }

  private buildVariantsSection(lib: GlyphLibrary, renderOptions: RenderOptions): HTMLElement {
    const panel = document.createElement('section');
    panel.className = 'panel';

    interface VariantEntry {
      letterId: string;
      letterLabel: string;
      skeletonName: string;
      variantId: string;
      variantName: string;
      flagged: boolean;
      flagNote?: string;
      cols: number;
    }

    const entries: VariantEntry[] = [];
    for (const skel of lib.skeletons) {
      const peers = getLettersForSkeleton(lib, skel.id);
      const rep = peers[0];
      if (!rep) continue;
      if (this.activeFilter === 'variants' && skel.variants.length <= 1) {
        continue;
      }
      for (const v of skel.variants) {
        if (this.activeFilter === 'flagged' && !v.flagged) {
          continue;
        }
        if (
          this.activeFilter === 'all' &&
          skel.variants.length <= 1 &&
          !v.flagged
        ) {
          continue;
        }
        entries.push({
          letterId: rep.id,
          letterLabel: peers.map((p) => p.baseLabel).join(' / '),
          skeletonName: skel.name,
          variantId: v.id,
          variantName: v.name,
          flagged: Boolean(v.flagged),
          flagNote: v.flagNote,
          cols: v.cols ?? skel.defaultCols ?? lib.gridConfig.defaultCols,
        });
      }
    }

    const header = document.createElement('div');
    header.className = 'panel-header';
    header.innerHTML =
      `<h2>Variants &amp; Flagged Revisions</h2>` +
      `<span class="badge${this.activeFilter === 'flagged' ? ' badge-flag' : ' badge-blueprint'}">${entries.length} variant(s)</span>`;
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'panel-body';

    if (entries.length === 0) {
      const p = document.createElement('p');
      p.className = 'mono';
      p.textContent = 'No variants match the active filter.';
      body.appendChild(p);
      panel.appendChild(body);
      return panel;
    }

    const grid = document.createElement('div');
    grid.className = 'specimen-grid';

    for (const item of entries) {
      const card = document.createElement('article');
      card.className = `specimen-card${item.flagged ? ' flagged' : ''}`;

      const cardHead = document.createElement('div');
      cardHead.className = 'specimen-card-header';
      cardHead.innerHTML =
        `<span class="specimen-card-title">${escapeHtml(item.variantName)}</span>` +
        (item.flagged
          ? `<span class="badge badge-flag">FLAGGED</span>`
          : `<span class="badge">@${escapeHtml(item.variantId)}</span>`);

      const svgWrap = document.createElement('div');
      svgWrap.className = 'specimen-card-svg';
      try {
        const { token, showCaBase } = buildSpecimenToken(
          item.letterId,
          this.selectedVowel,
          item.variantId,
        );
        const tileOpts: RenderOptions = {
          ...renderOptions,
          showCaBase,
          cellSize: 12,
        };
        const tile = composeLetterTile(lib, token, tileOpts);
        svgWrap.innerHTML = renderTileSvg(tile, tileOpts);
      } catch (err) {
        svgWrap.textContent = err instanceof Error ? err.message : String(err);
      }

      const meta = document.createElement('div');
      meta.className = 'specimen-card-meta';
      meta.innerHTML =
        `<span>${escapeHtml(item.skeletonName)} (${escapeHtml(item.letterLabel)})</span>` +
        `<span>Width: ${item.cols} cols</span>` +
        (item.flagNote
          ? `<span style="color:var(--flag-red)">Note: ${escapeHtml(item.flagNote)}</span>`
          : '');

      const footer = document.createElement('div');
      footer.className = 'specimen-card-footer';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-sm';
      editBtn.textContent = 'Inspect Variant';
      editBtn.addEventListener('click', () => {
        this.store.selectLetter(item.letterId);
        this.store.selectVariant(item.variantId);
        this.store.setActiveView('editor');
      });
      footer.appendChild(editBtn);

      card.append(cardHead, svgWrap, meta, footer);
      grid.appendChild(card);
    }

    body.appendChild(grid);
    panel.appendChild(body);
    return panel;
  }
}
