import { useEffect, useState } from 'react';

export type ThemeMode = 'system' | 'dark' | 'light';

const STORAGE_KEY = 'gantrix.theme';

export function readStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'dark' || v === 'light' || v === 'system') return v;
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): 'dark' | 'light' {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

export function applyTheme(mode: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
  const resolved = resolveTheme(mode, prefersDark);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = mode;
}

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  if (mode === 'dark') return 'light';
  if (mode === 'light') return 'system';
  return 'dark';
}

export function useTheme() {
  const [mode, setModeState] = useState<ThemeMode>(readStoredTheme);

  const setMode = (next: ThemeMode) => {
    setModeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    applyTheme(next);
  };

  useEffect(() => {
    applyTheme(mode);
    if (mode !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyTheme('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mode]);

  return { mode, setMode, cycle: () => setMode(nextThemeMode(mode)) };
}
