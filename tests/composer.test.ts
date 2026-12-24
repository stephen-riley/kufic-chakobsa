import { describe, expect, it } from 'vitest';
import { createSeedLibrary } from '../src/data/seedLibrary';
import {
  buildSpecimenToken,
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
  showChain: true,
  interGlyphGap: 1,
  showCaBase: false,
  showGuides: true,
  showHighlights: true,
};

describe('composition engine', () => {
  it('computes chainRow === Math.floor(rows / 2) across grid heights 5, 7, 9, 11 without interior tile rail', () => {
    for (const rows of [5, 7, 9, 11] as GridRows[]) {
      const lib = createSeedLibrary();
      lib.gridConfig.rows = rows;
      const tile = composeLetterTile(lib, { letterId: 'l', modifiers: [] }, baseOpts);
      expect(tile.rows).toBe(rows);
      expect(tile.chainRow).toBe(Math.floor(rows / 2));
      expect('rail' in tile.layers).toBe(false);
    }
  });

  it('places 0-gap conjuncts and 1..3 px inter-cluster chainBridges on center row in composeLinearPhrase', () => {
    const lib = createSeedLibrary();
    const clusters = parsePhrase('y:ai l:i s+n:i dh#');

    const gap1 = composeLinearPhrase(lib, clusters, { ...baseOpts, interGlyphGap: 1 });
    expect(gap1.placed).toHaveLength(4);
    expect(gap1.chainRow).toBe(4);

    const [pYai, pL, pSnI, pDh] = gap1.placed;
    expect(pYai!.xCol).toBe(0);
    expect(pL!.xCol).toBe(pYai!.xCol + pYai!.tile.cols + 1);
    expect(pSnI!.xCol).toBe(pL!.xCol + pL!.tile.cols + 1);
    expect(pDh!.xCol).toBe(pSnI!.xCol + pSnI!.tile.cols + 1);
    expect(gap1.totalCols).toBe(pDh!.xCol + pDh!.tile.cols);

    // Chain bridges fill the 1-column gaps at chainRow = 4, only between clusters
    expect(gap1.chainBridges).toEqual({
      [`4,${pYai!.tile.cols}`]: 'full',
      [`4,${pL!.xCol + pL!.tile.cols}`]: 'full',
      [`4,${pSnI!.xCol + pSnI!.tile.cols}`]: 'full',
    });

    const gap3 = composeLinearPhrase(lib, clusters, { ...baseOpts, interGlyphGap: 3 });
    expect(gap3.placed[1]!.xCol).toBe(pYai!.tile.cols + 3);
    expect(Object.keys(gap3.chainBridges)).toHaveLength(9);

    const gap0 = composeLinearPhrase(lib, clusters, { ...baseOpts, interGlyphGap: 0 });
    expect(gap0.placed[1]!.xCol).toBe(pYai!.tile.cols);
    expect(gap0.chainBridges).toEqual({});

    // Hiding chain preserves spacing while omitting bridge cells
    const chainHidden = composeLinearPhrase(lib, clusters, {
      ...baseOpts,
      interGlyphGap: 2,
      showChain: false,
    });
    expect(chainHidden.placed[1]!.xCol).toBe(pYai!.tile.cols + 2);
    expect(chainHidden.chainBridges).toEqual({});
  });

  it('anchors 3-zone modifiers (left, middle, right) relative to variable-width glyphs non-proportionally', () => {
    const lib = createSeedLibrary();

    // n spans cols 2..6 (width 5); ii right zone is rightCols=2 -> placed at cols 7..8 (9 total)
    const nIi = composeLetterTile(lib, { letterId: 'n', modifiers: ['ii'] }, baseOpts);
    expect(nIi.cols).toBe(9);
    expect(nIi.layers.modifiers['1,7']).toBe('full'); // right col 0 -> 7 + 0 = 7
    expect(nIi.layers.modifiers['2,8']).toBe('full'); // right col 1 -> 7 + 1 = 8
    expect(nIi.layers.modifiers['1,8']).toBe('bl');
    expect(nIi.layers.modifiers['7,8']).toBe('tl');

    // n:aa places rightCols=2 at cols 7..8 (9 total)
    const nAa = composeLetterTile(lib, { letterId: 'n', modifiers: ['aa'] }, baseOpts);
    expect(nAa.cols).toBe(9);
    expect(nAa.layers.modifiers['1,7']).toBe('full');
    expect(nAa.layers.modifiers['8,8']).toBe('full');

    // n:iu places rightCols=3 right after col 6 at cols 7..9 (10 total)
    const nIu = composeLetterTile(lib, { letterId: 'n', modifiers: ['iu'] }, baseOpts);
    expect(nIu.cols).toBe(10);
    expect(nIu.layers.modifiers['1,8']).toBe('full');
    expect(nIu.layers.modifiers['1,9']).toBe('bl');

    // j@extended spans cols 2..7 (baseCols=10); ii right zone attaches right after col 7 at cols 8..9
    const jExtIi = composeLetterTile(
      lib,
      { letterId: 'j', variantId: 'extended', modifiers: ['ii'] },
      baseOpts,
    );
    expect(jExtIi.cols).toBe(10);
    expect(jExtIi.layers.modifiers['1,8']).toBe('full');
    expect(jExtIi.layers.modifiers['2,9']).toBe('full');
    expect(jExtIi.layers.modifiers['1,9']).toBe('bl');

    // E spans cols 2..5 (baseCols=9); ii right zone attaches right after col 5 at cols 6..7 (9 total)
    const eIi = composeLetterTile(lib, { letterId: 'E', modifiers: ['ii'] }, baseOpts);
    expect(eIi.cols).toBe(9);
    expect(eIi.layers.modifiers['1,6']).toBe('full');
    expect(eIi.layers.modifiers['2,7']).toBe('full');
    expect(eIi.layers.modifiers['1,7']).toBe('bl');
  });

  it('suppresses dots on ! tokens (b!+s b!+sh) and applies dotOffsetsByVariant', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('b!+s b!+sh'), baseOpts);
    expect(layout.placed).toHaveLength(2);

    const [bs, bsh] = layout.placed;
    expect(bs!.tile.layers.dots).toEqual({});
    // b (width 5 -> cols 0..4) + sh (width 6 -> cols 5..10): sh dots shift by +5
    expect(bsh!.tile.layers.dots).toEqual({
      '5,6': 'full',
      '5,7': 'full',
      '5,8': 'full',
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
    modA.middleCols = 1;
    modA.middleCells = { '0,0': 'tr' };

    const bareWithCa = composeLetterTile(
      lib,
      { letterId: 'j', modifiers: [] },
      { ...baseOpts, showCaBase: true },
    );
    expect(bareWithCa.layers.modifiers).toEqual({ '0,4': 'tr' });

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
    expect(explicitVowel.layers.modifiers['0,4']).toBeUndefined();
    expect(explicitVowel.layers.modifiers['0,0']).toBe('br');

    const anchorWithCa = composeLetterTile(
      lib,
      { letterId: 'E', modifiers: [] },
      { ...baseOpts, showCaBase: true },
    );
    expect(anchorWithCa.layers.modifiers).toEqual({});
  });

  it('never draws chain links inside glyph or conjunct columns', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('n s+n:i'), {
      ...baseOpts,
      proportional: true,
      interGlyphGap: 2,
      showChain: true,
    });
    expect(layout.placed).toHaveLength(2);
    const [pN, pSnI] = layout.placed;
    // Chain link sits strictly in the 2 gap columns between n and s+n:i
    expect(layout.chainBridges).toEqual({
      [`4,${pN!.tile.cols}`]: 'full',
      [`4,${pN!.tile.cols + 1}`]: 'full',
    });
    expect(pSnI!.xCol).toBe(pN!.tile.cols + 2);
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

    // Corner positions and symmetrical center-row chain elbow cells (chainRow = 4)
    expect(frameRot180.corners.tl).toMatchObject({ x: 0, y: 0, size: n });
    expect(frameRot180.corners.tr).toMatchObject({ x: n + h, y: 0, size: n });
    expect(frameRot180.corners.br).toMatchObject({ x: n + h, y: n + v, size: n });
    expect(frameRot180.corners.bl).toMatchObject({ x: 0, y: n + v, size: n });

    expect(frameRot180.corners.tl.cells['4,4']).toBe('full');
    expect(frameRot180.corners.tl.cells['8,4']).toBe('full');
    expect(frameRot180.corners.tl.cells['4,8']).toBe('full');
    expect(frameRot180.corners.tr.cells['4,0']).toBe('full');
    expect(frameRot180.corners.tr.cells['4,4']).toBe('full');
    expect(frameRot180.corners.tr.cells['8,4']).toBe('full');
    expect(frameRot180.corners.br.cells['4,4']).toBe('full');
    expect(frameRot180.corners.br.cells['0,4']).toBe('full');
    expect(frameRot180.corners.br.cells['4,0']).toBe('full');
    expect(frameRot180.corners.bl.cells['4,4']).toBe('full');
    expect(frameRot180.corners.bl.cells['0,4']).toBe('full');
    expect(frameRot180.corners.bl.cells['4,8']).toBe('full');

    expect(frameRot180.centerPanel).toEqual({
      x: n,
      y: n,
      width: h,
      height: v,
      title: 'DUNE: PART 3',
      subtitle: 'Chakobsa War Chant Panel',
    });

    // When bottomUpright === true, bottom rotation is 0° and br/bl still meet row/col 4 symmetrically
    const frameUpright = composeFrameLayout(lib, clusters, {
      renderOptions: { ...baseOpts, showChain: true },
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: true,
      centerTitle: 'Custom Title',
      centerSubtitle: 'Custom Sub',
    });
    expect(frameUpright.sides.bottom.rotationDeg).toBe(0);
    expect(frameUpright.corners.br.cells['4,0']).toBe('full');
    expect(frameUpright.corners.bl.cells['4,8']).toBe('full');
    expect(frameUpright.centerPanel.title).toBe('Custom Title');
    expect(frameUpright.centerPanel.subtitle).toBe('Custom Sub');

    // Hidden chain produces empty corner cells
    const frameHiddenChain = composeFrameLayout(lib, clusters, {
      renderOptions: { ...baseOpts, showChain: false },
      horizontalRepeats: 1,
      verticalRepeats: 1,
      bottomUpright: false,
    });
    expect(frameHiddenChain.corners.tl.cells).toEqual({});
    expect(frameHiddenChain.corners.tr.cells).toEqual({});
    expect(frameHiddenChain.corners.br.cells).toEqual({});
    expect(frameHiddenChain.corners.bl.cells).toEqual({});
  });
});

describe('Gate 2 regression checks', () => {
  it('aligns mixed per-skeleton SkeletonSet.rows in composeLinearPhrase and renderLinearSvg', () => {
    const lib = createSeedLibrary();
    // Global gridConfig.rows = 9 (chainRow 4), while rasm-l has per-skeleton rows = 11 (chainRow 5)
    lib.skeletons.find((s) => s.id === 'rasm-l')!.rows = 11;

    const opts: RenderOptions = { ...baseOpts, cellSize: 20 };
    const layout = composeLinearPhrase(lib, parsePhrase('E l n'), opts);

    expect(layout.rows).toBe(11);
    expect(layout.chainRow).toBe(5);
    expect(layout.placed).toHaveLength(3);

    for (const placed of layout.placed) {
      expect(placed.tile.rows).toBe(11);
      expect(placed.tile.chainRow).toBe(5);
    }

    // Chain bridges sit on aligned chainRow = 5
    expect(Object.keys(layout.chainBridges).every((k) => k.startsWith('5,'))).toBe(true);

    const svg = renderLinearSvg(layout, opts);
    const expectedW = layout.totalCols * 20;
    const expectedH = 11 * 20;
    expect(svg).toContain(`width="${expectedW}" height="${expectedH}"`);
    expect(svg).toContain(`viewBox="0 0 ${expectedW} ${expectedH}"`);
  });

  it('updates gridConfig.rows via store.setGridRows(11) and updates chainRow accordingly', () => {
    const lib = createSeedLibrary();
    const store = createStore(lib);
    store.setGridRows(11);

    const updatedLib = store.getState().library;
    expect(updatedLib.gridConfig.rows).toBe(11);

    const layout = composeLinearPhrase(updatedLib, parsePhrase('n l'), baseOpts);
    expect(layout.rows).toBe(11);
    expect(layout.chainRow).toBe(5);
    expect(Object.keys(layout.chainBridges)).toEqual([`5,${layout.placed[0]!.tile.cols}`]);
  });

  it('trims tiles proportionally while preserving 1-col glyph gap and 0-col conjunct abutment', () => {
    const lib = createSeedLibrary();
    const propOpts: RenderOptions = { ...baseOpts, proportional: true, interGlyphGap: 1 };

    // l occupies cols 2..5 -> trims to 4 cols (0..3)
    const lTile = composeLetterTile(lib, { letterId: 'l', modifiers: [] }, propOpts);
    expect(lTile.cols).toBe(4);
    expect(lTile.layers.skeleton['1,0']).toBe('full');
    expect(lTile.layers.skeleton['1,3']).toBe('full');

    // t^3:a has ^3 leftCols=2 (col 0 dots, col 1 air gap) + t width 5 -> trims to 7 cols (0..6)
    const tGemTile = composeLetterTile(
      lib,
      { letterId: 't', geminate: 3, modifiers: ['a'] },
      propOpts,
    );
    expect(tGemTile.cols).toBe(7);
    expect(tGemTile.layers.modifiers['1,0']).toBe('full');

    // y:ai l:i s+n:i dh# with proportional=true
    const layout = composeLinearPhrase(lib, parsePhrase('y:ai l:i s+n:i dh#'), propOpts);
    const [pYai, pL, pSnI, pDh] = layout.placed;
    expect(pYai!.tile.cols).toBe(5); // y (width 5, 2..6) + centered ai (middleCols 3)
    expect(pL!.tile.cols).toBe(6);   // i (leftCols 2) + l (width 4)
    expect(pSnI!.tile.cols).toBe(13); // i (leftCols 2, cols 0..1) + s (cols 2..7) + n (cols 8..12)
    expect(pDh!.tile.cols).toBe(5);  // dh (width 5) + centered # (middleCols 5)

    // Verify s and n abut at 0 gap and i sits on the left of BOTH combined
    expect(pSnI!.tile.layers.modifiers['0,0']).toBe('br'); // i left zone
    expect(pSnI!.tile.layers.modifiers['6,1']).toBe('full');
    expect(pSnI!.tile.layers.skeleton['2,2']).toBe('full'); // s starts at col 2
    expect(pSnI!.tile.layers.skeleton['6,7']).toBe('full'); // s ends at col 7
    expect(pSnI!.tile.layers.skeleton['5,8']).toBe('full'); // n starts immediately at col 8 (0 gap!)

    // 1-col gap between separate clusters
    expect(pL!.xCol).toBe(pYai!.xCol + pYai!.tile.cols + 1);
    expect(pSnI!.xCol).toBe(pL!.xCol + pL!.tile.cols + 1);
    expect(pDh!.xCol).toBe(pSnI!.xCol + pSnI!.tile.cols + 1);
  });

  it('applies vowel modifiers to the combined conjunct cluster (not on non-last letters)', () => {
    const lib = createSeedLibrary();
    const layout = composeLinearPhrase(lib, parsePhrase('t^3:e+n:i b!+s:a'), {
      ...baseOpts,
      proportional: true,
    });
    const [pTn, pBs] = layout.placed;

    // t (width 5) + n (width 5) = 10; :i (leftCols 2) + ^3 (leftCols 2) both left of combined t+n (cols 4..13)
    expect(pTn!.tile.cols).toBe(14);
    expect(pTn!.tile.layers.modifiers['1,0']).toBe('full'); // ^3 kept at cols 0..1
    expect(pTn!.tile.layers.modifiers['0,2']).toBe('br');   // :i at cols 2..3
    expect(pTn!.tile.layers.modifiers['6,3']).toBe('full');
    expect(pTn!.tile.layers.modifiers['7,2']).toBeUndefined(); // :e stripped from non-last t
    expect(pTn!.tile.layers.skeleton['2,4']).toBe('full'); // t begins at col 4
    expect(pTn!.tile.layers.skeleton['5,9']).toBe('full'); // n begins at col 9 (0 gap after t 4..8)

    // b!+s:a keeps ! dropDot on b
    expect(pBs!.tile.layers.dots).toEqual({});
    expect(pBs!.tile.cols).toBe(11); // b (5) + s (6)
  });

  it('supports left/right abutment, middle-zone centering & overwriting, and negative left shift', () => {
    const lib = createSeedLibrary();
    const propOpts: RenderOptions = { ...baseOpts, proportional: true, interGlyphGap: 1 };

    // uu has top-left hook (leftCols 2) and lower-right hook (rightCols 3)
    const yUu = composeLetterTile(lib, { letterId: 'y', modifiers: ['uu'] }, propOpts);
    // leftCols 2 (cols 0..1) + y (width 5, cols 2..6) + rightCols 3 (cols 7..9) = 10 cols
    expect(yUu.cols).toBe(10);
    expect(yUu.layers.modifiers['1,0']).toBe('br');
    expect(yUu.layers.modifiers['1,1']).toBe('full');
    expect(yUu.layers.skeleton['2,2']).toBe('full'); // y starts at col 2
    expect(yUu.layers.modifiers['7,7']).toBe('full'); // right hook starts immediately after y col 6 -> col 7
    expect(yUu.layers.modifiers['8,9']).toBe('tl');

    // Even when a glyph sits at col 0, left zone shifts everything right cleanly instead of clipping
    lib.skeletons.find((s) => s.id === 'rasm-d-dh')!.variants[0]!.cells = {
      '2,0': 'full',
      '6,0': 'full',
      '6,1': 'full',
    };
    const dAtZeroUu = composeLetterTile(lib, { letterId: 'd', modifiers: ['uu'] }, propOpts);
    expect(dAtZeroUu.cols).toBe(7); // left 2 + d 2 + right 3
    expect(dAtZeroUu.layers.modifiers['1,0']).toBe('br');
    expect(dAtZeroUu.layers.skeleton['2,2']).toBe('full');
    expect(dAtZeroUu.layers.modifiers['7,4']).toBe('full');

    // Middle zone centers on glyph and overwrites underlying skeleton cells
    const modAi = lib.modifiers.find((m) => m.id === 'ai')!;
    modAi.middleCols = 3;
    modAi.middleCells = { '6,1': 'tr', '7,1': 'full' }; // 6,1 overlaps rail/bottom bar of d (width 5: 2..6 -> center at 3..5 -> 6,4)
    const dAi = composeLetterTile(lib, { letterId: 'n', modifiers: ['ai'] }, propOpts);
    // n occupies cols 2..6 (width 5 -> trimmed cols 0..4), middle at cols 1..3 -> (6,1) lands on (6,2)
    expect(dAi.layers.modifiers['6,2']).toBe('tr');
    expect(dAi.layers.skeleton['6,2']).toBeUndefined();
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
    expect(layout.placed).toHaveLength(1);
    const [pGemB] = layout.placed;
    expect(pGemB!.tile.cols).toBe(7); // gem (cols 0..1) + b (cols 2..6)
    expect(pGemB!.tile.layers.skeleton['1,1']).toBe('full');
    expect(pGemB!.tile.layers.skeleton['2,2']).toBe('full'); // b abuts gem at col 2 with 0 gap
  });

  it('builds specimen tokens for bare, C-a, vowel, and final # selections', () => {
    const lib = createSeedLibrary();

    const bare = buildSpecimenToken('b', '');
    expect(bare).toEqual({ token: { letterId: 'b', variantId: undefined, modifiers: [] }, showCaBase: false });

    const ca = buildSpecimenToken('b', 'a');
    expect(ca).toEqual({ token: { letterId: 'b', variantId: undefined, modifiers: [] }, showCaBase: true });

    const uu = buildSpecimenToken('b', 'uu');
    expect(uu).toEqual({ token: { letterId: 'b', variantId: undefined, modifiers: ['uu'] }, showCaBase: false });

    const fin = buildSpecimenToken('dh', '#', 'chamfered');
    expect(fin).toEqual({
      token: { letterId: 'dh', variantId: 'chamfered', modifiers: [], finalMark: true },
      showCaBase: false,
    });

    // Even if showCaBase is accidentally true alongside finalMark, a final token must not also inject C-a
    const finalWithCaTrue = composeLetterTile(lib, fin.token, { ...baseOpts, showCaBase: true });
    const finalWithCaFalse = composeLetterTile(lib, fin.token, { ...baseOpts, showCaBase: false });
    expect(finalWithCaTrue.layers.modifiers).toEqual(finalWithCaFalse.layers.modifiers);
  });
});
