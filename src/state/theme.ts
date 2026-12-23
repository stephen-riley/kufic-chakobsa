export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'kufic-chakobsa.theme.v1';

export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark = getSystemPrefersDark(),
): ResolvedTheme {
  if (preference === 'dark') {
    return 'dark';
  }
  if (preference === 'light') {
    return 'light';
  }
  return systemPrefersDark ? 'dark' : 'light';
}

export function loadThemePreference(): ThemePreference {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      const raw = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
      if (raw === 'system' || raw === 'light' || raw === 'dark') {
        return raw;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'system';
}

export function saveThemePreference(preference: ThemePreference): void {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      globalThis.localStorage?.setItem(THEME_STORAGE_KEY, preference);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function applyResolvedTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.dataset.theme = resolved;
  document.documentElement.style.colorScheme = resolved;
}

export interface ThemeController {
  getPreference(): ThemePreference;
  getResolved(): ResolvedTheme;
  setPreference(preference: ThemePreference): void;
  destroy(): void;
}

export function initThemeController(
  onChange: (resolved: ResolvedTheme, preference: ThemePreference) => void,
): ThemeController {
  let preference = loadThemePreference();
  let resolved = resolveTheme(preference);
  applyResolvedTheme(resolved);

  const mql =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  const handleMediaChange = (e: MediaQueryListEvent): void => {
    if (preference !== 'system') {
      return;
    }
    resolved = resolveTheme('system', e.matches);
    applyResolvedTheme(resolved);
    onChange(resolved, preference);
  };

  if (mql) {
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleMediaChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(handleMediaChange);
    }
  }

  return {
    getPreference: () => preference,
    getResolved: () => resolved,
    setPreference: (next: ThemePreference) => {
      preference = next;
      saveThemePreference(next);
      resolved = resolveTheme(next);
      applyResolvedTheme(resolved);
      onChange(resolved, preference);
    },
    destroy: () => {
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', handleMediaChange);
        } else if (typeof mql.removeListener === 'function') {
          mql.removeListener(handleMediaChange);
        }
      }
    },
  };
}
