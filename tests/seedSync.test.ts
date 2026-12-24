import { describe, expect, it } from 'vitest';
import {
  computeLibraryDigest,
  createSeedLibrary,
  seedLibrary,
} from '../src/data/seedLibrary';
import {
  SEED_DIRTY_KEY,
  SEED_HASH_KEY,
  STORAGE_KEY,
  Store,
} from '../src/state/store';

function withMockStorage(
  initialEntries: Record<string, string>,
  fn: (map: Map<string, string>) => void,
): void {
  const storageMap = new Map<string, string>(Object.entries(initialEntries));
  const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
      removeItem: (k: string) => {
        storageMap.delete(k);
      },
    },
  });

  try {
    fn(storageMap);
  } finally {
    if (prevDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
}

describe('JSON seed digest & localStorage sync', () => {
  it('auto-reloads seedLibrary.json when disk digest changed and local state is clean', () => {
    const staleLib = createSeedLibrary();
    staleLib.phrases.push({
      id: 'stale-phrase',
      name: 'Stale',
      notation: 'E',
    });

    withMockStorage(
      {
        [STORAGE_KEY]: JSON.stringify(staleLib),
        [SEED_HASH_KEY]: '00000000',
        [SEED_DIRTY_KEY]: 'false',
      },
      (map) => {
        const store = new Store();
        expect(store.getState().library).toEqual(seedLibrary);
        expect(store.isDiskSeedOutOfSync()).toBe(false);
        expect(store.isSeedDirty()).toBe(false);
        expect(map.get(SEED_HASH_KEY)).toBe(computeLibraryDigest(seedLibrary));
      },
    );
  });

  it('preserves dirty localStorage edits and flags disk seed out-of-sync until Reset or Save', () => {
    const dirtyLib = createSeedLibrary();
    dirtyLib.phrases.push({
      id: 'local-edit',
      name: 'Local Edit',
      notation: 'n:a',
    });

    withMockStorage(
      {
        [STORAGE_KEY]: JSON.stringify(dirtyLib),
        [SEED_HASH_KEY]: '00000000',
        [SEED_DIRTY_KEY]: 'true',
      },
      (map) => {
        const store = new Store();
        expect(store.getState().library.phrases.some((p) => p.id === 'local-edit')).toBe(true);
        expect(store.isDiskSeedOutOfSync()).toBe(true);
        expect(store.isSeedDirty()).toBe(true);

        // prepareSeedSave updates stored digest and clears dirty/out-of-sync flags
        const prev = store.prepareSeedSave();
        expect(store.isDiskSeedOutOfSync()).toBe(false);
        expect(map.get(SEED_DIRTY_KEY)).toBe('false');
        expect(map.get(SEED_HASH_KEY)).toBe(computeLibraryDigest(dirtyLib));

        // revertSeedSave restores flags on network/server failure
        store.revertSeedSave(prev);
        expect(map.get(SEED_DIRTY_KEY)).toBe('true');
        expect(map.get(SEED_HASH_KEY)).toBe('00000000');

        // resetToSeed restores current seedLibrary cleanly
        store.resetToSeed();
        expect(store.getState().library).toEqual(seedLibrary);
        expect(store.isSeedDirty()).toBe(false);
        expect(map.get(SEED_DIRTY_KEY)).toBe('false');
      },
    );
  });
});
