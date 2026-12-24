import { describe, expect, it } from 'vitest';
import { createSeedLibrary } from '../src/data/seedLibrary';
import {
  composeFrameLayout,
  composeLetterTile,
  composeLinearPhrase,
} from '../src/engine/composer';
import { parsePhrase } from '../src/engine/parser';
import type { RenderOptions } from '../src/model/types';
import {
  renderFrameSvg,
  renderLinearSvg,
  renderSpecimenSvg,
  renderTileSvg,
} from '../src/render/svgRenderer';

const defaultOpts: RenderOptions = {
  dotMode: 'normal',
  showChain: true,
  interGlyphGap: 1,
  showCaBase: false,
  showGuides: true,
  showHighlights: true,
  cellSize: 20,
};

function assertRootSvgAttrs(svg: string, expectedW: number, expectedH: number): void {
  expect(svg).toMatch(/^<svg\b[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  expect(svg).toContain(`width="${expectedW}"`);
  expect(svg).toContain(`height="${expectedH}"`);
  expect(svg).toContain(`viewBox="0 0 ${expectedW} ${expectedH}"`);
  expect(svg.endsWith('</svg>')).toBe(true);
}

describe('SVG renderer', () => {
  it('emits required root <svg> attributes across tile, linear, frame, and specimen renders', () => {
    const lib = createSeedLibrary();
    const tile = composeLetterTile(lib, { letterId: 'j', modifiers: [] }, defaultOpts);
    assertRootSvgAttrs(renderTileSvg(tile, defaultOpts), tile.cols * 20, tile.rows * 20);

    const layout = composeLinearPhrase(lib, parsePhrase('y:ai l:i s+n:i dh#'), defaultOpts);
    assertRootSvgAttrs(
      renderLinearSvg(layout, defaultOpts),
      layout.totalCols * 20,
      layout.rows * 20,
    );

    const frame = composeFrameLayout(lib, parsePhrase('E l:i'), {
      renderOptions: defaultOpts,
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: false,
    });
    assertRootSvgAttrs(
      renderFrameSvg(frame, defaultOpts),
      frame.totalWidthCols * 20,
      frame.totalHeightRows * 20,
    );

    const specimen = renderSpecimenSvg(lib, defaultOpts, 'all');
    expect(specimen).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+" viewBox="0 0 \d+ \d+">/,
    );
  });

  it('renders exact <rect> and 45° chamfer <polygon> coordinates for full, tl, tr, br, bl', () => {
    const lib = createSeedLibrary();
    const skel = lib.skeletons.find((s) => s.id === 'rasm-d-dh')!;
    skel.variants[0]!.cells = {
      '0,0': 'full',
      '0,1': 'tl',
      '0,2': 'tr',
      '0,3': 'br',
      '0,4': 'bl',
    };

    const tile = composeLetterTile(lib, { letterId: 'd', modifiers: [] }, defaultOpts);
    const svg = renderTileSvg(tile, defaultOpts);

    // s = 20
    expect(svg).toContain('<rect x="0" y="0" width="20" height="20" fill="#000000" />');
    expect(svg).toContain('<polygon points="20,0 40,0 20,20" fill="#000000" />');
    expect(svg).toContain('<polygon points="40,0 60,0 60,20" fill="#000000" />');
    expect(svg).toContain('<polygon points="80,0 80,20 60,20" fill="#000000" />');
    expect(svg).toContain('<polygon points="80,0 80,20 100,20" fill="#000000" />');
  });

  it('renders semantic <g data-layer="..."> groups in bottom-to-top order', () => {
    const lib = createSeedLibrary();
    const tile = composeLetterTile(
      lib,
      { letterId: 'j', variantId: 'extended', modifiers: ['i'] },
      defaultOpts,
    );
    const tileSvg = renderTileSvg(tile, defaultOpts);

    const tileLayers = ['guides', 'skeleton', 'dots', 'modifiers', 'highlights'];
    let lastIndex = -1;
    for (const layer of tileLayers) {
      const idx = tileSvg.indexOf(`<g data-layer="${layer}">`);
      expect(idx).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }

    const linearLayout = composeLinearPhrase(
      lib,
      parsePhrase('E j@extended:i'),
      defaultOpts,
    );
    const linearSvg = renderLinearSvg(linearLayout, defaultOpts);
    const linearLayers = ['guides', 'chain', 'skeleton', 'dots', 'modifiers', 'highlights'];
    let lastLinearIdx = -1;
    for (const layer of linearLayers) {
      const idx = linearSvg.indexOf(`<g data-layer="${layer}">`);
      expect(idx).toBeGreaterThan(lastLinearIdx);
      lastLinearIdx = idx;
    }
  });

  it('supports dotMode normal, minimized (0.4x centered), and hidden', () => {
    const lib = createSeedLibrary();
    // j dot is at '1,4' -> with cellSize = 20, origin (80, 20)
    const tile = composeLetterTile(lib, { letterId: 'j', modifiers: [] }, defaultOpts);

    const normalSvg = renderTileSvg(tile, { ...defaultOpts, dotMode: 'normal' });
    expect(normalSvg).toContain(
      '<g data-layer="dots"><rect x="80" y="20" width="20" height="20" fill="#000000" /></g>',
    );

    const minSvg = renderTileSvg(tile, { ...defaultOpts, dotMode: 'minimized' });
    // 0.4 * 20 = 8, offset = 0.3 * 20 = 6 -> (86, 26)
    expect(minSvg).toContain(
      '<g data-layer="dots"><rect x="86" y="26" width="8" height="8" fill="#000000" /></g>',
    );

    const hiddenSvg = renderTileSvg(tile, { ...defaultOpts, dotMode: 'hidden' });
    expect(hiddenSvg).toContain('<g data-layer="dots"></g>');

    // Also verify chamfer dot minimization scales vertices around cell center
    lib.letters.find((l) => l.id === 'j')!.dots = { '0,0': 'tl' };
    const chamferTile = composeLetterTile(lib, { letterId: 'j', modifiers: [] }, defaultOpts);
    const chamferMinSvg = renderTileSvg(chamferTile, { ...defaultOpts, dotMode: 'minimized' });
    // cell (0,0) center (10,10); tl vertices (0,0),(20,0),(0,20) scaled 0.4 -> (6,6),(14,6),(6,14)
    expect(chamferMinSvg).toContain(
      '<g data-layer="dots"><polygon points="6,6 14,6 6,14" fill="#000000" /></g>',
    );
  });

  it('produces clean #000000-only transparent SVGs when monochromeClean is true', () => {
    const lib = createSeedLibrary();
    const cleanOpts: RenderOptions = {
      ...defaultOpts,
      monochromeClean: true,
      showGuides: true,
      showHighlights: true,
    };

    const layout = composeLinearPhrase(lib, parsePhrase('E j@extended:i s+n:i dh#'), cleanOpts);
    const linearSvg = renderLinearSvg(layout, cleanOpts);

    expect(linearSvg).not.toContain('data-layer="guides"');
    expect(linearSvg).not.toContain('data-layer="highlights"');
    expect(linearSvg).not.toContain('#0d47a1');
    expect(linearSvg).not.toContain('#c62828');
    expect(linearSvg).not.toContain('#78909c');
    expect(linearSvg).not.toContain('#334155');

    const fills = [...linearSvg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    expect(fills.length).toBeGreaterThan(0);
    expect(fills.every((f) => f === '#000000')).toBe(true);

    const frame = composeFrameLayout(lib, parsePhrase('E l:i'), {
      renderOptions: cleanOpts,
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: false,
    });
    const frameSvg = renderFrameSvg(frame, cleanOpts);
    expect(frameSvg).not.toContain('data-layer="centerpiece"');
    expect(frameSvg).not.toContain('<text');
    expect(frameSvg).not.toContain('DUNE: PART 3');
    const frameFills = [...frameSvg.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    expect(frameFills.length).toBeGreaterThan(0);
    expect(frameFills.every((f) => f === '#000000')).toBe(true);
  });

  it('renders frame side rotation transforms (0°, 90°, 180°, 270°) and centerpiece when not clean', () => {
    const lib = createSeedLibrary();
    const frame = composeFrameLayout(lib, parsePhrase('E l:i'), {
      renderOptions: defaultOpts,
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: false,
    });
    const svg = renderFrameSvg(frame, defaultOpts);

    const s = 20;
    const nPx = frame.rows * s;
    const hPx = frame.sides.top.width * s;
    const vPx = frame.sides.right.height * s;

    expect(svg).toContain(`<g data-frame-side="top" transform="translate(${nPx}, 0)">`);
    expect(svg).toContain(
      `<g data-frame-side="right" transform="translate(${nPx + hPx + nPx}, ${nPx}) rotate(90)">`,
    );
    expect(svg).toContain(
      `<g data-frame-side="bottom" transform="translate(${nPx + hPx}, ${nPx + vPx + nPx}) rotate(180)">`,
    );
    expect(svg).toContain(
      `<g data-frame-side="left" transform="translate(0, ${nPx + vPx}) rotate(270)">`,
    );
    expect(svg).toContain('data-layer="centerpiece"');
    expect(svg).toContain('DUNE: PART 3');

    const uprightFrame = composeFrameLayout(lib, parsePhrase('E l:i'), {
      renderOptions: defaultOpts,
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: true,
    });
    const uprightSvg = renderFrameSvg(uprightFrame, defaultOpts);
    expect(uprightSvg).toContain(
      `<g data-frame-side="bottom" transform="translate(${nPx}, ${nPx + vPx})">`,
    );
  });

  it('renders chain links in #000000 when chainSameColor is true while preserving guides and modifiers', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('E l:i'), {
      ...defaultOpts,
      chainSameColor: true,
    });
    const svg = renderLinearSvg(layout, { ...defaultOpts, chainSameColor: true });
    const chainGroupMatch = /<g data-layer="chain">([\s\S]*?)<\/g>/.exec(svg);
    expect(chainGroupMatch).not.toBeNull();
    const chainFills = [...chainGroupMatch![1]!.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    expect(chainFills.length).toBeGreaterThan(0);
    expect(chainFills.every((f) => f === '#000000')).toBe(true);
    expect(svg).toContain('data-layer="guides"');
    expect(svg).toContain('fill="#0d47a1"');
  });

  it('uses dark-mode workspace ink (#f1f5f9) when darkMode is true, while keeping monochromeClean #000000', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('E l:i'), {
      ...defaultOpts,
      darkMode: true,
      chainSameColor: true,
    });
    const darkSvg = renderLinearSvg(layout, {
      ...defaultOpts,
      darkMode: true,
      chainSameColor: true,
    });
    expect(darkSvg).toContain('fill="#f1f5f9"');
    expect(darkSvg).toContain('fill="#60a5fa"');
    expect(darkSvg).toContain('stroke="#2b3648"');

    const cleanFromDark = renderLinearSvg(layout, {
      ...defaultOpts,
      darkMode: true,
      chainSameColor: true,
      monochromeClean: true,
    });
    const cleanFills = [...cleanFromDark.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    expect(cleanFills.length).toBeGreaterThan(0);
    expect(cleanFills.every((f) => f === '#000000')).toBe(true);
  });

  it('renders specimen contact sheet with all, flagged, shared, and variants filters', () => {
    const lib = createSeedLibrary();

    const allSvg = renderSpecimenSvg(lib, { ...defaultOpts, showCaBase: true }, 'all');
    expect([...allSvg.matchAll(/data-specimen-item="/g)]).toHaveLength(lib.letters.length);
    expect(allSvg).toContain('>J<');

    const flaggedSvg = renderSpecimenSvg(lib, defaultOpts, 'flagged');
    // rasm-ch-h-j (extended) shared by ch,h,j (3) + rasm-l (tall-arch) (1) = 4 items
    expect([...flaggedSvg.matchAll(/data-specimen-item="/g)]).toHaveLength(4);
    expect(flaggedSvg).toContain('Extended Flourish');
    expect(flaggedSvg).toContain('Tall Arch');

    const sharedSvg = renderSpecimenSvg(lib, defaultOpts, 'shared');
    // b, f, ch, h, d, dh, g, k, r, z, s, sh, t, th = 14 letters (j is forked onto j-base)
    expect([...sharedSvg.matchAll(/data-specimen-item="/g)]).toHaveLength(14);

    const variantsSvg = renderSpecimenSvg(lib, defaultOpts, 'variants');
    // rasm-ch-h-j (3*2=6) + rasm-s-sh (2*2=4) + rasm-d-dh (2*2=4) + rasm-l (1*2=2) = 16
    expect([...variantsSvg.matchAll(/data-specimen-item="/g)]).toHaveLength(16);

    const cleanSpecimen = renderSpecimenSvg(
      lib,
      { ...defaultOpts, monochromeClean: true },
      'shared',
    );
    expect(cleanSpecimen).not.toContain('<text');
    expect(cleanSpecimen).not.toContain('data-layer="guides"');
    const cleanFills = [...cleanSpecimen.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]);
    expect(cleanFills.every((f) => f === '#000000')).toBe(true);
  });

  it('renders specimen contact sheet with selected vowel or # final modifier', () => {
    const lib = createSeedLibrary();

    const uuSvg = renderSpecimenSvg(lib, { ...defaultOpts, proportional: true }, 'all', 'uu');
    expect([...uuSvg.matchAll(/data-specimen-item="/g)]).toHaveLength(lib.letters.length);
    expect(uuSvg).toContain('>b:uu<');
    expect(uuSvg).toContain('>dh:uu<');

    const finalSvg = renderSpecimenSvg(lib, { ...defaultOpts, proportional: true }, 'all', '#');
    expect([...finalSvg.matchAll(/data-specimen-item="/g)]).toHaveLength(lib.letters.length);
    expect(finalSvg).toContain('>b#<');
    expect(finalSvg).toContain('>dh#<');
  });
});
