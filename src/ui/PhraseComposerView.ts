import { composeFrameLayout, composeLinearPhrase } from '../engine/composer';
import { parsePhrase, serializePhrase } from '../engine/parser';
import type {
  ClusterUnit,
  DotDisplayMode,
  FrameOptions,
  GlyphLibrary,
  PhraseToken,
  RailDisplayMode,
  RenderOptions,
} from '../model/types';
import { downloadSvg, exportPng } from '../render/exporters';
import { renderFrameSvg, renderLinearSvg } from '../render/svgRenderer';
import type { Store } from '../state/store';

type ComposerMode = 'linear' | 'frame';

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
    height: hMatch?.[1] ? Number(hMatch[1]) : 240,
  };
}

interface FlatTokenRef {
  clusterIndex: number;
  tokenIndex: number;
  token: PhraseToken;
}

function flattenClusters(clusters: ClusterUnit[]): FlatTokenRef[] {
  const out: FlatTokenRef[] = [];
  clusters.forEach((cluster, ci) => {
    cluster.tokens.forEach((token, ti) => {
      out.push({ clusterIndex: ci, tokenIndex: ti, token });
    });
  });
  return out;
}

export class PhraseComposerView {
  private readonly container: HTMLElement;
  private readonly store: Store;
  private onStatus?: (msg: string) => void;

  private mode: ComposerMode = 'linear';
  private proportional = true;
  private horizontalRepeats = 2;
  private verticalRepeats = 2;
  private bottomUpright = false;
  private centerTitle = 'DUNE: PART 3';
  private centerSubtitle = 'Chakobsa War Chant Panel';
  private exportScale: 1 | 2 | 3 | 4 = 2;

  private lastValidClusters: ClusterUnit[] = [];
  private diagnosticError: string | null = null;

  // Stable DOM references so typing in inputs never loses focus
  private readonly rootEl: HTMLDivElement;
  private readonly presetSelect: HTMLSelectElement;
  private readonly notationInput: HTMLInputElement;
  private readonly diagnosticEl: HTMLDivElement;
  private readonly addLetterSelect: HTMLSelectElement;
  private readonly tokenStripEl: HTMLDivElement;
  private readonly linearControlsEl: HTMLDivElement;
  private readonly frameControlsEl: HTMLDivElement;
  private readonly modeLinearBtn: HTMLButtonElement;
  private readonly modeFrameBtn: HTMLButtonElement;
  private readonly previewStageEl: HTMLDivElement;
  private readonly exportSvgBtn: HTMLButtonElement;
  private readonly exportPngBtn: HTMLButtonElement;
  private readonly scaleSelect: HTMLSelectElement;

  // Controls inside linear/frame panels that sync with store
  private readonly gapSelect: HTMLSelectElement;
  private readonly dotsSelect: HTMLSelectElement;
  private readonly railSelect: HTMLSelectElement;
  private readonly guidesCb: HTMLInputElement;
  private readonly highlightsCb: HTMLInputElement;
  private readonly blackRailCb: HTMLInputElement;
  private readonly proportionalCb: HTMLInputElement;

  constructor(container: HTMLElement, store: Store, onStatus?: (msg: string) => void) {
    this.container = container;
    this.store = store;
    this.onStatus = onStatus;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'composer-stack';

    // --- Top Panel: Presets + Notation Input + Token Strip ---
    const notationPanel = document.createElement('section');
    notationPanel.className = 'panel';
    notationPanel.setAttribute('aria-label', 'Phrase notation and token strip');

    const nHeader = document.createElement('div');
    nHeader.className = 'panel-header';
    nHeader.innerHTML =
      `<h2>Phrase Notation &amp; Visual Token Strip</h2>` +
      `<span class="badge badge-blueprint">LTR · 0-gap (+) · Bare C</span>`;
    notationPanel.appendChild(nHeader);

    const nBody = document.createElement('div');
    nBody.className = 'panel-body';

    const notationRow = document.createElement('div');
    notationRow.className = 'notation-row';

    const presetWrap = document.createElement('div');
    const presetLbl = document.createElement('label');
    presetLbl.className = 'field-label';
    presetLbl.htmlFor = 'composer-preset-select';
    presetLbl.textContent = 'Saved Phrase Preset';
    this.presetSelect = document.createElement('select');
    this.presetSelect.id = 'composer-preset-select';
    this.presetSelect.className = 'select';
    this.presetSelect.addEventListener('change', () => {
      if (!this.presetSelect.value) return;
      this.store.setActivePhraseNotation(this.presetSelect.value);
      this.notationInput.value = this.presetSelect.value;
      this.evaluateAndRefresh();
    });
    presetWrap.append(presetLbl, this.presetSelect);

    const inputWrap = document.createElement('div');
    inputWrap.className = 'notation-input-wrap';
    const inputLbl = document.createElement('label');
    inputLbl.className = 'field-label';
    inputLbl.htmlFor = 'phrase-notation-input';
    inputLbl.textContent = 'Live Notation (+ join, ! drop-dot, @variant, :vowel, # final, ^3 geminate)';
    this.notationInput = document.createElement('input');
    this.notationInput.id = 'phrase-notation-input';
    this.notationInput.type = 'text';
    this.notationInput.className = 'input notation-input';
    this.notationInput.setAttribute('autocorrect', 'off');
    this.notationInput.setAttribute('autocapitalize', 'none');
    this.notationInput.setAttribute('spellcheck', 'false');
    this.notationInput.setAttribute('aria-describedby', 'composer-diagnostic');
    this.notationInput.value = this.store.getState().activePhraseNotation;
    this.notationInput.addEventListener('input', () => {
      this.store.setActivePhraseNotation(this.notationInput.value);
    });
    inputWrap.append(inputLbl, this.notationInput);

    notationRow.append(presetWrap, inputWrap);
    nBody.appendChild(notationRow);

    this.diagnosticEl = document.createElement('div');
    this.diagnosticEl.id = 'composer-diagnostic';
    this.diagnosticEl.className = 'alert-banner';
    this.diagnosticEl.setAttribute('role', 'alert');
    this.diagnosticEl.hidden = true;
    nBody.appendChild(this.diagnosticEl);

    // Add Token bar
    const addBar = document.createElement('div');
    addBar.className = 'canvas-toolbar';
    const addGroup = document.createElement('div');
    addGroup.className = 'tool-group';

    const addField = document.createElement('div');
    addField.className = 'inline-field';
    const addLbl = document.createElement('label');
    addLbl.htmlFor = 'composer-add-letter';
    addLbl.textContent = 'Add Token';
    this.addLetterSelect = document.createElement('select');
    this.addLetterSelect.id = 'composer-add-letter';
    this.addLetterSelect.className = 'select';
    addField.append(addLbl, this.addLetterSelect);

    const addClusterBtn = document.createElement('button');
    addClusterBtn.type = 'button';
    addClusterBtn.className = 'btn btn-sm';
    addClusterBtn.textContent = '+ New Cluster';
    addClusterBtn.addEventListener('click', () => {
      const id = this.addLetterSelect.value;
      if (!id) return;
      const next = structuredClone(this.lastValidClusters);
      next.push({ tokens: [{ letterId: id, modifiers: [] }] });
      this.commitClusters(next);
    });

    const joinLastBtn = document.createElement('button');
    joinLastBtn.type = 'button';
    joinLastBtn.className = 'btn btn-sm';
    joinLastBtn.textContent = '+ Join to Last (+)';
    joinLastBtn.addEventListener('click', () => {
      const id = this.addLetterSelect.value;
      if (!id) return;
      const next = structuredClone(this.lastValidClusters);
      if (next.length === 0) {
        next.push({ tokens: [{ letterId: id, modifiers: [] }] });
      } else {
        const lastCluster = next[next.length - 1]!;
        const vowelKeys = new Set(
          this.store
            .getState()
            .library.modifiers.filter((m) => m.category === 'vowel')
            .map((m) => m.tokenKey),
        );
        for (const tok of lastCluster.tokens) {
          tok.modifiers = tok.modifiers.filter((m) => !vowelKeys.has(m));
        }
        lastCluster.tokens.push({ letterId: id, modifiers: [] });
      }
      this.commitClusters(next);
    });

    addGroup.append(addField, addClusterBtn, joinLastBtn);
    addBar.appendChild(addGroup);
    nBody.appendChild(addBar);

    this.tokenStripEl = document.createElement('div');
    this.tokenStripEl.className = 'token-strip';
    this.tokenStripEl.setAttribute('aria-label', 'Visual token strip');
    nBody.appendChild(this.tokenStripEl);

    notationPanel.appendChild(nBody);

    // --- Bottom Panel: Layout Switcher + Preview + Export ---
    const layoutPanel = document.createElement('section');
    layoutPanel.className = 'panel';
    layoutPanel.setAttribute('aria-label', 'Composition layout and export');

    const lHeader = document.createElement('div');
    lHeader.className = 'panel-header';

    const modeGroup = document.createElement('div');
    modeGroup.className = 'tool-group';
    modeGroup.setAttribute('role', 'group');
    modeGroup.setAttribute('aria-label', 'Layout mode');

    this.modeLinearBtn = document.createElement('button');
    this.modeLinearBtn.type = 'button';
    this.modeLinearBtn.className = 'btn btn-sm btn-toggle';
    this.modeLinearBtn.textContent = 'Linear Strip';
    this.modeLinearBtn.addEventListener('click', () => {
      this.mode = 'linear';
      this.render();
    });

    this.modeFrameBtn = document.createElement('button');
    this.modeFrameBtn.type = 'button';
    this.modeFrameBtn.className = 'btn btn-sm btn-toggle';
    this.modeFrameBtn.textContent = 'Repeating Border / Frame';
    this.modeFrameBtn.addEventListener('click', () => {
      this.mode = 'frame';
      this.render();
    });
    modeGroup.append(this.modeLinearBtn, this.modeFrameBtn);

    const exportBar = document.createElement('div');
    exportBar.className = 'tool-group';

    const scaleField = document.createElement('div');
    scaleField.className = 'inline-field';
    const scaleLbl = document.createElement('label');
    scaleLbl.htmlFor = 'composer-scale-select';
    scaleLbl.textContent = 'PNG Scale';
    this.scaleSelect = document.createElement('select');
    this.scaleSelect.id = 'composer-scale-select';
    this.scaleSelect.className = 'select';
    for (const sc of [1, 2, 3, 4] as const) {
      const opt = document.createElement('option');
      opt.value = String(sc);
      opt.textContent = `${sc}×`;
      opt.selected = this.exportScale === sc;
      this.scaleSelect.appendChild(opt);
    }
    this.scaleSelect.addEventListener('change', () => {
      this.exportScale = Number(this.scaleSelect.value) as 1 | 2 | 3 | 4;
    });
    scaleField.append(scaleLbl, this.scaleSelect);

    this.exportSvgBtn = document.createElement('button');
    this.exportSvgBtn.type = 'button';
    this.exportSvgBtn.className = 'btn btn-sm';
    this.exportSvgBtn.textContent = 'Export SVG (#000)';
    this.exportSvgBtn.addEventListener('click', () => this.handleExportSvg());

    this.exportPngBtn = document.createElement('button');
    this.exportPngBtn.type = 'button';
    this.exportPngBtn.className = 'btn btn-sm btn-primary';
    this.exportPngBtn.textContent = 'Export PNG (#000)';
    this.exportPngBtn.addEventListener('click', () => void this.handleExportPng());

    exportBar.append(scaleField, this.exportSvgBtn, this.exportPngBtn);
    lHeader.append(modeGroup, exportBar);
    layoutPanel.appendChild(lHeader);

    const lBody = document.createElement('div');
    lBody.className = 'panel-body';

    // Shared render controls row
    const sharedBar = document.createElement('div');
    sharedBar.className = 'canvas-toolbar';
    const sharedGroup = document.createElement('div');
    sharedGroup.className = 'tool-group';
    sharedGroup.style.gap = '10px';

    // Gap select (used in linear strip & frame strips)
    const gapField = document.createElement('div');
    gapField.className = 'inline-field';
    const gapLbl = document.createElement('label');
    gapLbl.htmlFor = 'composer-gap-select';
    gapLbl.textContent = 'Cluster Gap';
    this.gapSelect = document.createElement('select');
    this.gapSelect.id = 'composer-gap-select';
    this.gapSelect.className = 'select';
    for (const g of [0, 1, 2] as const) {
      const opt = document.createElement('option');
      opt.value = String(g);
      opt.textContent = `${g} col`;
      this.gapSelect.appendChild(opt);
    }
    this.gapSelect.addEventListener('change', () => {
      this.store.updateRenderOptions({
        interGlyphGap: Number(this.gapSelect.value) as 0 | 1 | 2,
      });
    });
    gapField.append(gapLbl, this.gapSelect);

    // Dots select
    const dotsField = document.createElement('div');
    dotsField.className = 'inline-field';
    const dotsLbl = document.createElement('label');
    dotsLbl.htmlFor = 'composer-dots-select';
    dotsLbl.textContent = 'Dots';
    this.dotsSelect = document.createElement('select');
    this.dotsSelect.id = 'composer-dots-select';
    this.dotsSelect.className = 'select';
    for (const m of ['normal', 'minimized', 'hidden'] as DotDisplayMode[]) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m.charAt(0).toUpperCase() + m.slice(1);
      this.dotsSelect.appendChild(opt);
    }
    this.dotsSelect.addEventListener('change', () => {
      this.store.updateRenderOptions({
        dotMode: this.dotsSelect.value as DotDisplayMode,
      });
    });
    dotsField.append(dotsLbl, this.dotsSelect);

    // Rail select
    const railField = document.createElement('div');
    railField.className = 'inline-field';
    const railLbl = document.createElement('label');
    railLbl.htmlFor = 'composer-rail-select';
    railLbl.textContent = 'Rail';
    this.railSelect = document.createElement('select');
    this.railSelect.id = 'composer-rail-select';
    this.railSelect.className = 'select';
    for (const m of ['overlay', 'baked', 'hidden'] as RailDisplayMode[]) {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m.charAt(0).toUpperCase() + m.slice(1);
      this.railSelect.appendChild(opt);
    }
    this.railSelect.addEventListener('change', () => {
      this.store.updateRenderOptions({
        railMode: this.railSelect.value as RailDisplayMode,
      });
    });
    railField.append(railLbl, this.railSelect);

    const guidesLbl = document.createElement('label');
    guidesLbl.className = 'checkbox-label';
    this.guidesCb = document.createElement('input');
    this.guidesCb.type = 'checkbox';
    this.guidesCb.addEventListener('change', () => {
      this.store.updateRenderOptions({ showGuides: this.guidesCb.checked });
    });
    guidesLbl.append(this.guidesCb, document.createTextNode('Guides'));

    const hlLbl = document.createElement('label');
    hlLbl.className = 'checkbox-label';
    this.highlightsCb = document.createElement('input');
    this.highlightsCb.type = 'checkbox';
    this.highlightsCb.addEventListener('change', () => {
      this.store.updateRenderOptions({ showHighlights: this.highlightsCb.checked });
    });
    hlLbl.append(this.highlightsCb, document.createTextNode('Highlights'));

    const blackRailLbl = document.createElement('label');
    blackRailLbl.className = 'checkbox-label';
    blackRailLbl.title =
      'Render the connector rail in the same ink color as glyph pixels (always #000000 in clean exports)';
    this.blackRailCb = document.createElement('input');
    this.blackRailCb.type = 'checkbox';
    this.blackRailCb.addEventListener('change', () => {
      this.store.updateRenderOptions({ railSameColor: this.blackRailCb.checked });
    });
    blackRailLbl.append(this.blackRailCb, document.createTextNode('Rail = Ink'));

    const propLbl = document.createElement('label');
    propLbl.className = 'checkbox-label';
    propLbl.title =
      'Trim empty leading/trailing columns per glyph so each letter + modifiers takes only necessary horizontal space';
    this.proportionalCb = document.createElement('input');
    this.proportionalCb.type = 'checkbox';
    this.proportionalCb.checked = this.store.getState().renderOptions.proportional !== false;
    this.proportionalCb.addEventListener('change', () => {
      this.proportional = this.proportionalCb.checked;
      this.store.updateRenderOptions({ proportional: this.proportionalCb.checked });
    });
    propLbl.append(this.proportionalCb, document.createTextNode('Proportional'));

    sharedGroup.append(gapField, dotsField, railField, guidesLbl, hlLbl, blackRailLbl, propLbl);
    sharedBar.appendChild(sharedGroup);
    lBody.appendChild(sharedBar);

    this.linearControlsEl = document.createElement('div');
    this.linearControlsEl.className = 'info-banner';
    this.linearControlsEl.textContent =
      'Linear Strip mode: 0-gap (+) joins inside clusters; Cluster Gap separates words/clusters with rail bridges.';
    lBody.appendChild(this.linearControlsEl);

    this.frameControlsEl = this.buildFrameControls();
    lBody.appendChild(this.frameControlsEl);

    this.previewStageEl = document.createElement('div');
    this.previewStageEl.className = 'composer-preview-stage';
    lBody.appendChild(this.previewStageEl);

    layoutPanel.appendChild(lBody);
    this.rootEl.append(notationPanel, layoutPanel);
    this.container.appendChild(this.rootEl);

    this.render();
  }

  private buildFrameControls(): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'canvas-toolbar frame-options-grid';

    const hField = document.createElement('div');
    hField.className = 'inline-field';
    const hLbl = document.createElement('label');
    hLbl.htmlFor = 'frame-h-repeats';
    hLbl.textContent = 'Horiz Repeats';
    const hInput = document.createElement('input');
    hInput.id = 'frame-h-repeats';
    hInput.type = 'number';
    hInput.className = 'input';
    hInput.min = '1';
    hInput.max = '8';
    hInput.style.width = '60px';
    hInput.value = String(this.horizontalRepeats);
    hInput.addEventListener('change', () => {
      this.horizontalRepeats = Math.max(1, Math.min(8, Math.round(Number(hInput.value) || 1)));
      hInput.value = String(this.horizontalRepeats);
      this.renderPreviewOnly();
    });
    hField.append(hLbl, hInput);

    const vField = document.createElement('div');
    vField.className = 'inline-field';
    const vLbl = document.createElement('label');
    vLbl.htmlFor = 'frame-v-repeats';
    vLbl.textContent = 'Vert Repeats';
    const vInput = document.createElement('input');
    vInput.id = 'frame-v-repeats';
    vInput.type = 'number';
    vInput.className = 'input';
    vInput.min = '1';
    vInput.max = '8';
    vInput.style.width = '60px';
    vInput.value = String(this.verticalRepeats);
    vInput.addEventListener('change', () => {
      this.verticalRepeats = Math.max(1, Math.min(8, Math.round(Number(vInput.value) || 1)));
      vInput.value = String(this.verticalRepeats);
      this.renderPreviewOnly();
    });
    vField.append(vLbl, vInput);

    const uprightLbl = document.createElement('label');
    uprightLbl.className = 'checkbox-label';
    const uprightCb = document.createElement('input');
    uprightCb.type = 'checkbox';
    uprightCb.checked = this.bottomUpright;
    uprightCb.addEventListener('change', () => {
      this.bottomUpright = uprightCb.checked;
      this.renderPreviewOnly();
    });
    uprightLbl.append(uprightCb, document.createTextNode('Bottom Upright (0°)'));

    const titleField = document.createElement('div');
    titleField.className = 'inline-field';
    const titleLbl = document.createElement('label');
    titleLbl.htmlFor = 'frame-center-title';
    titleLbl.textContent = 'Center Title';
    const titleInput = document.createElement('input');
    titleInput.id = 'frame-center-title';
    titleInput.type = 'text';
    titleInput.className = 'input';
    titleInput.value = this.centerTitle;
    titleInput.addEventListener('input', () => {
      this.centerTitle = titleInput.value;
      this.renderPreviewOnly();
    });
    titleField.append(titleLbl, titleInput);

    const subField = document.createElement('div');
    subField.className = 'inline-field';
    const subLbl = document.createElement('label');
    subLbl.htmlFor = 'frame-center-subtitle';
    subLbl.textContent = 'Subtitle';
    const subInput = document.createElement('input');
    subInput.id = 'frame-center-subtitle';
    subInput.type = 'text';
    subInput.className = 'input';
    subInput.value = this.centerSubtitle;
    subInput.addEventListener('input', () => {
      this.centerSubtitle = subInput.value;
      this.renderPreviewOnly();
    });
    subField.append(subLbl, subInput);

    wrap.append(hField, vField, uprightLbl, titleField, subField);
    return wrap;
  }

  private getPhraseRenderOptions(
    base: RenderOptions,
    overrides?: Partial<RenderOptions>,
  ): RenderOptions {
    // CRITICAL RULE: showCaBase MUST ALWAYS be false in PhraseComposerView
    return {
      ...base,
      proportional: base.proportional !== false,
      ...overrides,
      showCaBase: false,
    };
  }

  private commitClusters(clusters: ClusterUnit[]): void {
    const serialized = serializePhrase(clusters);
    this.notationInput.value = serialized;
    this.store.setActivePhraseNotation(serialized);
  }

  render(): void {
    const state = this.store.getState();
    const lib = state.library;

    // Sync presets dropdown
    const prevPreset = this.presetSelect.value;
    this.presetSelect.innerHTML = '';
    const customOpt = document.createElement('option');
    customOpt.value = '';
    customOpt.textContent = '— Select preset —';
    this.presetSelect.appendChild(customOpt);
    for (const p of lib.phrases) {
      const opt = document.createElement('option');
      opt.value = p.notation;
      opt.textContent = `${p.name} (${p.notation})`;
      opt.selected = state.activePhraseNotation.trim() === p.notation;
      this.presetSelect.appendChild(opt);
    }
    if (
      !this.presetSelect.value &&
      Array.from(this.presetSelect.options).some((o) => o.value === prevPreset)
    ) {
      // leave unselected if custom notation
    }

    // Sync add-letter dropdown
    const prevAddLetter = this.addLetterSelect.value;
    this.addLetterSelect.innerHTML = '';
    for (const l of lib.letters) {
      const opt = document.createElement('option');
      opt.value = l.id;
      opt.textContent = `${l.baseLabel} (${l.id})`;
      this.addLetterSelect.appendChild(opt);
    }
    if (prevAddLetter && lib.letters.some((l) => l.id === prevAddLetter)) {
      this.addLetterSelect.value = prevAddLetter;
    }

    // Sync notation input only when it's not actively focused by user
    if (
      document.activeElement !== this.notationInput &&
      this.notationInput.value !== state.activePhraseNotation
    ) {
      this.notationInput.value = state.activePhraseNotation;
    }

    // Sync mode buttons & shared controls
    this.modeLinearBtn.setAttribute('aria-pressed', String(this.mode === 'linear'));
    this.modeFrameBtn.setAttribute('aria-pressed', String(this.mode === 'frame'));
    this.linearControlsEl.hidden = this.mode !== 'linear';
    this.frameControlsEl.hidden = this.mode !== 'frame';

    this.gapSelect.value = String(state.renderOptions.interGlyphGap);
    this.dotsSelect.value = state.renderOptions.dotMode;
    this.railSelect.value = state.renderOptions.railMode;
    this.guidesCb.checked = state.renderOptions.showGuides !== false;
    this.highlightsCb.checked = state.renderOptions.showHighlights !== false;
    this.blackRailCb.checked = Boolean(state.renderOptions.railSameColor);
    this.proportional = state.renderOptions.proportional !== false;
    this.proportionalCb.checked = this.proportional;

    this.evaluateAndRefresh();
  }

  private evaluateAndRefresh(): void {
    const state = this.store.getState();
    const lib = state.library;
    const raw = state.activePhraseNotation;
    const composeOpts = this.getPhraseRenderOptions(state.renderOptions);

    try {
      const parsed = parsePhrase(raw);
      // Validate against current library via composeLinearPhrase
      composeLinearPhrase(lib, parsed, composeOpts);
      this.lastValidClusters = parsed;
      this.diagnosticError = null;
    } catch (err) {
      this.diagnosticError = err instanceof Error ? err.message : String(err);
      if (this.lastValidClusters.length > 0) {
        try {
          composeLinearPhrase(lib, this.lastValidClusters, composeOpts);
        } catch {
          this.lastValidClusters = [];
        }
      }
    }

    if (this.diagnosticError) {
      this.diagnosticEl.hidden = false;
      const suffix =
        this.lastValidClusters.length > 0 ? ' (showing last valid composition)' : '';
      this.diagnosticEl.textContent = `Syntax / Lookup Diagnostic: ${this.diagnosticError}${suffix}`;
      this.notationInput.setAttribute('aria-invalid', 'true');
    } else {
      this.diagnosticEl.hidden = true;
      this.diagnosticEl.textContent = '';
      this.notationInput.removeAttribute('aria-invalid');
    }

    this.renderTokenStrip(lib);
    this.renderPreviewOnly();
  }

  private renderTokenStrip(lib: GlyphLibrary): void {
    const clusters = this.lastValidClusters;
    this.tokenStripEl.innerHTML = '';

    if (clusters.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mono';
      empty.style.fontSize = '12px';
      empty.style.color = 'var(--text-muted)';
      empty.textContent = 'No tokens yet. Enter notation above or click "+ New Cluster".';
      this.tokenStripEl.appendChild(empty);
      return;
    }

    const vowelMods = lib.modifiers.filter((m) => m.category === 'vowel');
    const flat = flattenClusters(clusters);

    clusters.forEach((cluster, ci) => {
      const clusterBox = document.createElement('div');
      clusterBox.className = 'cluster-box';
      clusterBox.setAttribute('aria-label', `Cluster ${ci + 1}`);

      cluster.tokens.forEach((token, ti) => {
        const letter = lib.letters.find((l) => l.id === token.letterId);
        const skeleton = letter
          ? lib.skeletons.find((s) => s.id === letter.skeletonId)
          : undefined;

        const card = document.createElement('div');
        card.className = 'token-card';

        const head = document.createElement('div');
        head.className = 'token-card-head';
        head.innerHTML =
          `<span class="mono" style="font-weight:700;font-size:13px">${escapeHtml(token.letterId)}</span>` +
          `<span class="badge">${escapeHtml(letter?.baseLabel ?? '?')}</span>`;

        const controls = document.createElement('div');
        controls.className = 'token-card-controls';

        // Variant select
        const varSelect = document.createElement('select');
        varSelect.className = 'select';
        varSelect.setAttribute('aria-label', `Variant for ${token.letterId}`);
        const defOpt = document.createElement('option');
        defOpt.value = '';
        defOpt.textContent = '@default';
        defOpt.selected = !token.variantId;
        varSelect.appendChild(defOpt);
        for (const v of skeleton?.variants ?? []) {
          const opt = document.createElement('option');
          opt.value = v.id;
          opt.textContent = `@${v.id}`;
          opt.selected = token.variantId === v.id;
          varSelect.appendChild(opt);
        }
        varSelect.addEventListener('change', () => {
          const next = structuredClone(clusters);
          const target = next[ci]?.tokens[ti];
          if (!target) return;
          if (varSelect.value) target.variantId = varSelect.value;
          else delete target.variantId;
          this.commitClusters(next);
        });

        // Vowel modifier select (only applicable on the last consonant of a conjunct cluster)
        const isLastInCluster = ti === cluster.tokens.length - 1;
        const vowelSelect = document.createElement('select');
        vowelSelect.className = 'select';
        vowelSelect.setAttribute('aria-label', `Vowel for ${token.letterId}`);
        vowelSelect.disabled = !isLastInCluster;
        if (!isLastInCluster) {
          vowelSelect.title = 'Vowel modifiers apply only on the last letter of a conjunct';
        }
        const noVowel = document.createElement('option');
        noVowel.value = '';
        noVowel.textContent = isLastInCluster ? ':none' : '(conjunct)';
        const currentVowel = isLastInCluster
          ? (token.modifiers.find((m) => vowelMods.some((vm) => vm.tokenKey === m)) ?? '')
          : '';
        noVowel.selected = currentVowel === '';
        vowelSelect.appendChild(noVowel);
        for (const vm of vowelMods) {
          const opt = document.createElement('option');
          opt.value = vm.tokenKey;
          opt.textContent = `:${vm.tokenKey}`;
          opt.selected = currentVowel === vm.tokenKey;
          vowelSelect.appendChild(opt);
        }
        vowelSelect.addEventListener('change', () => {
          const next = structuredClone(clusters);
          const target = next[ci]?.tokens[ti];
          if (!target) return;
          const nonVowelMods = target.modifiers.filter(
            (m) => !vowelMods.some((vm) => vm.tokenKey === m),
          );
          target.modifiers = vowelSelect.value
            ? [vowelSelect.value, ...nonVowelMods]
            : nonVowelMods;
          this.commitClusters(next);
        });

        // Drop dot, Geminate (^3) & Final toggles
        const toggleRow = document.createElement('div');
        toggleRow.className = 'tool-group';

        const dropBtn = document.createElement('button');
        dropBtn.type = 'button';
        dropBtn.className = 'btn btn-sm btn-toggle';
        dropBtn.setAttribute('aria-pressed', String(Boolean(token.dropDot)));
        dropBtn.title = 'Drop dot (!)';
        dropBtn.textContent = '!';
        dropBtn.addEventListener('click', () => {
          const next = structuredClone(clusters);
          const target = next[ci]?.tokens[ti];
          if (!target) return;
          target.dropDot = !target.dropDot;
          if (!target.dropDot) delete target.dropDot;
          this.commitClusters(next);
        });

        const gemBtn = document.createElement('button');
        gemBtn.type = 'button';
        gemBtn.className = 'btn btn-sm btn-toggle';
        gemBtn.setAttribute('aria-pressed', String(token.geminate === 3));
        gemBtn.title = 'Geminate consonant doubling (^3)';
        gemBtn.textContent = '^3';
        gemBtn.addEventListener('click', () => {
          const next = structuredClone(clusters);
          const target = next[ci]?.tokens[ti];
          if (!target) return;
          if (target.geminate === 3) {
            delete target.geminate;
          } else {
            target.geminate = 3;
          }
          this.commitClusters(next);
        });

        const finalBtn = document.createElement('button');
        finalBtn.type = 'button';
        finalBtn.className = 'btn btn-sm btn-toggle';
        finalBtn.setAttribute('aria-pressed', String(Boolean(token.finalMark)));
        finalBtn.title = 'Word-final mark (#)';
        finalBtn.textContent = '#';
        finalBtn.addEventListener('click', () => {
          const next = structuredClone(clusters);
          const target = next[ci]?.tokens[ti];
          if (!target) return;
          target.finalMark = !target.finalMark;
          if (!target.finalMark) delete target.finalMark;
          this.commitClusters(next);
        });

        toggleRow.append(dropBtn, gemBtn, finalBtn);
        controls.append(varSelect, vowelSelect, toggleRow);

        // Action buttons: + Join/Split, Move Left/Right, Remove
        const actions = document.createElement('div');
        actions.className = 'token-card-actions';

        const flatIdx = flat.findIndex(
          (f) => f.clusterIndex === ci && f.tokenIndex === ti,
        );

        const moveLeftBtn = document.createElement('button');
        moveLeftBtn.type = 'button';
        moveLeftBtn.className = 'btn btn-icon';
        moveLeftBtn.title = 'Move token left';
        moveLeftBtn.setAttribute('aria-label', `Move ${token.letterId} left`);
        moveLeftBtn.textContent = '←';
        moveLeftBtn.disabled = flatIdx <= 0;
        moveLeftBtn.addEventListener('click', () => {
          if (flatIdx <= 0) return;
          this.swapFlatTokens(clusters, flat, flatIdx - 1, flatIdx);
        });

        const moveRightBtn = document.createElement('button');
        moveRightBtn.type = 'button';
        moveRightBtn.className = 'btn btn-icon';
        moveRightBtn.title = 'Move token right';
        moveRightBtn.setAttribute('aria-label', `Move ${token.letterId} right`);
        moveRightBtn.textContent = '→';
        moveRightBtn.disabled = flatIdx < 0 || flatIdx >= flat.length - 1;
        moveRightBtn.addEventListener('click', () => {
          if (flatIdx < 0 || flatIdx >= flat.length - 1) return;
          this.swapFlatTokens(clusters, flat, flatIdx, flatIdx + 1);
        });

        const isJoinedToNext = ti < cluster.tokens.length - 1;
        const hasNextCluster = ci < clusters.length - 1;
        if (isJoinedToNext || hasNextCluster) {
          const joinBtn = document.createElement('button');
          joinBtn.type = 'button';
          joinBtn.className = 'btn btn-sm btn-toggle';
          joinBtn.setAttribute('aria-pressed', String(isJoinedToNext));
          joinBtn.title = isJoinedToNext
            ? 'Split cluster after this token'
            : 'Join next cluster with 0-gap (+)';
          joinBtn.textContent = '+';
          joinBtn.addEventListener('click', () => {
            const next = structuredClone(clusters);
            if (isJoinedToNext) {
              const cur = next[ci]!;
              const rightTokens = cur.tokens.splice(ti + 1);
              next.splice(ci + 1, 0, { tokens: rightTokens });
            } else if (hasNextCluster) {
              const cur = next[ci]!;
              const following = next[ci + 1]!;
              // Vowel modifiers apply only to the last letter of a conjunct
              for (const tok of cur.tokens) {
                tok.modifiers = tok.modifiers.filter(
                  (m) => !vowelMods.some((vm) => vm.tokenKey === m),
                );
              }
              cur.tokens.push(...following.tokens);
              next.splice(ci + 1, 1);
            }
            this.commitClusters(next);
          });
          actions.appendChild(joinBtn);
        }

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn-icon';
        removeBtn.title = 'Remove token';
        removeBtn.setAttribute('aria-label', `Remove ${token.letterId}`);
        removeBtn.textContent = '×';
        removeBtn.addEventListener('click', () => {
          const next = structuredClone(clusters);
          const cur = next[ci];
          if (!cur) return;
          cur.tokens.splice(ti, 1);
          if (cur.tokens.length === 0) {
            next.splice(ci, 1);
          }
          this.commitClusters(next);
        });

        actions.append(moveLeftBtn, moveRightBtn, removeBtn);
        card.append(head, controls, actions);
        clusterBox.appendChild(card);
      });

      this.tokenStripEl.appendChild(clusterBox);
    });
  }

  private swapFlatTokens(
    clusters: ClusterUnit[],
    flat: FlatTokenRef[],
    aIdx: number,
    bIdx: number,
  ): void {
    const refA = flat[aIdx];
    const refB = flat[bIdx];
    if (!refA || !refB) return;
    const next = structuredClone(clusters);
    const tokA = next[refA.clusterIndex]!.tokens[refA.tokenIndex]!;
    const tokB = next[refB.clusterIndex]!.tokens[refB.tokenIndex]!;
    next[refA.clusterIndex]!.tokens[refA.tokenIndex] = tokB;
    next[refB.clusterIndex]!.tokens[refB.tokenIndex] = tokA;
    this.commitClusters(next);
  }

  private buildPreviewOrExportSvg(cleanExport: boolean): string | null {
    const state = this.store.getState();
    const lib = state.library;
    const clusters = this.lastValidClusters;
    if (clusters.length === 0) {
      return null;
    }

    const opts = this.getPhraseRenderOptions(state.renderOptions, {
      monochromeClean: cleanExport,
      showGuides: cleanExport ? false : state.renderOptions.showGuides,
      showHighlights: cleanExport ? false : state.renderOptions.showHighlights,
      cellSize: cleanExport ? 24 : 22,
    });

    if (this.mode === 'linear') {
      const layout = composeLinearPhrase(lib, clusters, opts);
      return renderLinearSvg(layout, opts);
    }

    const frameOpts: FrameOptions = {
      renderOptions: opts,
      horizontalRepeats: this.horizontalRepeats,
      verticalRepeats: this.verticalRepeats,
      bottomUpright: this.bottomUpright,
      centerTitle: this.centerTitle,
      centerSubtitle: this.centerSubtitle,
    };
    const frame = composeFrameLayout(lib, clusters, frameOpts);
    return renderFrameSvg(frame, opts);
  }

  private renderPreviewOnly(): void {
    if (this.lastValidClusters.length === 0) {
      this.previewStageEl.innerHTML =
        '<span class="mono" style="color:var(--text-muted)">Empty phrase — enter notation or add a token to preview.</span>';
      this.exportSvgBtn.disabled = true;
      this.exportPngBtn.disabled = true;
      return;
    }

    try {
      const svg = this.buildPreviewOrExportSvg(false);
      if (!svg) {
        this.previewStageEl.innerHTML =
          '<span class="mono" style="color:var(--text-muted)">Empty phrase — enter notation or add a token to preview.</span>';
        this.exportSvgBtn.disabled = true;
        this.exportPngBtn.disabled = true;
        return;
      }
      this.previewStageEl.innerHTML = svg;
      this.exportSvgBtn.disabled = false;
      this.exportPngBtn.disabled = false;
    } catch (err) {
      this.exportSvgBtn.disabled = true;
      this.exportPngBtn.disabled = true;
      this.previewStageEl.innerHTML = `<span class="alert-banner">${escapeHtml(err instanceof Error ? err.message : String(err))}</span>`;
    }
  }

  private handleExportSvg(): void {
    try {
      const svg = this.buildPreviewOrExportSvg(true);
      if (!svg) return;
      const slug = this.mode === 'frame' ? 'frame' : 'phrase';
      downloadSvg(svg, `chakobsa-${slug}.svg`);
      this.onStatus?.(`Exported clean monochrome ${slug} SVG`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.diagnosticEl.hidden = false;
      this.diagnosticEl.textContent = `Export failed: ${msg}`;
      this.onStatus?.(msg);
    }
  }

  private async handleExportPng(): Promise<void> {
    try {
      const svg = this.buildPreviewOrExportSvg(true);
      if (!svg) return;
      const dims = parseSvgDimensions(svg);
      const slug = this.mode === 'frame' ? 'frame' : 'phrase';
      await exportPng(
        svg,
        dims.width,
        dims.height,
        `chakobsa-${slug}-${this.exportScale}x.png`,
        this.exportScale,
      );
      this.onStatus?.(`Exported clean monochrome ${slug} PNG (${this.exportScale}×)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.diagnosticEl.hidden = false;
      this.diagnosticEl.textContent = `Export failed: ${msg}`;
      this.onStatus?.(msg);
    }
  }
}
