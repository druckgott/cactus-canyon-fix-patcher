import { Alert, Button, Input, Spinner } from '@heroui/react';
import { useState } from 'react';
import type { StateView } from '../../server/api.ts';
import { post } from '../api.ts';
import { usePrefs } from '../prefsContext.ts';
import { Problem } from './CardPage.tsx';
import { diskName, useCall } from './shared.ts';

// FR-18: backup card, the steps on the machine, keeping fram_copy.bin. Writing waits for the terms (FR-23).
export function BackupPage({ state, accepted, onTerms }: { state: StateView; accepted: boolean; onTerms: () => void }) {
  const { t } = usePrefs();
  const b = t.backup;
  const call = useCall();
  const [pick, setPick] = useState<number>();
  const [sure, setSure] = useState(false);
  const [typed, setTyped] = useState('');
  const { backupDisks: disks, backupCard, fram, backupError, job } = state;
  const chosen = disks?.find((d) => d.number === pick && !d.readOnly);

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="western m-0 text-3xl">{b.title}</h1>
        <p className="m-0 mt-1 text-muted">{b.intro}</p>
      </div>
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{b.untested}</Alert.Description>
        </Alert.Content>
      </Alert>
      {!accepted && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm text-muted">{b.locked}</span>
          <Button variant="primary" onPress={onTerms}>
            {b.toTerms}
          </Button>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-semibold">{b.cardTitle}</h2>
        <p className="m-0 text-sm text-muted">{b.cardText}</p>
        {!state.sd ? (
          <p className="m-0 text-sm text-muted">{t.sd.unsupported}</p>
        ) : (
          <>
            <div>
              <Button
                variant={disks?.length ? 'outline' : 'primary'}
                isDisabled={!accepted || !!job}
                onPress={() => {
                  setSure(false);
                  call(post('/api/backup-disks'));
                }}
              >
                {disks ? t.sd.again : t.sd.search}
              </Button>
            </div>
            {disks?.length === 0 && <p className="m-0 text-sm text-muted">{t.sd.none}</p>}
            {!!disks?.length && (
              <div role="radiogroup" aria-label={b.cardTitle} className="flex flex-col gap-1.5">
                {disks.map((d) => (
                  <label key={d.number} className={`flex items-center gap-2.5 text-sm ${d.readOnly ? 'text-muted' : ''}`}>
                    <input
                      type="radio"
                      name="backup-disk"
                      disabled={d.readOnly || !!job}
                      checked={pick === d.number}
                      onChange={() => {
                        setPick(d.number);
                        setSure(false);
                      }}
                    />
                    {diskName(d, t.locale)}
                    {d.readOnly && ` · ${t.sd.readOnly}`}
                  </label>
                ))}
              </div>
            )}
            {chosen && accepted && !backupCard && (
              <div className="gate flex flex-col gap-3 px-4 py-3">
                <label className="flex items-start gap-2.5 text-sm font-semibold">
                  <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 size-4 flex-none accent-[var(--danger)]" />
                  {b.confirm(diskName(chosen, t.locale))}
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="danger" isDisabled={!sure || !!job} onPress={() => call(post('/api/backup-card', { disk: chosen.number }))}>
                    {b.make}
                  </Button>
                  <span className="text-xs text-muted">{b.admin}</span>
                </div>
              </div>
            )}
            {job?.kind === 'backup' && (
              <p className="m-0 flex items-center gap-2 text-sm" aria-live="polite">
                <Spinner size="sm" /> {b.working}
              </p>
            )}
            {backupCard && (
              <Alert status="success">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Description>{b.made(backupCard)}</Alert.Description>
                </Alert.Content>
              </Alert>
            )}
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-semibold">{b.machineTitle}</h2>
        <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-sm">
          {b.machine.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>
              <b>{b.nuke}</b>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-xl font-semibold">{b.keepTitle}</h2>
        <p className="m-0 text-sm text-muted">{b.keepText}</p>
        {state.dialogs ? (
          <div>
            <Button variant={fram ? 'outline' : 'primary'} isDisabled={!accepted || !!job} onPress={() => call(post('/api/pick-fram', { title: b.choose.replace(' …', '') }))}>
              {b.choose}
            </Button>
          </div>
        ) : (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim()) call(post('/api/fram', { path: typed.trim() }));
            }}
          >
            <Input aria-label={b.path} placeholder={b.path} value={typed} onChange={(e) => setTyped(e.target.value)} className="min-w-80 flex-1 font-mono text-sm" />
            <Button type="submit" variant={fram ? 'outline' : 'primary'} isDisabled={!accepted || !!job || !typed.trim()}>
              {b.take}
            </Button>
          </form>
        )}
        {fram && (
          <Alert status={fram.settingsOk ? 'success' : 'warning'}>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{b.kept}</Alert.Title>
              <Alert.Description>
                {fram.settingsOk ? b.settingsOk : b.settingsBad}
                <span className="mt-1 block text-xs">
                  {b.where}: <code className="break-all">{fram.path}</code>
                  <br />
                  SHA1 <code className="break-all">{fram.sha1}</code>
                </span>
              </Alert.Description>
            </Alert.Content>
          </Alert>
        )}
      </section>
      {backupError && <Problem e={backupError} />}
    </div>
  );
}
