import '@fontsource-variable/inter';
import '@fontsource/rye/latin-400.css';
import '@fontsource/dotgothic16/latin-400.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { applyTheme, initialPrefs, toTheme } from './appearance.ts';
import { PrefsProvider } from './prefs.tsx';

applyTheme(toTheme(initialPrefs.theme))(); // before the first paint, no flash in the other theme

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PrefsProvider>
      <App />
    </PrefsProvider>
  </StrictMode>,
);
