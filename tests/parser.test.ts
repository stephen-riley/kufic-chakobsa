import { describe, expect, it } from 'vitest';
import { parsePhrase, serializePhrase, serializeToken } from '../src/engine/parser';

describe('phrase parser & serializer', () => {
  it('parses blank and whitespace-only input to an empty array', () => {
    expect(parsePhrase('')).toEqual([]);
    expect(parsePhrase('   \t\n  ')).toEqual([]);
    expect(serializePhrase([])).toBe('');
  });

  it('round-trips canonical Chakobsa phrases', () => {
    const canonicalPhrases = [
      'y:ai l:i s+n:i dh#',
      'E d^3:aa m# r:e sh:ii E z:aa n+t:a',
      'n:ua',
      'E l:i s+n:i dh#',
      'b!+s b!+sh',
      'ch:a h:a j:a',
      't^3:a n:ii E:aa',
      'l@extended:ii#',
    ];

    for (const phrase of canonicalPhrases) {
      const parsed = parsePhrase(phrase);
      expect(serializePhrase(parsed)).toBe(phrase);
    }
  });

  it('parses structural details of y:ai l:i s+n:i dh#', () => {
    const clusters = parsePhrase('  y:ai   l:i  s+n:i   dh#  ');
    expect(clusters).toEqual([
      { tokens: [{ letterId: 'y', modifiers: ['ai'] }] },
      { tokens: [{ letterId: 'l', modifiers: ['i'] }] },
      {
        tokens: [
          { letterId: 's', modifiers: [] },
          { letterId: 'n', modifiers: ['i'] },
        ],
      },
      { tokens: [{ letterId: 'dh', modifiers: [], finalMark: true }] },
    ]);
  });

  it('normalizes dh:# to dh# and handles order-insensitive suffixes', () => {
    const finalAlias = parsePhrase('dh:#');
    expect(finalAlias).toEqual([
      { tokens: [{ letterId: 'dh', modifiers: [], finalMark: true }] },
    ]);
    expect(serializePhrase(finalAlias)).toBe('dh#');

    const reordered = parsePhrase('l:i@extended!^3#');
    expect(reordered).toEqual([
      {
        tokens: [
          {
            letterId: 'l',
            dropDot: true,
            variantId: 'extended',
            geminate: 3,
            modifiers: ['i'],
            finalMark: true,
          },
        ],
      },
    ]);
    expect(serializePhrase(reordered)).toBe('l!@extended^3:i#');
  });

  it('serializes individual tokens in canonical order', () => {
    expect(
      serializeToken({
        letterId: 't',
        dropDot: true,
        variantId: 'default',
        geminate: 3,
        modifiers: ['a', 'ii'],
        finalMark: true,
      }),
    ).toBe('t!@default^3:a:ii#');
  });

  const invalidInputs: Array<{ name: string; input: string }> = [
    { name: 'leading + in cluster', input: '+s' },
    { name: 'trailing + in cluster', input: 's+' },
    { name: 'double ++ in cluster', input: 's++n' },
    { name: 'missing letterId before :modifier', input: ':i' },
    { name: 'missing letterId before #', input: '#' },
    { name: 'missing letterId before !', input: '!' },
    { name: 'missing letterId before @variant', input: '@default' },
    { name: 'missing letterId before ^geminate', input: '^3' },
    { name: 'duplicate @variant', input: 'l@a@b' },
    { name: 'duplicate ^geminate', input: 't^3^3' },
    { name: 'removed geminate count ^1', input: 't^1' },
    { name: 'removed geminate count ^2', input: 't^2' },
    { name: 'invalid geminate count ^4', input: 't^4' },
    { name: 'invalid geminate count ^0', input: 't^0' },
    { name: 'malformed @ with no variant ID', input: 'l@' },
    { name: 'malformed : with no modifier ID', input: 'l:' },
    { name: 'malformed ^ with no count', input: 't^' },
    { name: 'unrecognized character $', input: 'l$i' },
  ];

  it.each(invalidInputs)('throws on invalid syntax ($name): $input', ({ input }) => {
    expect(() => parsePhrase(input)).toThrow();
  });
});
