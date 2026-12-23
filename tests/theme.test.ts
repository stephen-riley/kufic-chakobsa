import { describe, expect, it } from 'vitest';
import {
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  THEME_STORAGE_KEY,
} from '../src/state/theme';

describe('theme preference & OS resolution', () => {
  it('resolves system preference from OS dark/light state and overrides explicitly', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('defaults to system when localStorage is absent or unset and round-trips saved preferences', () => {
    const storageMap = new Map<string, string>();
    const prevStorage = (globalThis as Record<string, unknown>).localStorage;

    try {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem: (k: string) => storageMap.get(k) ?? null,
          setItem: (k: string, v: string) => {
            storageMap.set(k, v);
          },
        },
      });

      expect(loadThemePreference()).toBe('system');

      saveThemePreference('dark');
      expect(storageMap.get(THEME_STORAGE_KEY)).toBe('dark');
      expect(loadThemePreference()).toBe('dark');

      saveThemePreference('light');
      expect(loadThemePreference()).toBe('light');

      saveThemePreference('system');
      expect(loadThemePreference()).toBe('system');

      storageMap.set(THEME_STORAGE_KEY, 'invalid-value');
      expect(loadThemePreference()).toBe('system');
    } finally {
      if (prevStorage === undefined) {
        delete (globalThis as Record<string, unknown>).localStorage;
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          configurable: true,
          value: prevStorage,
        });
      }
    }
  });
});
