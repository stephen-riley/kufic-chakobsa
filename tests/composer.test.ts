import { describe, expect, it } from 'vitest';
import { createSeedLibrary } from '../src/data/seedLibrary';
import {
  composeFrameLayout,
  composeLetterTile,
  composeLinearPhrase,
} from '../src/engine/composer';
import { parsePhrase } from '../src/engine/parser';
import type { GridRows, RenderOptions } from '../src/model/types';
import { renderLinearSvg } from '../src/render/svgRenderer';
import { createStore } from '../src/state/store';

const baseOpts: RenderOptions = {
  dotMode: 'normal',
  railMode: 'overlay',
  interGlyphGap: 1,
  showCaBase: false,
  showGuides: true,
  showHighlights: true,
};

describe('composition engine', () => {
  it('computes railRow === rows - 3 across grid heights 5, 7, 9, 11', () => {
    for (const rows of [5, 7, 9, 11] as GridRows[]) {
      const lib = createSeedLibrary();
      lib.gridConfig.rows = rows;
      const tile = composeLetterTile(lib, { letterId: 'l', modifiers: [] }, baseOpts);
      expect(tile.rows).toBe(rows);
      expect(tile.railRow).toBe(rows - 3);
      expect(tile.layers.rail[`${rows - 3},0`]).toBe('full');
      expect(tile.layers.rail[`${rows - 3},${tile.cols - 1}`]).toBe('full');
    }
  });

  it('places 0-gap conjuncts and inter-cluster railBridges in composeLinearPhrase', () => {
    const lib = createSeedLibrary();
    const clusters = parsePhrase('y:ai l:i s+n:i dh#');

    const gap1 = composeLinearPhrase(lib, clusters, { ...baseOpts, interGlyphGap: 1 });
    expect(gap1.placed).toHaveLength(5);

    const [pYai, pL, pS, pN, pDh] = gap1.placed;
    expect(pYai!.xCol).toBe(0);
    expect(pL!.xCol).toBe(pYai!.xCol + pYai!.tile.cols + 1);
    expect(pS!.xCol).toBe(pL!.xCol + pL!.tile.cols + 1);
    // 0-gap inside s+n:i conjunct
    expect(pN!.xCol).toBe(pS!.xCol + pS!.tile.cols);
    expect(pDh!.xCol).toBe(pN!.xCol + pN!.tile.cols + 1);
    expect(gap1.totalCols).toBe(pDh!.xCol + pDh!.tile.cols);

    // Rail bridges fill the 1-column gaps at railRow = 6
    expect(gap1.railBridges).toEqual({
      [`6,${pYai!.tile.cols}`]: 'full',
      [`6,${pL!.xCol + pL!.tile.cols}`]: 'full',
      [`6,${pN!.xCol + pN!.tile.cols}`]: 'full',
    });

    const gap2 = composeLinearPhrase(lib, clusters, { ...baseOpts, interGlyphGap: 2 });
    expect(gap2.placed[1]!.xCol).toBe(pYai!.tile.cols + 2);
    expect(Object.keys(gap2.railBridges)).toHaveLength(6);

    const gap0 = composeLinearPhrase(lib, clusters, { ...baseOpts, interGlyphGap: 0 });
    expect(gap0.placed[1]!.xCol).toBe(pYai!.tile.cols);
    expect(gap0.railBridges).toEqual({});

    const railHidden = composeLinearPhrase(lib, clusters, {
      ...baseOpts,
      interGlyphGap: 1,
      railMode: 'hidden',
    });
    expect(railHidden.railBridges).toEqual({});
  });

  it('expands widthDelta for ii/aa and shifts expanded columns for wide variants/anchors', () => {
    const lib = createSeedLibrary();

    const nIi = composeLetterTile(lib, { letterId: 'n', modifiers: ['ii'] }, baseOpts);
    expect(nIi.cols).toBe(12); // 9 + 3
    expect(nIi.layers.modifiers['2,9']).toBe('full');
    expect(nIi.layers.modifiers['2,10']).toBe('bl');
    expect(nIi.layers.modifiers['7,10']).toBe('tl');

    const nAa = composeLetterTile(lib, { letterId: 'n', modifiers: ['aa'] }, baseOpts);
    expect(nAa.cols).toBe(12);
    expect(nAa.layers.modifiers['6,11']).toBe('full');

    // j@extended has baseCols = 10 (defaultCols = 9), so mod col >= 9 shifts by +1
    const jExtIi = composeLetterTile(
      lib,
      { letterId: 'j', variantId: 'extended', modifiers: ['ii'] },
      baseOpts,
    );
    expect(jExtIi.cols).toBe(13);
    expect(jExtIi.layers.modifiers['2,10']).toBe('full');
    expect(jExtIi.layers.modifiers['2,11']).toBe('bl');

    // EE has baseCols = 11 (defaultCols = 9), so mod col >= 9 shifts by +2
    const eeIi = composeLetterTile(lib, { letterId: 'EE', modifiers: ['ii'] }, baseOpts);
    expect(eeIi.cols).toBe(14);
    expect(eeIi.layers.modifiers['2,11']).toBe('full');
    expect(eeIi.layers.modifiers['2,12']).toBe('bl');
  });

  it('suppresses dots on ! tokens (b!+s b!+sh) and applies dotOffsetsByVariant', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('b!+s b!+sh'), baseOpts);
    expect(layout.placed).toHaveLength(4);

    const [b1, s, b2, sh] = layout.placed;
    expect(b1!.tile.layers.dots).toEqual({});
    expect(s!.tile.layers.dots).toEqual({});
    expect(b2!.tile.layers.dots).toEqual({});
    expect(sh!.tile.layers.dots).toEqual({
      '5,3': 'full',
      '5,4': 'full',
      '5,5': 'full',
    });

    // dotOffsetsByVariant shifts dot coordinates and skips out-of-bounds shifted dots
    const j = lib.letters.find((l) => l.id === 'j')!;
    j.dotOffsetsByVariant = {
      default: { dRow: 1, dCol: 2 },
      extended: { dRow: 8, dCol: 0 }, // 1 + 8 = 9 >= 9 -> skipped
    };
    const jDefault = composeLetterTile(lib, { letterId: 'j', modifiers: [] }, baseOpts);
    expect(jDefault.layers.dots).toEqual({ '2,6': 'full' });

    const jExtended = composeLetterTile(
      lib,
      { letterId: 'j', variantId: 'extended', modifiers: [] },
      baseOpts,
    );
    expect(jExtended.layers.dots).toEqual({});
  });

  it('applies C-a base modifier only when showCaBase is true, consonant, and no explicit modifiers', () => {
    const lib = createSeedLibrary();
    const modA = lib.modifiers.find((m) => m.tokenKey === 'a')!;
    modA.cells = { '0,7': 'tr' };

    const bareWithCa = composeLetterTile(
      lib,
      { letterId: 'j', modifiers: [] },
      { ...baseOpts, showCaBase: true },
    );
    expect(bareWithCa.layers.modifiers).toEqual({ '0,7': 'tr' });

    const bareWithoutCa = composeLetterTile(
      lib,
      { letterId: 'j', modifiers: [] },
      { ...baseOpts, showCaBase: false },
    );
    expect(bareWithoutCa.layers.modifiers).toEqual({});

    const explicitVowel = composeLetterTile(
      lib,
      { letterId: 'j', modifiers: ['i'] },
      { ...baseOpts, showCaBase: true },
    );
    expect(explicitVowel.layers.modifiers['0,7']).toBeUndefined();
    expect(explicitVowel.layers.modifiers['0,1']).toBe('br');
    expect(explicitVowel.layers.modifiers['6,3']).toBe('full');

    const anchorWithCa = composeLetterTile(
      lib,
      { letterId: 'E', modifiers: [] },
      { ...baseOpts, showCaBase: true },
    );
    expect(anchorWithCa.layers.modifiers).toEqual({});
  });

  it('preserves baked rail carve-outs while extending widthDelta columns, vs full overlay', () => {
    const lib = createSeedLibrary();
    const nSkel = lib.skeletons.find((s) => s.id === 'rasm-n')!;
    nSkel.variants[0]!.railCells = {
      '6,0': 'full',
      '6,1': 'full',
      // deliberate carve-out at 6,2..6,4
      '6,5': 'full',
      '6,6': 'full',
      '6,7': 'full',
      '6,8': 'full',
    };

    const bakedExpanded = composeLetterTile(
      lib,
      { letterId: 'n', modifiers: ['ii'] },
      { ...baseOpts, railMode: 'baked' },
    );
    expect(bakedExpanded.layers.rail['6,2']).toBeUndefined();
    expect(bakedExpanded.layers.rail['6,3']).toBeUndefined();
    expect(bakedExpanded.layers.rail['6,5']).toBe('full');
    expect(bakedExpanded.layers.rail['6,9']).toBe('full');
    expect(bakedExpanded.layers.rail['6,10']).toBe('full');
    expect(bakedExpanded.layers.rail['6,11']).toBe('full');

    const overlayExpanded = composeLetterTile(
      lib,
      { letterId: 'n', modifiers: ['ii'] },
      { ...baseOpts, railMode: 'overlay' },
    );
    for (let c = 0; c < overlayExpanded.cols; c += 1) {
      expect(overlayExpanded.layers.rail[`6,${c}`]).toBe('full');
    }
  });

  it('filters out-of-bounds cells without clamping and throws on unknown letter or modifier', () => {
    const lib = createSeedLibrary();
    lib.gridConfig.rows = 5;
    // l has cells at row 6 ('6,2'..'6,5') and row 5 ('5,2'..'5,5'), and row 4 ('4,5'); j-base has '5,6' and '4,6'
    const lTile = composeLetterTile(lib, { letterId: 'l', modifiers: [] }, baseOpts);
    expect(lTile.rows).toBe(5);
    expect(lTile.layers.skeleton['6,2']).toBeUndefined();
    expect(lTile.layers.skeleton['5,2']).toBeUndefined();
    expect(lTile.layers.skeleton['4,5']).toBe('full');

    // Out-of-bounds dots at row 6 never clamp onto row 4
    const jLetter = lib.letters.find((l) => l.id === 'j')!;
    jLetter.dots = { '6,4': 'full' };
    const tile = composeLetterTile(lib, { letterId: 'j', modifiers: [] }, baseOpts);
    expect(tile.rows).toBe(5);
    expect(tile.layers.dots).toEqual({});
    expect(tile.layers.skeleton['6,6']).toBeUndefined();
    expect(tile.layers.skeleton['5,6']).toBeUndefined();
    expect(tile.layers.skeleton['4,6']).toBe('full');
    expect(Object.keys(tile.layers.dots)).toHaveLength(0);

    // Unknown letter or modifier throws
    expect(() =>
      composeLetterTile(lib, { letterId: 'missing', modifiers: [] }, baseOpts),
    ).toThrow();
    expect(() =>
      composeLetterTile(lib, { letterId: 'j', modifiers: ['unknown-mod'] }, baseOpts),
    ).toThrow();

    // Missing requested variant falls back to variants[0]
    const fallback = composeLetterTile(
      lib,
      { letterId: 'j', variantId: 'nonexistent', modifiers: [] },
      baseOpts,
    );
    expect(fallback.variant.id).toBe('default');
  });

  it('builds 4-side frame geometry, corner rail stubs, bottomUpright toggle, and centerPanel', () => {
    const lib = createSeedLibrary();
    const clusters = parsePhrase('y:ai l:i s+n:i dh#');

    const frameRot180 = composeFrameLayout(lib, clusters, {
      renderOptions: baseOpts,
      horizontalRepeats: 2,
      verticalRepeats: 1,
      bottomUpright: false,
    });

    const n = 9;
    const h = frameRot180.sides.top.layout.totalCols;
    const v = frameRot180.sides.right.layout.totalCols;

    expect(frameRot180.rows).toBe(n);
    expect(frameRot180.totalWidthCols).toBe(2 * n + h);
    expect(frameRot180.totalHeightRows).toBe(2 * n + v);

    expect(frameRot180.sides.top).toMatchObject({
      x: n,
      y: 0,
      width: h,
      height: n,
      rotationDeg: 0,
    });
    expect(frameRot180.sides.right).toMatchObject({
      x: n + h,
      y: n,
      width: n,
      height: v,
      rotationDeg: 90,
    });
    expect(frameRot180.sides.bottom).toMatchObject({
      x: n,
      y: n + v,
      width: h,
      height: n,
      rotationDeg: 180,
    });
    expect(frameRot180.sides.left).toMatchObject({
      x: 0,
      y: n,
      width: n,
      height: v,
      rotationDeg: 270,
    });

    // Corner positions and rail bridge cells (rIn = 6, rOut = 2)
    expect(frameRot180.corners.tl).toMatchObject({ x: 0, y: 0, size: n });
    expect(frameRot180.corners.tr).toMatchObject({ x: n + h, y: 0, size: n });
    expect(frameRot180.corners.br).toMatchObject({ x: n + h, y: n + v, size: n });
    expect(frameRot180.corners.bl).toMatchObject({ x: 0, y: n + v, size: n });

    expect(frameRot180.corners.tl.cells['6,6']).toBe('full');
    expect(frameRot180.corners.tl.cells['8,6']).toBe('full');
    expect(frameRot180.corners.tl.cells['6,8']).toBe('full');
    expect(frameRot180.corners.tr.cells['6,0']).toBe('full');
    expect(frameRot180.corners.tr.cells['6,2']).toBe('full');
    expect(frameRot180.corners.tr.cells['8,2']).toBe('full');
    // When bottomUpright === false, bottom rail is at mirrored row rOut = 2
    expect(frameRot180.corners.br.cells['2,2']).toBe('full');
    expect(frameRot180.corners.br.cells['0,2']).toBe('full');
    expect(frameRot180.corners.br.cells['2,0']).toBe('full');
    expect(frameRot180.corners.bl.cells['2,6']).toBe('full');
    expect(frameRot180.corners.bl.cells['0,6']).toBe('full');
    expect(frameRot180.corners.bl.cells['2,8']).toBe('full');

    expect(frameRot180.centerPanel).toEqual({
      x: n,
      y: n,
      width: h,
      height: v,
      title: 'DUNE: PART 3',
      subtitle: 'Chakobsa War Chant Panel',
    });

    // When bottomUpright === true, bottom rotation is 0° and br/bl connect down to rIn = 6
    const frameUpright = composeFrameLayout(lib, clusters, {
      renderOptions: { ...baseOpts, railMode: 'overlay' },
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: true,
      centerTitle: 'Custom Title',
      centerSubtitle: 'Custom Sub',
    });
    expect(frameUpright.sides.bottom.rotationDeg).toBe(0);
    expect(frameUpright.corners.br.cells['6,2']).toBe('full');
    expect(frameUpright.corners.bl.cells['6,6']).toBe('full');
    expect(frameUpright.centerPanel.title).toBe('Custom Title');
    expect(frameUpright.centerPanel.subtitle).toBe('Custom Sub');

    // Hidden rail produces empty corner cells
    const frameHiddenRail = composeFrameLayout(lib, clusters, {
      renderOptions: { ...baseOpts, railMode: 'hidden' },
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: false,
    });
    expect(frameHiddenRail.corners.tl.cells).toEqual({});
    expect(frameHiddenRail.corners.tr.cells).toEqual({});
    expect(frameHiddenRail.corners.br.cells).toEqual({});
    expect(frameHiddenRail.corners.bl.cells).toEqual({});
  });
});

describe('Gate 2 regression checks', () => {
  it('aligns mixed per-skeleton SkeletonSet.rows in composeLinearPhrase and renderLinearSvg', () => {
    const lib = createSeedLibrary();
    // Global gridConfig.rows = 9 (offset 3), while rasm-l has per-skeleton rows = 11
    lib.skeletons.find((s) => s.id === 'rasm-l')!.rows = 11;

    const opts: RenderOptions = { ...baseOpts, cellSize: 20 };
    const layout = composeLinearPhrase(lib, parsePhrase('E l n'), opts);

    expect(layout.rows).toBe(11);
    expect(layout.railRow).toBe(8);
    expect(layout.placed).toHaveLength(3);

    for (const placed of layout.placed) {
      expect(placed.tile.rows).toBe(11);
      expect(placed.tile.railRow).toBe(8);
      expect(placed.tile.layers.rail['8,0']).toBe('full');
      expect(placed.tile.layers.rail['6,0']).toBeUndefined();
    }

    // Rail bridges also sit on aligned railRow = 8
    expect(Object.keys(layout.railBridges).every((k) => k.startsWith('8,'))).toBe(true);

    const svg = renderLinearSvg(layout, opts);
    const expectedW = layout.totalCols * 20;
    const expectedH = 11 * 20;
    expect(svg).toContain(`width="${expectedW}" height="${expectedH}"`);
    expect(svg).toContain(`viewBox="0 0 ${expectedW} ${expectedH}"`);
  });

  it('migrates custom variant.railCells (with carved-out gap) on store.setGridRows(11) so baked + widthDelta stays on row 8', () => {
    const lib = createSeedLibrary();
    const nSkel = lib.skeletons.find((s) => s.id === 'rasm-n')!;
    nSkel.variants[0]!.railCells = {
      '6,0': 'full',
      '6,1': 'full',
      // carved-out gap at cols 2..4
      '6,5': 'full',
      '6,6': 'full',
      '6,7': 'full',
      '6,8': 'full',
    };

    const store = createStore(lib);
    store.setGridRows(11);

    const migratedLib = store.getState().library;
    expect(migratedLib.gridConfig.rows).toBe(11);
    const migratedRail = migratedLib.skeletons.find((s) => s.id === 'rasm-n')!.variants[0]!
      .railCells!;
    expect(migratedRail).toEqual({
      '8,0': 'full',
      '8,1': 'full',
      '8,5': 'full',
      '8,6': 'full',
      '8,7': 'full',
      '8,8': 'full',
    });

    const tile = composeLetterTile(
      migratedLib,
      { letterId: 'n', modifiers: ['ii'] },
      { ...baseOpts, railMode: 'baked' },
    );
    expect(tile.rows).toBe(11);
    expect(tile.railRow).toBe(8);
    expect(tile.cols).toBe(12);

    // Baked rail + widthDelta extension all sit on row 8, preserving gap 2..4 and zero split onto row 6
    expect(tile.layers.rail).toEqual({
      '8,0': 'full',
      '8,1': 'full',
      '8,5': 'full',
      '8,6': 'full',
      '8,7': 'full',
      '8,8': 'full',
      '8,9': 'full',
      '8,10': 'full',
      '8,11': 'full',
    });
  });

  it('trims tiles proportionally while preserving 1-col glyph gap and 0-col conjunct abutment', () => {
    const lib = createSeedLibrary();
    const propOpts: RenderOptions = { ...baseOpts, proportional: true, interGlyphGap: 1 };

    // l occupies cols 2..5 -> trims to 4 cols (0..3)
    const lTile = composeLetterTile(lib, { letterId: 'l', modifiers: [] }, propOpts);
    expect(lTile.cols).toBe(4);
    expect(lTile.layers.skeleton['2,0']).toBe('full');
    expect(lTile.layers.skeleton['2,3']).toBe('full');
    expect(lTile.layers.rail['6,0']).toBe('full');
    expect(lTile.layers.rail['6,3']).toBe('full');

    // t^3:a has ^3 in col 0 and t in cols 2..6 -> trims to 7 cols (0..6)
    const tGemTile = composeLetterTile(
      lib,
      { letterId: 't', geminate: 3, modifiers: ['a'] },
      propOpts,
    );
    expect(tGemTile.cols).toBe(7);
    expect(tGemTile.layers.modifiers['1,0']).toBe('full');

    // y:ai l:i s+n:i dh# with proportional=true
    const layout = composeLinearPhrase(lib, parsePhrase('y:ai l:i s+n:i dh#'), propOpts);
    const [pYai, pL, pS, pN, pDh] = layout.placed;
    expect(pYai!.tile.cols).toBe(5); // y (2..5) + ai (7,1..3 / 8,2)
    expect(pL!.tile.cols).toBe(5); // l (2..5) + i (1..3)
    expect(pS!.tile.cols).toBe(6); // s (2..7)
    expect(pN!.tile.cols).toBe(6); // n (2..6) + i (1..3)
    expect(pDh!.tile.cols).toBe(7); // dh (2..6) + # (5,7 / 7,6..8 / 8,7)

    // 1-col gap between separate glyphs, 0-col gap inside s+n:i
    expect(pL!.xCol).toBe(pYai!.xCol + pYai!.tile.cols + 1);
    expect(pS!.xCol).toBe(pL!.xCol + pL!.tile.cols + 1);
    expect(pN!.xCol).toBe(pS!.xCol + pS!.tile.cols);
    expect(pDh!.xCol).toBe(pN!.xCol + pN!.tile.cols + 1);
  });

  it('applies vowel modifiers only on the last consonant of a conjunct cluster', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('t^3:e+n:i b!+s:a'), {
      ...baseOpts,
      proportional: true,
    });
    const [pT, pN, pB, pS] = layout.placed;

    // Non-last token t^3:e keeps ^3 geminate, strips :e vowel
    expect(pT!.tile.layers.modifiers['1,0']).toBe('full'); // ^3 kept
    expect(pT!.tile.layers.modifiers['7,2']).toBeUndefined(); // :e stripped
    expect(pT!.tile.layers.modifiers['7,3']).toBeUndefined();

    // Last conjunct token n:i keeps :i vowel (trimmed cols 1..6 -> dx = -1)
    expect(pN!.tile.layers.modifiers['0,0']).toBe('br'); // i at 0,1 shifted by -1 -> 0,0
    expect(pN!.tile.layers.modifiers['6,2']).toBe('full'); // i at 6,3 shifted by -1 -> 6,2

    // b!+s:a keeps ! dropDot on b
    expect(pB!.tile.layers.dots).toEqual({});
    expect(pS!.tile.token.modifiers).toEqual(['a']);
  });

  it('composes the standalone gem letter with 3 left dots and a vertical bar in proportional layout', () => {
    const lib = createSeedLibrary();
    const propOpts: RenderOptions = { ...baseOpts, proportional: true, interGlyphGap: 1 };

    const gemTile = composeLetterTile(lib, { letterId: 'gem', modifiers: [] }, propOpts);
    expect(gemTile.cols).toBe(2);
    // 3 dots on col 0 (trimmed from col 1)
    expect(gemTile.layers.dots).toEqual({
      '1,0': 'full',
      '3,0': 'full',
      '5,0': 'full',
    });
    // Vertical bar on col 1 (trimmed from col 2)
    expect(gemTile.layers.skeleton).toEqual({
      '1,1': 'full',
      '2,1': 'full',
      '3,1': 'full',
      '4,1': 'full',
      '5,1': 'full',
    });

    // Works seamlessly in a conjunct like gem+b:a
    const layout = composeLinearPhrase(lib, parsePhrase('gem+b:a'), propOpts);
    const [pGem, pB] = layout.placed;
    expect(pGem!.tile.cols).toBe(2);
    expect(pB!.xCol).toBe(2);
  });
});
