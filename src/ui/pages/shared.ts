// Helpers the pages share.
import type { Disk } from '../../core/targets.ts';
import { ApiError } from '../api.ts';
import { notify } from '../notify.ts';
import { usePrefs } from '../prefsContext.ts';

const gb = (n: number, locale: string) => `${(n / 1e9).toLocaleString(locale, { maximumFractionDigits: 1 })} GB`;
export const diskName = (d: Disk, locale: string) => `${d.model} (${gb(d.size, locale)}${d.letters.length ? `, ${d.letters.join(' ')}` : ''})`;

// Runs a request; a failure is shown as a notice.
export function useCall() {
  const { t } = usePrefs();
  return (p: Promise<unknown>) => void p.catch((e: unknown) => notify(t.errors[e instanceof ApiError ? e.code : 'failed'], true));
}
