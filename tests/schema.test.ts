import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import schema from '../schema/glyph-library.schema.json';
import { getModifierReferenceGlyphUrl, getReferenceGlyphUrl } from '../src/data/referenceGlyphs';
import { createSeedLibrary, seedLibrary } from '../src/data/seedLibrary';
import type { GlyphLibrary } from '../src/model/types';

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = ajv.compile(schema);

describe('glyph-library.schema.json validation', () => {
  it('validates seedLibrary and createSeedLibrary()', () => {
    expect(validate(seedLibrary), JSON.stringify(validate.errors)).toBe(true);

    const cloned = createSeedLibrary();
    expect(validate(cloned), JSON.stringify(validate.errors)).toBe(true);
    expect(cloned).toEqual(seedLibrary);
    expect(cloned).not.toBe(seedLibrary);
  });

  it('includes all 22 base Chakobsa orthography forms and resolves their reference glyphs', () => {
    const expectedIds = [
      'E', 'b', 'ch', 'd', 'dh', 'f', 'g', 'h', 'j', 'k', 'l',
      'm', 'n', 'q', 'r', 's', 'sh', 't', 'th', 'v', 'y', 'z',
    ];
    expect(seedLibrary.letters.slice(0, expectedIds.length).map((l) => l.id)).toEqual(
      expectedIds,
    );
    for (const id of expectedIds) {
      const url = getReferenceGlyphUrl(id);
      expect(url, `Missing reference glyph URL for "${id}"`).not.toBeNull();
    }

    const gemLetter = seedLibrary.letters.find((l) => l.id === 'gem');
    expect(gemLetter).toBeDefined();
    expect(gemLetter?.skeletonId).toBe('rasm-geminate');
    expect(Object.keys(gemLetter?.dots ?? {})).toHaveLength(3);
    expect(getReferenceGlyphUrl('gem', gemLetter?.baseLabel)).toBe('./chakobsa-ref/geminate.png');
  });

  it('includes all 14 Chakobsa vowel forms in document order, #, and single ^3 geminate', () => {
    const expectedVowels = [
      'a', 'aa', 'ai', 'e', 'au', 'o', 'i', 'ii', 'ia', 'iu', 'u', 'uu', 'ua', 'ui',
    ];
    const vowelKeys = seedLibrary.modifiers
      .filter((m) => m.category === 'vowel')
      .map((m) => m.tokenKey);
    expect(vowelKeys).toEqual(expectedVowels);

    for (const key of [...expectedVowels, '#']) {
      const url = getModifierReferenceGlyphUrl(key);
      expect(url, `Missing vowel reference glyph URL for "${key}"`).not.toBeNull();
    }

    const geminates = seedLibrary.modifiers.filter((m) => m.category === 'geminate');
    expect(geminates).toHaveLength(1);
    expect(geminates[0]!.tokenKey).toBe('^3');
  });

  it('accepts valid optional grid heights (5, 9, 11), defaultGapCols 0..3, and legacy optional rail fields', () => {
    for (const rows of [5, 9, 11] as const) {
      const lib = createSeedLibrary();
      lib.gridConfig.rows = rows;
      lib.gridConfig.defaultGapCols = 3;
      lib.skeletons[0]!.rows = rows;
      lib.skeletons[0]!.variants[0]!.railCells = { '3,1': 'full', '3,2': 'tl' };
      lib.letters[0]!.defaultVariantId = 'default';
      lib.letters[0]!.dotOffsetsByVariant = {
        extended: { dRow: -1, dCol: 2 },
      };

      expect(validate(lib), JSON.stringify(validate.errors)).toBe(true);
    }
  });

  const invalidCases: Array<{ name: string; mutate: (lib: GlyphLibrary) => void }> = [
    {
      name: 'wrong schemaVersion',
      mutate: (lib) => {
        (lib as unknown as Record<string, unknown>).schemaVersion = '2.0.0';
      },
    },
    {
      name: 'invalid gridConfig.rows = 6',
      mutate: (lib) => {
        (lib.gridConfig as unknown as Record<string, unknown>).rows = 6;
      },
    },
    {
      name: 'invalid gridConfig.rows = 12',
      mutate: (lib) => {
        (lib.gridConfig as unknown as Record<string, unknown>).rows = 12;
      },
    },
    {
      name: 'invalid SkeletonSet.rows = 6',
      mutate: (lib) => {
        (lib.skeletons[0]! as unknown as Record<string, unknown>).rows = 6;
      },
    },
    {
      name: 'invalid gridConfig.defaultCols below 5',
      mutate: (lib) => {
        lib.gridConfig.defaultCols = 4;
      },
    },
    {
      name: 'invalid gridConfig.defaultCols above 16',
      mutate: (lib) => {
        lib.gridConfig.defaultCols = 17;
      },
    },
    {
      name: 'invalid CellShape value',
      mutate: (lib) => {
        (lib.skeletons[0]!.variants[0]!.cells as Record<string, string>)['1,1'] = 'circle';
      },
    },
    {
      name: 'invalid cell coordinate key format (colon)',
      mutate: (lib) => {
        lib.skeletons[0]!.variants[0]!.cells['1:1'] = 'full';
      },
    },
    {
      name: 'invalid cell coordinate key format (negative)',
      mutate: (lib) => {
        lib.letters[0]!.dots['-1,3'] = 'full';
      },
    },
    {
      name: 'invalid ModifierPreset.id containing #',
      mutate: (lib) => {
        lib.modifiers[0]!.id = 'mod#1';
      },
    },
    {
      name: 'invalid ModifierPreset.id containing ^',
      mutate: (lib) => {
        lib.modifiers[0]!.id = '^1';
      },
    },
    {
      name: 'empty variants array on SkeletonSet',
      mutate: (lib) => {
        lib.skeletons[0]!.variants = [];
      },
    },
    {
      name: 'empty skeletons array',
      mutate: (lib) => {
        lib.skeletons = [];
      },
    },
    {
      name: 'invalid SkeletonSet kind',
      mutate: (lib) => {
        (lib.skeletons[0]! as unknown as Record<string, unknown>).kind = 'vowel';
      },
    },
    {
      name: 'invalid LetterEntry.id containing #',
      mutate: (lib) => {
        lib.letters[0]!.id = 'j#';
      },
    },
    {
      name: 'missing required LetterEntry.baseLabel',
      mutate: (lib) => {
        delete (lib.letters[0]! as unknown as Record<string, unknown>).baseLabel;
      },
    },
    {
      name: 'unexpected top-level additionalProperty',
      mutate: (lib) => {
        (lib as unknown as Record<string, unknown>).extraField = true;
      },
    },
    {
      name: 'invalid ModifierPreset.leftCols below 1',
      mutate: (lib) => {
        lib.modifiers[0]!.leftCols = 0;
      },
    },
    {
      name: 'invalid ModifierPreset.rightCols above 12',
      mutate: (lib) => {
        lib.modifiers[0]!.rightCols = 13;
      },
    },
  ];

  it.each(invalidCases)('rejects invalid fixture: $name', ({ mutate }) => {
    const invalid = createSeedLibrary();
    mutate(invalid);
    expect(validate(invalid)).toBe(false);
  });
});
