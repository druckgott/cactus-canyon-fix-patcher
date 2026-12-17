import { useEffect, useState } from 'react';
import type { Theme } from '../server/api.ts';
import { applyTheme, initialPrefs, savePrefs, toTheme } from './appearance.ts';
import { PrefsContext, type Prefs } from './prefsContext.ts';
import { TEXTS, type Lang } from './texts.ts';

export function PrefsProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialPrefs.lang === 'de' ? 'de' : 'en');
  const [theme, setTheme] = useState<Theme>(toTheme(initialPrefs.theme));
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => applyTheme(theme), [theme]);
  const value: Prefs = {
    t: TEXTS[lang],
    lang,
    setLang: (l) => {
      setLang(l);
      savePrefs({ lang: l });
    },
    theme,
    setTheme: (v) => {
      setTheme(v);
      savePrefs({ theme: v });
    },
  };
  return <PrefsContext value={value}>{children}</PrefsContext>;
}
