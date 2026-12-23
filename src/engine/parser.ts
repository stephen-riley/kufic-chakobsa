import type { ClusterUnit, PhraseToken } from '../model/types';

const LETTER_ID_RE = /^([A-Za-z0-9_']+)/;
const VARIANT_RE = /^@([A-Za-z0-9_-]+)/;
const MODIFIER_RE = /^:([A-Za-z0-9_-]+)/;
const GEMINATE_RE = /^\^([0-9]+)/;

function parseToken(rawToken: string, clusterIndex: number): PhraseToken {
  const letterMatch = LETTER_ID_RE.exec(rawToken);
  if (!letterMatch || !letterMatch[1]) {
    throw new Error(
      `Missing letterId at start of token "${rawToken}" (cluster ${clusterIndex + 1})`,
    );
  }

  const letterId = letterMatch[1];
  let rest = rawToken.slice(letterId.length);

  const token: PhraseToken = {
    letterId,
    modifiers: [],
  };

  let seenVariant = false;
  let seenGeminate = false;

  while (rest.length > 0) {
    if (rest.startsWith('!')) {
      token.dropDot = true;
      rest = rest.slice(1);
      continue;
    }

    if (rest.startsWith('@')) {
      if (seenVariant) {
        throw new Error(
          `Duplicate @variant modifier in token "${rawToken}" (cluster ${clusterIndex + 1})`,
        );
      }
      const match = VARIANT_RE.exec(rest);
      if (!match || !match[1]) {
        throw new Error(
          `Malformed @variant suffix in token "${rawToken}" (cluster ${clusterIndex + 1})`,
        );
      }
      seenVariant = true;
      token.variantId = match[1];
      rest = rest.slice(match[0].length);
      continue;
    }

    if (rest.startsWith('^')) {
      if (seenGeminate) {
        throw new Error(
          `Duplicate ^geminate modifier in token "${rawToken}" (cluster ${clusterIndex + 1})`,
        );
      }
      const match = GEMINATE_RE.exec(rest);
      if (!match || !match[1]) {
        throw new Error(
          `Malformed ^geminate suffix in token "${rawToken}" (cluster ${clusterIndex + 1})`,
        );
      }
      const count = Number(match[1]);
      if (count !== 1 && count !== 2 && count !== 3) {
        throw new Error(
          `Invalid ^geminate count "${match[1]}" in token "${rawToken}" (expected ^1, ^2, or ^3)`,
        );
      }
      seenGeminate = true;
      token.geminate = count;
      rest = rest.slice(match[0].length);
      continue;
    }

    if (rest.startsWith(':#')) {
      token.finalMark = true;
      rest = rest.slice(2);
      continue;
    }

    if (rest.startsWith('#')) {
      token.finalMark = true;
      rest = rest.slice(1);
      continue;
    }

    if (rest.startsWith(':')) {
      const match = MODIFIER_RE.exec(rest);
      if (!match || !match[1]) {
        throw new Error(
          `Malformed :modifier suffix in token "${rawToken}" (cluster ${clusterIndex + 1})`,
        );
      }
      token.modifiers.push(match[1]);
      rest = rest.slice(match[0].length);
      continue;
    }

    throw new Error(
      `Unrecognized suffix "${rest}" in token "${rawToken}" (cluster ${clusterIndex + 1})`,
    );
  }

  return token;
}

export function parsePhrase(input: string): ClusterUnit[] {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const clusterStrings = trimmed.split(/\s+/);
  const clusters: ClusterUnit[] = [];

  for (let i = 0; i < clusterStrings.length; i += 1) {
    const clusterStr = clusterStrings[i]!;
    const rawTokens = clusterStr.split('+');
    const tokens: PhraseToken[] = [];

    for (const rawToken of rawTokens) {
      if (rawToken.length === 0) {
        throw new Error(
          `Empty "+" conjunct segment in cluster "${clusterStr}" (cluster ${i + 1})`,
        );
      }
      tokens.push(parseToken(rawToken, i));
    }

    clusters.push({ tokens });
  }

  return clusters;
}

export function serializeToken(token: PhraseToken): string {
  let out = token.letterId;
  if (token.dropDot) {
    out += '!';
  }
  if (token.variantId !== undefined && token.variantId.length > 0) {
    out += `@${token.variantId}`;
  }
  if (token.geminate !== undefined) {
    out += `^${token.geminate}`;
  }
  for (const mod of token.modifiers) {
    out += `:${mod}`;
  }
  if (token.finalMark) {
    out += '#';
  }
  return out;
}

export function serializePhrase(clusters: ClusterUnit[]): string {
  return clusters
    .map((cluster) => cluster.tokens.map(serializeToken).join('+'))
    .join(' ');
}
