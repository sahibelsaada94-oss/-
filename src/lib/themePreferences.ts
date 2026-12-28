export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'madar_theme_mode_v1';

export function loadThemeMode(
  storage?: Pick<Storage, 'getItem'> | null
): ThemeMode {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!target) return 'light';
    const raw = target.getItem(THEME_STORAGE_KEY);
    return raw === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveThemeMode(
  mode: ThemeMode,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const target =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!target) return;
    target.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

export function applyThemeModeToDocument(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', mode === 'dark');
}
