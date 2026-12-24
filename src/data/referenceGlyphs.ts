const CHAKOBSA_REF_FILES: Record<string, string> = {
  "'": 'glottal.png',
  e: 'glottal.png',
  ee: 'glottal.png',
  glottal: 'glottal.png',
  b: 'b.png',
  ch: 'ch.png',
  d: 'd.png',
  dh: 'dh.png',
  f: 'f.png',
  g: 'g.png',
  h: 'h.png',
  j: 'j.png',
  k: 'k.png',
  l: 'l.png',
  m: 'm.png',
  n: 'n.png',
  q: 'q.png',
  r: 'r.png',
  s: 's.png',
  sh: 'sh.png',
  t: 't.png',
  th: 'th.png',
  v: 'v.png',
  y: 'y.png',
  z: 'z.png',
  gem: 'geminate.png',
  geminate: 'geminate.png',
};

const CHAKOBSA_MODIFIER_REF_FILES: Record<string, string> = {
  a: 'a.png',
  aa: 'aa.png',
  ai: 'ai.png',
  e: 'e.png',
  au: 'au.png',
  o: 'o.png',
  i: 'i.png',
  ii: 'ii.png',
  ia: 'ia.png',
  ya: 'ia.png',
  iu: 'iu.png',
  yu: 'iu.png',
  u: 'u.png',
  uu: 'uu.png',
  ua: 'ua.png',
  wa: 'ua.png',
  ui: 'ui.png',
  wi: 'ui.png',
  '#': 'glottal-final.png',
  final: 'glottal-final.png',
};

/**
 * Returns the static asset URL for the Chakobsa C-a reference glyph matching
 * a letter ID (or baseLabel fallback), or null if no reference image exists.
 */
export function getReferenceGlyphUrl(letterId: string, baseLabel?: string): string | null {
  const normalized = letterId.trim().toLowerCase();
  const file = CHAKOBSA_REF_FILES[normalized];
  if (file) {
    return `./chakobsa-ref/${file}`;
  }

  if (baseLabel) {
    const cleaned = baseLabel
      .trim()
      .toLowerCase()
      .replace(/[^a-z']/g, '');
    const stripped = cleaned.endsWith('a') && cleaned.length > 1 ? cleaned.slice(0, -1) : cleaned;
    const byLabel = CHAKOBSA_REF_FILES[cleaned] ?? CHAKOBSA_REF_FILES[stripped];
    if (byLabel) {
      return `./chakobsa-ref/${byLabel}`;
    }
  }

  return null;
}

/**
 * Returns the static asset URL for the Chakobsa vowel-only (glottal-carried)
 * or word-final reference glyph matching a modifier tokenKey or ID.
 */
export function getModifierReferenceGlyphUrl(tokenKey: string, id?: string): string | null {
  const keyNorm = tokenKey.trim().toLowerCase();
  const byKey = CHAKOBSA_MODIFIER_REF_FILES[keyNorm];
  if (byKey) {
    return `./chakobsa-ref/vowels/${byKey}`;
  }

  if (id) {
    const idNorm = id.trim().toLowerCase();
    const byId = CHAKOBSA_MODIFIER_REF_FILES[idNorm];
    if (byId) {
      return `./chakobsa-ref/vowels/${byId}`;
    }
  }

  return null;
}
