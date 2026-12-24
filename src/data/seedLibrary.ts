import rawSeedLibrary from './seedLibrary.json';
import type { GlyphLibrary } from '../model/types';

export const seedLibrary: GlyphLibrary = rawSeedLibrary as unknown as GlyphLibrary;

export function createSeedLibrary(): GlyphLibrary {
  return structuredClone(seedLibrary);
}

/**
 * Deterministic 32-bit FNV-1a digest of a GlyphLibrary JSON payload.
 * Used to detect when src/data/seedLibrary.json changes on disk.
 */
export function computeLibraryDigest(lib: GlyphLibrary): string {
  const raw = JSON.stringify(lib);
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
