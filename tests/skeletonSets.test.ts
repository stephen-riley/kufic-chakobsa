import { describe, expect, it } from 'vitest';
import { createSeedLibrary } from '../src/data/seedLibrary';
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
  renameVariant,
  reorderVariants,
  shiftModifierHorizontal,
  shiftModifierVertical,
  shiftSymbolHorizontal,
  shiftSymbolVertical,
  toggleVariantFlag,
  uncombineLetter,
} from '../src/model/skeletonSets';
import type { GlyphLibrary } from '../src/model/types';

function getSkeleton(lib: GlyphLibrary, id: string) {
  const found = lib.skeletons.find((s) => s.id === id);
  if (!found) {
    throw new Error(`Expected skeleton ${id}`);
  }
  return found;
}

function getLetter(lib: GlyphLibrary, id: string) {
  const found = lib.letters.find((l) => l.id === id);
  if (!found) {
    throw new Error(`Expected letter ${id}`);
  }
  return found;
}

describe('skeletonSets pure domain operations', () => {
  it('getLettersForSkeleton returns all letters sharing a skeleton ID', () => {
    const lib = createSeedLibrary();
    expect(getLettersForSkeleton(lib, 'rasm-ch-h-j').map((l) => l.id)).toEqual(['ch', 'h']);
    expect(getLettersForSkeleton(lib, 'j-base').map((l) => l.id)).toEqual(['j']);
    expect(getLettersForSkeleton(lib, 'rasm-b-f').map((l) => l.id)).toEqual(['b', 'f']);
    expect(getLettersForSkeleton(lib, 'rasm-s-sh').map((l) => l.id)).toEqual(['s', 'sh']);
    expect(getLettersForSkeleton(lib, 'rasm-d-dh').map((l) => l.id)).toEqual(['d', 'dh']);
    expect(getLettersForSkeleton(lib, 'rasm-g-k').map((l) => l.id)).toEqual(['g', 'k']);
    expect(getLettersForSkeleton(lib, 'rasm-r-z').map((l) => l.id)).toEqual(['r', 'z']);
    expect(getLettersForSkeleton(lib, 'rasm-t-th').map((l) => l.id)).toEqual(['t', 'th']);
    expect(getLettersForSkeleton(lib, 'nonexistent')).toEqual([]);
  });

  describe('combineLetters', () => {
    it('combines separate letters onto a base skeleton, preserves dots, propagates shared edits, and prunes orphans', () => {
      let lib = createSeedLibrary();
      // Start with ch, h, j on separate skeletons by uncombining h first (j is already on j-base)
      lib = uncombineLetter(lib, 'h');

      const hForkId = getLetter(lib, 'h').skeletonId;
      expect(hForkId).not.toBe('rasm-ch-h-j');

      // Give h an incompatible defaultVariantId and a variant dot offset to check preservation/cleanup
      const hLetter = getLetter(lib, 'h');
      hLetter.defaultVariantId = 'nonexistent-on-base';
      hLetter.dotOffsetsByVariant = { default: { dRow: 0, dCol: 1 } };

      const combined = combineLetters(lib, ['ch', 'h', 'j'], 'rasm-ch-h-j');

      expect(getLettersForSkeleton(combined, 'rasm-ch-h-j').map((l) => l.id)).toEqual([
        'ch',
        'h',
        'j',
      ]);

      // Distinct dots and labels preserved
      expect(getLetter(combined, 'ch').dots).toEqual({
        '3,3': 'full',
        '4,2': 'full',
        '5,3': 'full',
      });
      expect(getLetter(combined, 'h').dots).toEqual({});
      expect(getLetter(combined, 'j').dots).toEqual({ '1,4': 'full' });
      expect(getLetter(combined, 'h').dotOffsetsByVariant).toEqual({
        default: { dRow: 0, dCol: 1 },
      });
      expect(getLetter(combined, 'h').defaultVariantId).toBeUndefined();

      // Orphaned skeletons pruned
      expect(combined.skeletons.some((s) => s.id === hForkId)).toBe(false);
      expect(combined.skeletons.some((s) => s.id === 'j-base')).toBe(false);

      // Shared edit on base skeleton is seen by all combined letters
      const sharedSkeleton = getSkeleton(combined, 'rasm-ch-h-j');
      sharedSkeleton.variants[0]!.cells['4,4'] = 'tl';
      for (const id of ['ch', 'h', 'j']) {
        const letter = getLetter(combined, id);
        expect(getSkeleton(combined, letter.skeletonId).variants[0]!.cells['4,4']).toBe('tl');
      }
    });

    it('preserves defaultVariantId when it exists on baseSkeletonId', () => {
      const lib = createSeedLibrary();
      getLetter(lib, 'l').defaultVariantId = 'default';
      const combined = combineLetters(lib, ['l', 'n'], 'rasm-ch-h-j');
      expect(getLetter(combined, 'l').defaultVariantId).toBe('default');
      expect(combined.skeletons.some((s) => s.id === 'rasm-l')).toBe(false);
    });

    it('rejects < 2 unique letters and invalid letter or skeleton IDs', () => {
      const lib = createSeedLibrary();
      expect(() => combineLetters(lib, [], 'rasm-ch-h-j')).toThrow();
      expect(() => combineLetters(lib, ['j'], 'rasm-ch-h-j')).toThrow();
      expect(() => combineLetters(lib, ['j', 'j'], 'rasm-ch-h-j')).toThrow();
      expect(() => combineLetters(lib, ['j', 'missing'], 'rasm-ch-h-j')).toThrow();
      expect(() => combineLetters(lib, ['j', 'h'], 'missing-skeleton')).toThrow();
    });
  });

  describe('uncombineLetter', () => {
    it('deep-clones all variants, cols, railCells, highlightCells, and flags, and isolates future edits', () => {
      const lib = createSeedLibrary();
      const source = getSkeleton(lib, 'rasm-ch-h-j');
      source.rows = 7;
      source.defaultCols = 7;
      source.variants[0]!.railCells = { '5,1': 'full', '5,2': 'bl' };

      const forked = uncombineLetter(lib, 'ch');

      expect(getLettersForSkeleton(forked, 'rasm-ch-h-j').map((l) => l.id)).toEqual(['h']);
      const ch = getLetter(forked, 'ch');
      expect(ch.skeletonId).not.toBe('rasm-ch-h-j');
      expect(getLettersForSkeleton(forked, ch.skeletonId).map((l) => l.id)).toEqual(['ch']);

      const forkedSkel = getSkeleton(forked, ch.skeletonId);
      const origSkel = getSkeleton(forked, 'rasm-ch-h-j');

      expect(forkedSkel.name).toBe('ch (forked from Ch / H / J Rasm)');
      expect(forkedSkel.rows).toBe(7);
      expect(forkedSkel.defaultCols).toBe(7);
      expect(forkedSkel.variants).toEqual(origSkel.variants);
      expect(forkedSkel.variants[0]!.railCells).toEqual({ '5,1': 'full', '5,2': 'bl' });
      expect(forkedSkel.variants[1]!.cols).toBe(10);
      expect(forkedSkel.variants[1]!.flagged).toBe(true);
      expect(forkedSkel.variants[1]!.flagNote).toBe(
        'Review extended arch & 45° chamfer terminal',
      );
      expect(forkedSkel.variants[1]!.highlightCells).toEqual({
        '2,2': 'tl',
        '4,4': 'tl',
        '4,5': 'br',
      });

      // Mutating forked ch skeleton data does not affect h/j skeleton
      forkedSkel.variants[0]!.cells['0,0'] = 'full';
      forkedSkel.variants[0]!.railCells!['5,3'] = 'tr';
      forkedSkel.variants[1]!.highlightCells!['2,2'] = 'bl';
      forkedSkel.variants[1]!.cols = 12;
      forkedSkel.variants[1]!.flagged = false;
      forkedSkel.variants[1]!.flagNote = 'Updated note';

      expect(origSkel.variants[0]!.cells['0,0']).toBeUndefined();
      expect(origSkel.variants[0]!.railCells!['5,3']).toBeUndefined();
      expect(origSkel.variants[1]!.highlightCells!['2,2']).toBe('tl');
      expect(origSkel.variants[1]!.cols).toBe(10);
      expect(origSkel.variants[1]!.flagged).toBe(true);
      expect(origSkel.variants[1]!.flagNote).toBe(
        'Review extended arch & 45° chamfer terminal',
      );
    });

    it('throws sole-user guard when letter is already using an unshared skeleton', () => {
      const lib = createSeedLibrary();
      expect(() => uncombineLetter(lib, 'l')).toThrow(
        'Letter is already using an unshared skeleton',
      );

      const after = uncombineLetter(lib, 'ch');
      expect(() => uncombineLetter(after, 'ch')).toThrow(
        'Letter is already using an unshared skeleton',
      );
    });

    it('throws on unknown letter ID', () => {
      const lib = createSeedLibrary();
      expect(() => uncombineLetter(lib, 'unknown')).toThrow();
    });
  });

  describe('variant lifecycle', () => {
    it('supports add, duplicate, rename, reorder, flag toggle, and delete with cleanup', () => {
      let lib = createSeedLibrary();
      const skeletonId = 'rasm-l';

      // addVariant (blank + cloned)
      lib = addVariant(lib, skeletonId, 'Minimal');
      let skel = getSkeleton(lib, skeletonId);
      expect(skel.variants.map((v) => v.id)).toEqual(['default', 'tall-arch', 'minimal']);
      expect(skel.variants[2]!.cells).toEqual({});

      lib = addVariant(lib, skeletonId, 'Minimal', 'tall-arch');
      skel = getSkeleton(lib, skeletonId);
      expect(skel.variants[3]!.id).toBe('minimal-2');
      expect(skel.variants[3]!.flagged).toBe(true);
      expect(skel.variants[3]!.cells).toEqual(skel.variants[1]!.cells);

      // duplicateVariant
      lib = duplicateVariant(lib, skeletonId, 'default');
      skel = getSkeleton(lib, skeletonId);
      const dup = skel.variants[4]!;
      expect(dup.id).toBe('default-copy');
      expect(dup.name).toBe('Default Copy');
      expect(dup.cells).toEqual(skel.variants[0]!.cells);
      expect(dup.cells).not.toBe(skel.variants[0]!.cells);

      // renameVariant
      lib = renameVariant(lib, skeletonId, 'minimal', '  Sleek Minimal  ');
      expect(getSkeleton(lib, skeletonId).variants[2]!.name).toBe('Sleek Minimal');
      expect(() => renameVariant(lib, skeletonId, 'minimal', '   ')).toThrow();

      // reorderVariants
      const reorderedIds = ['default-copy', 'tall-arch', 'minimal-2', 'minimal', 'default'];
      lib = reorderVariants(lib, skeletonId, reorderedIds);
      expect(getSkeleton(lib, skeletonId).variants.map((v) => v.id)).toEqual(reorderedIds);
      expect(() => reorderVariants(lib, skeletonId, ['default'])).toThrow();
      expect(() =>
        reorderVariants(lib, skeletonId, ['default', 'default', 'minimal', 'minimal-2', 'tall-arch']),
      ).toThrow();
      expect(() =>
        reorderVariants(lib, skeletonId, ['unknown', 'tall-arch', 'minimal-2', 'minimal', 'default']),
      ).toThrow();

      // toggleVariantFlag
      lib = toggleVariantFlag(lib, skeletonId, 'minimal');
      expect(getSkeleton(lib, skeletonId).variants.find((v) => v.id === 'minimal')!.flagged).toBe(
        true,
      );
      lib = toggleVariantFlag(lib, skeletonId, 'minimal', false, 'Resolved');
      const flaggedVar = getSkeleton(lib, skeletonId).variants.find((v) => v.id === 'minimal')!;
      expect(flaggedVar.flagged).toBe(false);
      expect(flaggedVar.flagNote).toBe('Resolved');

      // deleteVariant cleans up defaultVariantId & dotOffsetsByVariant
      getLetter(lib, 'l').defaultVariantId = 'minimal';
      getLetter(lib, 'l').dotOffsetsByVariant = {
        minimal: { dRow: 1, dCol: 0 },
      };

      lib = deleteVariant(lib, skeletonId, 'minimal');
      expect(getLetter(lib, 'l').defaultVariantId).toBeUndefined();
      expect(getLetter(lib, 'l').dotOffsetsByVariant).toBeUndefined();

      // Delete remaining variants down to 1, then verify last-variant guard
      for (const id of ['default-copy', 'tall-arch', 'minimal-2']) {
        lib = deleteVariant(lib, skeletonId, id);
      }
      expect(getSkeleton(lib, skeletonId).variants).toHaveLength(1);
      expect(() => deleteVariant(lib, skeletonId, 'default')).toThrow(
        'Cannot delete the last remaining variant',
      );
    });
  });

  it('never mutates the input GlyphLibrary across any operation', () => {
    const lib = createSeedLibrary();
    getSkeleton(lib, 'rasm-ch-h-j').variants[0]!.railCells = { '5,1': 'full' };
    getLetter(lib, 'l').defaultVariantId = 'tall-arch';
    getLetter(lib, 'l').dotOffsetsByVariant = { 'tall-arch': { dRow: -1, dCol: 0 } };
    const snapshot = structuredClone(lib);

    const s1 = uncombineLetter(lib, 'ch');
    combineLetters(s1, ['ch', 'h'], 'rasm-ch-h-j');
    addVariant(lib, 'rasm-l', 'Extra', 'tall-arch');
    duplicateVariant(lib, 'rasm-l', 'tall-arch', 'Tall Copy');
    renameVariant(lib, 'rasm-l', 'tall-arch', 'Renamed Tall');
    reorderVariants(lib, 'rasm-l', ['tall-arch', 'default']);
    toggleVariantFlag(lib, 'rasm-l', 'default', true, 'Check');
    deleteVariant(lib, 'rasm-l', 'tall-arch');

    expect(lib).toEqual(snapshot);
  });

  describe('horizontal & vertical symbol & modifier shift', () => {
    it('shifts skeleton, dots, and highlights left/right and prevents clipping at edges', () => {
      const lib = createSeedLibrary();
      // rasm-e starts at col 2 ('4,2': 'br') and ends at col 5 ('1,5'..'4,5')
      expect(canShiftSymbolHorizontal(lib, 'rasm-e', 'default', -1)).toBe(true);
      expect(canShiftSymbolHorizontal(lib, 'rasm-e', 'default', 1)).toBe(true);

      let shiftedLeft = lib;
      for (let i = 0; i < 2; i += 1) {
        shiftedLeft = shiftSymbolHorizontal(shiftedLeft, 'rasm-e', 'default', -1);
      }
      const eSkel = getSkeleton(shiftedLeft, 'rasm-e').variants[0]!;
      expect(eSkel.cells['1,2']).toBe('full');
      expect(eSkel.cells['1,3']).toBe('full');
      expect(eSkel.cells['4,0']).toBe('br');
      expect(eSkel.cells['6,1']).toBe('full');
      // Now at col 0, further left shift is blocked
      expect(canShiftSymbolHorizontal(shiftedLeft, 'rasm-e', 'default', -1)).toBe(false);
      expect(() => shiftSymbolHorizontal(shiftedLeft, 'rasm-e', 'default', -1)).toThrow();

      // Also shifts letter dots cleanly for shared rasm (d & dh)
      const shiftedDh = shiftSymbolHorizontal(lib, 'rasm-d-dh', 'default', -1);
      expect(getLetter(shiftedDh, 'dh').dots).toEqual({ '4,3': 'full' });
      // Original library not mutated
      expect(getLetter(lib, 'dh').dots).toEqual({ '4,4': 'full' });
    });

    it('shifts modifier cells horizontally per zone and enforces grid bounds', () => {
      const lib = createSeedLibrary();
      // uu right zone: rightCols=3, cells span cols 0..2 -> blocked both left & right;
      // iu middle zone: middleCols=5, cells span cols 2..4 -> can shift left, blocked right
      expect(canShiftModifierHorizontal(lib, 'iu', -1, 'middle')).toBe(true);
      expect(canShiftModifierHorizontal(lib, 'iu', 1, 'middle')).toBe(false);
      const shifted1 = shiftModifierHorizontal(lib, 'iu', -1, 'middle');
      const shifted2 = shiftModifierHorizontal(shifted1, 'iu', -1, 'middle');
      const modIu = shifted2.modifiers.find((m) => m.id === 'iu')!;
      expect(modIu.middleCells?.['7,0']).toBe('br');
      expect(modIu.middleCells?.['7,2']).toBe('full');
      expect(canShiftModifierHorizontal(shifted2, 'iu', -1, 'middle')).toBe(false);

      // Middle zone of ai already touches col 0 and col 2 on 3-wide grid
      expect(canShiftModifierHorizontal(lib, 'ai', -1, 'middle')).toBe(false);
      expect(canShiftModifierHorizontal(lib, 'ai', 1, 'middle')).toBe(false);

      // ^3 geminate left zone is already at col 0 on 2-wide grid
      expect(canShiftModifierHorizontal(lib, 'geminate-3', -1, 'left')).toBe(false);
      expect(() => shiftModifierHorizontal(lib, 'geminate-3', -1, 'left')).toThrow();
      expect(canShiftModifierHorizontal(lib, 'geminate-3', 1, 'left')).toBe(true);
    });

    it('shifts symbols up/down cleanly while leaving baked rail rows fixed and blocking edge clipping', () => {
      const lib = createSeedLibrary();
      // rasm-d-dh spans rows 2..6; can shift up twice (to 0..4) and down twice (to 4..8)
      expect(canShiftSymbolVertical(lib, 'rasm-d-dh', 'default', -1)).toBe(true);
      expect(canShiftSymbolVertical(lib, 'rasm-d-dh', 'default', 1)).toBe(true);

      const up1 = shiftSymbolVertical(lib, 'rasm-d-dh', 'default', -1);
      expect(getSkeleton(up1, 'rasm-d-dh').variants[0]!.cells['1,2']).toBe('full');
      expect(getLetter(up1, 'dh').dots).toEqual({ '3,4': 'full' });

      const up2 = shiftSymbolVertical(up1, 'rasm-d-dh', 'default', -1);
      expect(canShiftSymbolVertical(up2, 'rasm-d-dh', 'default', -1)).toBe(false);
      expect(() => shiftSymbolVertical(up2, 'rasm-d-dh', 'default', -1)).toThrow();

      // Custom baked railCells remain anchored on row 6 during vertical shift
      const withBakedRail = structuredClone(lib);
      getSkeleton(withBakedRail, 'rasm-n').variants[0]!.railCells = { '6,0': 'full', '6,1': 'full' };
      const shiftedNDown = shiftSymbolVertical(withBakedRail, 'rasm-n', 'default', 1);
      expect(getSkeleton(shiftedNDown, 'rasm-n').variants[0]!.railCells).toEqual({
        '6,0': 'full',
        '6,1': 'full',
      });
      expect(getLetter(shiftedNDown, 'n').dots).toEqual({ '5,4': 'full' });
    });

    it('shifts modifier cells vertically per zone and blocks row out-of-bounds', () => {
      const lib = createSeedLibrary();
      // geminate-3 left zone has rows 1, 3, 5 -> can shift up once (0,2,4) and down up to 3 times (4,6,8)
      expect(canShiftModifierVertical(lib, 'geminate-3', -1, 'left')).toBe(true);
      const upGem = shiftModifierVertical(lib, 'geminate-3', -1, 'left');
      expect(upGem.modifiers.find((m) => m.id === 'geminate-3')!.leftCells).toEqual({
        '0,0': 'full',
        '2,0': 'full',
        '4,0': 'full',
      });
      expect(canShiftModifierVertical(upGem, 'geminate-3', -1, 'left')).toBe(false);

      // ai middle zone touches row 8 already -> down blocked, up allowed
      expect(canShiftModifierVertical(lib, 'ai', 1, 'middle')).toBe(false);
      expect(() => shiftModifierVertical(lib, 'ai', 1, 'middle')).toThrow();
      expect(canShiftModifierVertical(lib, 'ai', -1, 'middle')).toBe(true);
    });
  });
});
