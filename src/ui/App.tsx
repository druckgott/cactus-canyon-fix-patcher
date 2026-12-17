import { Alert, Button, Spinner, Toast, ToggleButton, ToggleButtonGroup } from '@heroui/react';
import { useEffect, useState } from 'react';
import type { Theme } from '../server/api.ts';
import { post, useServer } from './api.ts';
import { BackupPage } from './pages/BackupPage.tsx';
import { CardPage } from './pages/CardPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { Scene } from './components/Scene.tsx';
import { initialPrefs, savePrefs } from './appearance.ts';
import { OPEN_SETTINGS } from './menu.ts';
import { notify } from './notify.ts';
import { usePrefs } from './prefsContext.ts';

type Page = 'card' | 'backup' | 'settings';
const THEMES: Theme[] = ['light', 'dark', 'system'];
const ICON: Record<Theme, string> = { light: '☀', dark: '☾', system: '◐' };

export function App() {
  const { t, theme, setTheme } = usePrefs();
  const { state, connected } = useServer();
  const [page, setPage] = useState<Page>('card');
  const [collapsed, setCollapsed] = useState(initialPrefs.sidebarCollapsed === true);
  // FR-23: asked again at every start, never stored
  const [accepted, setAccepted] = useState(false);
  const [step, setStep] = useState(0);
  const toggle = () => {
    setCollapsed(!collapsed);
    savePrefs({ sidebarCollapsed: !collapsed });
  };
  // Cmd+B on macOS, Ctrl+B elsewhere
  const mac = navigator.userAgent.includes('Mac');
  const key = mac ? '⌘B' : t.ctrl + '+B';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'b' && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        setCollapsed((c) => (savePrefs({ sidebarCollapsed: !c }), !c));
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [mac]);
  useEffect(() => {
    const open = () => setPage('settings');
    addEventListener(OPEN_SETTINGS, open);
    return () => removeEventListener(OPEN_SETTINGS, open);
  }, []);
  const up = state?.appUpdate;
  const nav = (p: Page, icon: string, label: string, status?: string) => (
    <button
      type="button"
      onClick={() => setPage(p)}
      aria-current={page === p ? 'page' : undefined}
      title={collapsed ? [label, status].filter(Boolean).join(' · ') : undefined}
      className={`flex shrink-0 items-center gap-2.5 rounded-md px-3 py-2 text-left ${collapsed ? 'justify-center' : ''} ${page === p ? 'nav-on' : 'hover:bg-white/10'}`}
    >
      <span aria-hidden="true" className="relative">
        {icon}
        {collapsed && status && <span className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-amber-400" />}
      </span>
      {!collapsed && label}
    </button>
  );

  return (
    <div className="flex min-h-screen">
      <Toast.Provider placement="bottom end" />
      <nav
        aria-label={t.nav}
        className={`wood sticky top-0 flex h-screen shrink-0 flex-col gap-1.5 overflow-y-auto py-5 [scrollbar-width:none] ${collapsed ? 'w-20 px-2' : 'w-60 px-4'}`}
      >
        <div className={`flex shrink-0 items-start gap-1 ${collapsed ? 'justify-center' : 'justify-between'}`}>
          {!collapsed && (
            <div>
              <div className="brand text-[1.4rem]">
                Cactus Canyon
                <br />
                Fix Patcher
              </div>
              <div className="mt-1 mb-3 text-[0.68rem] font-semibold tracking-[0.14em] uppercase opacity-75">
                {t.tagline} · v{__APP_VERSION__}
              </div>
            </div>
          )}
          <button type="button" onClick={toggle} aria-label={collapsed ? t.expand : t.collapse} title={`${collapsed ? t.expand : t.collapse} (${key})`} className="rounded px-2 py-1 opacity-70 hover:bg-white/10 hover:opacity-100">
            {collapsed ? '»' : '«'}
          </button>
        </div>
        {up && !collapsed && (
          <div className="mb-2 flex flex-col gap-2 rounded-md bg-black/25 p-3 text-xs">
            <span>{up.restarting ? t.appRestarting : up.percent !== undefined ? t.appDownloading(up.percent) : t.appUpdate(up.version)}</span>
            {up.installable ? (
              <Button variant="primary" size="sm" isDisabled={up.percent !== undefined || !!up.restarting || !!state?.job} onPress={() => void post('/api/app-update').catch(() => notify(t.errors.failed, true))}>
                {up.percent !== undefined && <Spinner size="sm" color="current" />}
                {t.appInstall}
              </Button>
            ) : (
              <a href={up.url} target="_blank" rel="noreferrer" className="font-semibold underline">
                {t.appDownload}
              </a>
            )}
          </div>
        )}
        {nav('card', '★', t.makeCard)}
        {nav('backup', '⛁', t.backupNav)}
        {nav('settings', '⚙', t.settings, up && t.appUpdate(up.version))}
        {/* on the wood the switch keeps the night colours in both themes */}
        <div className={`dark mt-auto shrink-0 ${collapsed ? 'flex justify-center' : ''}`} data-theme="saloon">
          {collapsed ? (
            // collapsed: one button with the current choice, switching to the next
            <Button
              variant="ghost"
              size="sm"
              isIconOnly
              aria-label={`${t.theme}: ${t[theme]}`}
              onPress={() => setTheme(THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!)}
            >
              <span title={`${t.theme}: ${t[theme]}`}>{ICON[theme]}</span>
            </Button>
          ) : (
          <ToggleButtonGroup
            aria-label={t.theme}
            selectionMode="single"
            disallowEmptySelection
            selectedKeys={new Set([theme])}
            onSelectionChange={(k) => {
              const v = [...k][0];
              if (v) setTheme(String(v) as Theme);
            }}
          >
            {THEMES.map((k) => (
              <ToggleButton key={k} id={k} isIconOnly aria-label={t[k]} size="sm">
                {ICON[k]}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          )}
        </div>
      </nav>
      <main className="@container isolate flex min-w-0 flex-1 flex-col gap-5 p-7 [&>*]:max-w-6xl">
        {state && <Scene state={state} left={collapsed ? '5rem' : '15rem'} />}
        {state && !connected && (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t.offline}</Alert.Title>
            </Alert.Content>
          </Alert>
        )}
        {!state ? <Spinner /> : page === 'card' ? <CardPage
            state={state}
            accepted={accepted}
            onAccept={(v) => {
              setAccepted(v);
              if (!v) setStep(0);
            }}
            step={step}
            onStep={setStep}
          /> : page === 'backup' ? (
          <BackupPage
            state={state}
            accepted={accepted}
            onTerms={() => {
              setStep(0);
              setPage('card');
            }}
          />
        ) : (
          <SettingsPage updates={state.updates} />
        )}
      </main>
    </div>
  );
}
