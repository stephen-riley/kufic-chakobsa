import './styles/drafting.css';
import { createStore, type ActiveView } from './state/store';
import { initThemeController, type ThemePreference } from './state/theme';
import { GridEditorView } from './ui/GridEditorView';
import { PhraseComposerView } from './ui/PhraseComposerView';
import { SpecimenView } from './ui/SpecimenView';

function downloadJson(jsonText: string, filename: string): void {
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function mountApp(): void {
  const appEl = document.getElementById('app');
  if (!appEl) {
    throw new Error('Missing #app mount root');
  }

  const store = createStore();

  const shell = document.createElement('div');
  shell.className = 'app-shell';

  // Header & Navigation
  const header = document.createElement('header');
  header.className = 'app-header';

  const brand = document.createElement('div');
  brand.className = 'app-brand';
  const h1 = document.createElement('h1');
  h1.textContent = 'Kufic–Chakobsa Sketcher';
  const brandTag = document.createElement('span');
  brandTag.className = 'app-brand-tag';
  brandTag.textContent = 'LTR · Square Kufic';
  brand.append(h1, brandTag);

  const nav = document.createElement('nav');
  nav.className = 'app-nav';
  nav.setAttribute('aria-label', 'Workspace views');

  const navItems: Array<{ id: ActiveView; label: string }> = [
    { id: 'editor', label: 'Grid Editor' },
    { id: 'specimen', label: 'Specimen Sheet' },
    { id: 'composer', label: 'Phrase & Frame Composer' },
  ];

  const navButtons = new Map<ActiveView, HTMLButtonElement>();
  for (const item of navItems) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-btn';
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      store.setActiveView(item.id);
    });
    navButtons.set(item.id, btn);
    nav.appendChild(btn);
  }

  const actions = document.createElement('div');
  actions.className = 'app-actions';

  const statusEl = document.createElement('span');
  statusEl.className = 'app-status';
  statusEl.setAttribute('aria-live', 'polite');

  const setStatus = (msg: string): void => {
    statusEl.textContent = msg;
  };

  const undoBtn = document.createElement('button');
  undoBtn.type = 'button';
  undoBtn.className = 'btn btn-sm';
  undoBtn.textContent = 'Undo';
  undoBtn.title = 'Undo (Cmd/Ctrl+Z)';
  undoBtn.addEventListener('click', () => {
    if (store.undo()) {
      setStatus('Undid last library edit');
    }
  });

  const redoBtn = document.createElement('button');
  redoBtn.type = 'button';
  redoBtn.className = 'btn btn-sm';
  redoBtn.textContent = 'Redo';
  redoBtn.title = 'Redo (Cmd/Ctrl+Shift+Z or Ctrl+Y)';
  redoBtn.addEventListener('click', () => {
    if (store.redo()) {
      setStatus('Redid library edit');
    }
  });

  const jsonBtn = document.createElement('button');
  jsonBtn.type = 'button';
  jsonBtn.className = 'btn btn-sm';
  jsonBtn.textContent = 'JSON Import / Export';

  let saveSeedBtn: HTMLButtonElement | null = null;
  if (import.meta.env.DEV) {
    saveSeedBtn = document.createElement('button');
    saveSeedBtn.type = 'button';
    saveSeedBtn.className = 'btn btn-sm btn-primary';
    saveSeedBtn.textContent = 'Save to Seed';
    saveSeedBtn.title = 'Write current library directly to src/data/seedLibrary.json (dev only)';
    saveSeedBtn.addEventListener('click', async () => {
      if (!saveSeedBtn) return;
      saveSeedBtn.disabled = true;
      const prevSync = store.prepareSeedSave();
      try {
        const res = await fetch('/__api/save-seed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: store.exportLibraryJson(),
        });
        const payload = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !payload.ok) {
          throw new Error(payload.error ?? `HTTP ${res.status}`);
        }
        setStatus('Saved library to src/data/seedLibrary.json');
      } catch (err) {
        store.revertSeedSave(prevSync);
        setStatus(err instanceof Error ? `Save failed: ${err.message}` : 'Save to seed failed');
      } finally {
        saveSeedBtn.disabled = false;
      }
    });
  }

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'btn btn-sm btn-flag';
  resetBtn.textContent = 'Reset to Seed';

  const themeField = document.createElement('div');
  themeField.className = 'inline-field';
  const themeLbl = document.createElement('label');
  themeLbl.htmlFor = 'app-theme-select';
  themeLbl.textContent = 'Theme';
  const themeSelect = document.createElement('select');
  themeSelect.id = 'app-theme-select';
  themeSelect.className = 'select';
  themeSelect.setAttribute('aria-label', 'Color theme');
  for (const optDef of [
    { v: 'system', l: 'OS (Auto)' },
    { v: 'light', l: 'Light' },
    { v: 'dark', l: 'Dark' },
  ] as Array<{ v: ThemePreference; l: string }>) {
    const opt = document.createElement('option');
    opt.value = optDef.v;
    opt.textContent = optDef.l;
    themeSelect.appendChild(opt);
  }
  themeField.append(themeLbl, themeSelect);

  const themeController = initThemeController((resolved) => {
    store.updateRenderOptions({ darkMode: resolved === 'dark' });
  });
  themeSelect.value = themeController.getPreference();
  store.updateRenderOptions({ darkMode: themeController.getResolved() === 'dark' });

  themeSelect.addEventListener('change', () => {
    const pref = themeSelect.value as ThemePreference;
    themeController.setPreference(pref);
    setStatus(
      pref === 'system'
        ? `Theme set to OS (${themeController.getResolved()})`
        : `Theme set to ${pref}`,
    );
  });

  actions.append(
    statusEl,
    themeField,
    undoBtn,
    redoBtn,
    jsonBtn,
    ...(saveSeedBtn ? [saveSeedBtn] : []),
    resetBtn,
  );
  header.append(brand, nav, actions);

  // Main View Panels
  const main = document.createElement('main');
  main.className = 'app-main';

  const editorPanel = document.createElement('div');
  editorPanel.className = 'view-panel';
  const specimenPanel = document.createElement('div');
  specimenPanel.className = 'view-panel';
  const composerPanel = document.createElement('div');
  composerPanel.className = 'view-panel';

  main.append(editorPanel, specimenPanel, composerPanel);

  // Native Modals for JSON Import/Export & Reset Confirmation
  const jsonDialog = document.createElement('dialog');
  jsonDialog.setAttribute('aria-labelledby', 'json-dialog-title');

  const resetDialog = document.createElement('dialog');
  resetDialog.setAttribute('aria-labelledby', 'reset-dialog-title');

  shell.append(header, main, jsonDialog, resetDialog);
  appEl.replaceChildren(shell);

  // Mount Views
  const editorView = new GridEditorView(editorPanel, store, setStatus);
  const specimenView = new SpecimenView(specimenPanel, store, setStatus);
  const composerView = new PhraseComposerView(composerPanel, store, setStatus);

  const syncShellState = (): void => {
    const state = store.getState();

    for (const [id, btn] of navButtons.entries()) {
      if (state.activeView === id) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    }

    editorPanel.hidden = state.activeView !== 'editor';
    specimenPanel.hidden = state.activeView !== 'specimen';
    composerPanel.hidden = state.activeView !== 'composer';

    undoBtn.disabled = !store.canUndo();
    redoBtn.disabled = !store.canRedo();

    if (state.activeView === 'editor') {
      editorView.render();
    } else if (state.activeView === 'specimen') {
      specimenView.render();
    } else {
      composerView.render();
    }
  };

  store.subscribe(syncShellState);
  syncShellState();
  if (store.isDiskSeedOutOfSync()) {
    setStatus('seedLibrary.json changed on disk — click Reset to Seed to load it');
  }

  // JSON Import / Export Modal
  const openJsonDialog = (): void => {
    const exportedJson = store.exportLibraryJson();

    jsonDialog.innerHTML =
      `<form method="dialog" class="dialog-inner">` +
      `<div class="dialog-header">` +
      `<h1 id="json-dialog-title">Library JSON Import / Export</h1>` +
      `<button type="button" class="btn btn-sm" id="json-close-x" aria-label="Close dialog">×</button>` +
      `</div>` +
      `<div class="dialog-body">` +
      `<div>` +
      `<label class="field-label" for="json-library-text">GlyphLibrary JSON (schema v1.0.0)</label>` +
      `<textarea id="json-library-text" class="textarea" rows="12" style="width:100%" autocorrect="off" autocapitalize="none" spellcheck="false" aria-describedby="json-import-error" autofocus></textarea>` +
      `</div>` +
      `<div class="tool-group" style="justify-content:space-between">` +
      `<label class="btn btn-sm" for="json-file-input" style="cursor:pointer">Load .json File<input id="json-file-input" type="file" accept=".json,application/json" class="visually-hidden"></label>` +
      `<div class="tool-group">` +
      `<button type="button" class="btn btn-sm" id="json-copy-btn">Copy JSON</button>` +
      `<button type="button" class="btn btn-sm" id="json-download-btn">Download .json</button>` +
      `</div>` +
      `</div>` +
      `<div class="alert-banner" id="json-import-error" role="alert" hidden></div>` +
      `</div>` +
      `<div class="dialog-footer">` +
      `<button type="button" class="btn" id="json-cancel-btn">Close</button>` +
      `<button type="submit" class="btn btn-primary">Validate &amp; Import</button>` +
      `</div>` +
      `</form>`;

    const textarea = jsonDialog.querySelector<HTMLTextAreaElement>('#json-library-text')!;
    const fileInput = jsonDialog.querySelector<HTMLInputElement>('#json-file-input')!;
    const copyBtn = jsonDialog.querySelector<HTMLButtonElement>('#json-copy-btn')!;
    const downloadBtn = jsonDialog.querySelector<HTMLButtonElement>('#json-download-btn')!;
    const errorEl = jsonDialog.querySelector<HTMLDivElement>('#json-import-error')!;

    textarea.value = exportedJson;

    jsonDialog.querySelector('#json-close-x')!.addEventListener('click', () => {
      jsonDialog.close('cancel');
    });
    jsonDialog.querySelector('#json-cancel-btn')!.addEventListener('click', () => {
      jsonDialog.close('cancel');
    });

    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        textarea.value = await file.text();
        errorEl.hidden = true;
        textarea.removeAttribute('aria-invalid');
      } catch (err) {
        errorEl.hidden = false;
        errorEl.textContent = err instanceof Error ? err.message : String(err);
      }
    });

    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(textarea.value);
        setStatus('Copied library JSON to clipboard');
      } catch {
        textarea.select();
        setStatus('Selected JSON for manual copy');
      }
    });

    downloadBtn.addEventListener('click', () => {
      downloadJson(textarea.value, 'kufic-chakobsa-library.json');
      setStatus('Downloaded library JSON');
    });

    const form = jsonDialog.querySelector('form')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const result = store.importLibraryJson(textarea.value);
      if (!result.ok) {
        textarea.setAttribute('aria-invalid', 'true');
        errorEl.hidden = false;
        errorEl.textContent = result.error;
        textarea.focus();
        return;
      }
      textarea.removeAttribute('aria-invalid');
      jsonDialog.returnValue = '';
      jsonDialog.close();
      setStatus('Validated and imported library JSON');
    });

    jsonDialog.showModal();
  };

  jsonBtn.addEventListener('click', openJsonDialog);

  // Reset to Seed Confirmation Modal
  const openResetDialog = (): void => {
    resetDialog.innerHTML =
      `<form method="dialog" class="dialog-inner">` +
      `<div class="dialog-header">` +
      `<h1 id="reset-dialog-title">Reset Library to Seed?</h1>` +
      `<button type="button" class="btn btn-sm" id="reset-close-x" aria-label="Close dialog">×</button>` +
      `</div>` +
      `<div class="dialog-body">` +
      `<p style="margin:0">This restores the Chakobsa starter library (all custom edits remain undoable via Undo / Cmd+Z).</p>` +
      `</div>` +
      `<div class="dialog-footer">` +
      `<button type="button" class="btn" id="reset-cancel-btn" autofocus>Cancel</button>` +
      `<button type="submit" class="btn btn-flag active">Reset to Seed</button>` +
      `</div>` +
      `</form>`;

    resetDialog.querySelector('#reset-close-x')!.addEventListener('click', () => {
      resetDialog.close('cancel');
    });
    resetDialog.querySelector('#reset-cancel-btn')!.addEventListener('click', () => {
      resetDialog.close('cancel');
    });
    resetDialog.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      store.resetToSeed();
      resetDialog.returnValue = '';
      resetDialog.close();
      setStatus('Reset library to Chakobsa starter seed');
    });

    resetDialog.showModal();
  };

  resetBtn.addEventListener('click', openResetDialog);

  // Global Undo/Redo Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) {
      return;
    }
    if (isEditableElement(e.target)) {
      return;
    }

    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;

    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      if (store.undo()) {
        setStatus('Undid last library edit');
      }
    } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey && e.ctrlKey)) {
      e.preventDefault();
      if (store.redo()) {
        setStatus('Redid library edit');
      }
    }
  });
}

mountApp();
