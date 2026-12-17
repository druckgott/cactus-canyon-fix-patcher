import { PREFS_META, type PrefsView, type Theme } from '../server/api.ts';
import { post } from './api.ts';

// The choices the server keeps (the port, and with it the browser's storage, changes with every start).
const stored = (): PrefsView => {
  try {
    return JSON.parse(document.querySelector<HTMLMetaElement>(`meta[name="${PREFS_META}"]`)?.content ?? '{}') as PrefsView;
  } catch {
    return {};
  }
};
export const initialPrefs = stored();
export const savePrefs = (p: PrefsView) => void post('/api/prefs', p).catch(() => {});

// anything else than a known choice means "system"
export const toTheme = (v: unknown): Theme => (v === 'light' || v === 'dark' ? v : 'system');

// desert by day, saloon by night; "system" follows the computer
export function applyTheme(theme: Theme): () => void {
  const q = matchMedia('(prefers-color-scheme: dark)');
  const set = () => {
    const dark = theme === 'dark' || (theme === 'system' && q.matches);
    document.documentElement.dataset.theme = dark ? 'saloon' : 'desert';
    document.documentElement.classList.toggle('dark', dark);
  };
  set();
  if (theme !== 'system') return () => {};
  q.addEventListener('change', set);
  return () => q.removeEventListener('change', set);
}
