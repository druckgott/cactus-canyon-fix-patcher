// What server and page share.
import type { Disk, DiskErrorCode, FramBackup, FramErrorCode, PatchErrorCode, Phase, TargetId } from '../core/targets.ts';

export const TOKEN_HEADER = 'x-ccfp-token';
export const TOKEN_HASH = 'token';
export const PREFS_META = 'ccfp-prefs';

export type Theme = 'system' | 'light' | 'dark';
export interface PrefsView {
  lang?: string;
  theme?: Theme;
  sidebarCollapsed?: boolean;
  updateCheck?: boolean; // FR-20: look for a new version at start; on unless turned off
}

export type ErrorCode = PatchErrorCode | DiskErrorCode | FramErrorCode | 'noResult' | 'noDisk' | 'invalidRequest' | 'busy' | 'noInput' | 'licensesMissing' | 'appUpdateFailed' | 'failed';
export interface ErrorView {
  code: ErrorCode;
  detail?: string;
}

export interface JobView {
  kind: 'check' | 'make' | 'sd' | 'backup';
  phase: Phase;
  done: number;
  total: number;
  target?: TargetId;
}

export interface InputView {
  path: string;
  zip?: boolean;
  ok?: boolean; // checked: the official 1.1.7 image
  sha1?: string; // as computed
  error?: ErrorView;
  folder?: string; // suggested place of the new file: next to the input
}

export interface ResultView {
  target: TargetId;
  path: string;
  sha1: string;
}

export interface WrittenView {
  target: TargetId;
  model: string;
  sha1: string;
  ejected: boolean;
}

export interface AppUpdateView {
  version: string;
  url: string;
  installable: boolean;
  percent?: number;
  restarting?: boolean;
}

export interface StateView {
  input?: InputView;
  job?: JobView;
  result?: ResultView;
  error?: ErrorView; // of the last card that failed
  disks?: Disk[]; // removable disks found at the last search
  written?: WrittenView; // SD card written and read back
  sdError?: ErrorView;
  backupDisks?: Disk[]; // SD cards found for the settings backup (FR-18)
  backupCard?: string; // model of the card just made into a backup card
  fram?: FramBackup; // the last copy taken in
  backupError?: ErrorView;
  sd: boolean; // this system can write SD cards
  dialogs: boolean; // the desktop app opens the system's file dialogs
  updates: boolean; // the installed app can look for new versions
  appUpdate?: AppUpdateView;
}

export interface LicensesView {
  text: string;
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// The page starts with the stored choices; the key never goes into the page.
export const withPrefs = (html: string, prefs: PrefsView) => html.replace('</head>', `<meta name="${PREFS_META}" content="${attr(JSON.stringify(prefs))}" />\n</head>`);
