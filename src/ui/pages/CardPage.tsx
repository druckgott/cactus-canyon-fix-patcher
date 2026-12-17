import { Alert, Button, Input, ToggleButton, ToggleButtonGroup, Tooltip } from '@heroui/react';
import { useState } from 'react';
import type { ErrorView, JobView, StateView } from '../../server/api.ts';
import { CARDS, changedBytes, TARGET_IDS, type Change, type TargetId } from '../../core/targets.ts';
import { post } from '../api.ts';
import { usePrefs } from '../prefsContext.ts';
import { diskName, useCall } from './shared.ts';

const LOOK: Record<TargetId, { cls: string; icon: string; code: string }> = {
  fx1: { cls: 't-fx1', icon: '✦', code: 'K.1' },
  original: { cls: 't-orig', icon: '↺', code: 'K.2' },
  rescue: { cls: 't-rescue', icon: '✚', code: 'K.3' },
  'fx1-rescue': { cls: 't-combo', icon: '✦', code: 'K.4' },
};
const FIX_LOOK = { B1: ['t-fx1', '☆'], K1: ['t-orig', '⚿'], R1: ['t-rescue', '⛏'], T6: ['t-combo', '★'], FX1: ['t-mark', 'i'] } as const;
const hex = (n: number) => `0x${n.toString(16).toUpperCase()}`;
const short = (h: string) => (h.length > 16 ? `${h.slice(0, 16)}…` : h);
const ascii = (h: string) => (/^(?:2[0-9a-f]|[3-6][0-9a-f]|7[0-9a-e])+$/.test(h) && h.length > 2 ? ` (“${(h.match(/../g) ?? []).map((b) => String.fromCharCode(parseInt(b, 16))).join('')}”)` : '');

// One topic per step: terms, download, card, save, SD card, install. "Next" opens the following step once the
// current one is done; progress shows on the step that runs it.
export function CardPage({
  state,
  accepted,
  onAccept,
  step,
  onStep,
}: {
  state: StateView;
  accepted: boolean;
  onAccept: (v: boolean) => void;
  step: number;
  onStep: (n: number) => void;
}) {
  const { t } = usePrefs();
  const [target, setTarget] = useState<TargetId>('fx1');
  const [typed, setTyped] = useState('');
  const [folder, setFolder] = useState<string>();
  const [name, setName] = useState<string>();
  const { input, job, result, error } = state;
  const dir = folder ?? input?.folder ?? '';
  const file = name ?? CARDS.targets[target].file;
  const out = dir && file ? `${dir.replace(/[\\/]+$/, '')}${dir.includes('\\') ? '\\' : '/'}${file}` : '';
  const busy = !!job;

  // what each step needs before the next one; the step track uses the same
  const gates = [accepted, !!input?.ok, true, !!result, !!state.written || !state.sd, false];
  // FR-23: before agreeing, the explanations (card) and the install guide stay readable
  const canGo = (n: number) => !busy && (n === 2 || n === 5 || gates.slice(0, n).every(Boolean));
  const go = (n: number) => {
    onStep(n);
  };

  const call = useCall();
  const take = (path: string) => {
    setFolder(undefined);
    call(post('/api/input', { path }));
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    const path = f && window.ccfp?.pathOf(f);
    if (step === 1 && path) take(path);
  };
  const pickFolder = () =>
    call(
      post<{ path: string | null }>('/api/pick-folder', { title: t.desktop.folderTitle, start: dir }).then((r) => {
        if (r.path) setFolder(r.path);
      }),
    );

  const changes = CARDS.targets[target].changes;
  const hasFx1 = target === 'fx1' || target === 'fx1-rescue';
  const shownError = error;

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] !max-w-none flex-col gap-6 [&>*]:max-w-6xl" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <div>
        <h1 className="western m-0 text-3xl">{t.makeCard}</h1>
        <p className="m-0 mt-1 text-muted">{t.intro}</p>
      </div>

      <Steps current={step} done={(n) => n < step && gates[n]} canGo={canGo} onGo={go} />

      <h2 className="m-0 text-xl font-semibold">{step === 5 ? t.install.title : t.steps[step]}</h2>

      {step === 0 &&
        (accepted ? (
          <p className="m-0 text-sm text-success">
            {t.gate.accepted} ·{' '}
            <button type="button" className="underline" onClick={() => onAccept(false)}>
              {t.gate.readAgain}
            </button>
          </p>
        ) : (
          <Gate
            onAccept={() => {
              onAccept(true);
              go(1);
            }}
          />
        ))}

      {step === 1 && (
        <section className="flex flex-col gap-3">
          <p className="m-0 text-sm text-muted">{t.input.text}</p>
          <div className="flex flex-wrap items-center gap-3">
            {state.dialogs && (
              <Button variant={input?.ok ? 'outline' : 'primary'} isDisabled={busy} onPress={() => call(post('/api/pick-input', { title: t.desktop.openTitle }))}>
                {input?.ok ? t.input.other : t.input.choose}
              </Button>
            )}
            {window.ccfp && <span className="text-sm text-muted">{t.input.drop}</span>}
          </div>
          {!state.dialogs && (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed.trim()) take(typed.trim());
              }}
            >
              <Input aria-label={t.input.path} placeholder={t.input.path} value={typed} onChange={(e) => setTyped(e.target.value)} className="min-w-80 flex-1 font-mono text-sm" />
              <Button type="submit" variant={input?.ok ? 'outline' : 'primary'} isDisabled={busy || !typed.trim()}>
                {t.input.check}
              </Button>
            </form>
          )}
          {input && <code className="text-xs break-all text-muted">{input.path}</code>}
          {job?.kind === 'check' && (
            <>
              <Progress job={job} />
              <p className="m-0 text-sm text-muted">{t.input.reading}</p>
            </>
          )}
          {input?.ok && <p className="m-0 text-sm text-success">✓ {t.input.ok(!!input.zip)}</p>}
          {input?.ok && input.sha1 && <Sums expected={CARDS.sha1} actual={input.sha1} info={t.sums.input} />}
          {input?.error && <Problem e={input.error} />}
          {input?.error?.code === 'wrongImage' && input.error.detail && <Sums expected={CARDS.sha1} actual={input.error.detail} info={t.sums.input} />}
        </section>
      )}

      {step === 2 && (
        <section className="flex flex-col gap-4">
          <div role="radiogroup" aria-label={t.targetsTitle} className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-4">
            {TARGET_IDS.map((id) => {
              const tg = CARDS.targets[id];
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={target === id}
                  disabled={busy}
                  onClick={() => {
                    setTarget(id);
                    setName(undefined);
                  }}
                  className={`note ${LOOK[id].cls}`}
                >
                  <span className={`absolute top-1 left-2.5 font-mono text-[0.7rem] tracking-wider ${target === id ? 'text-[var(--select)]' : 'text-muted'}`}>{LOOK[id].code}</span>
                  {id === 'fx1' && <span className="stamp">{t.recommended}</span>}
                  <span className="western mt-1.5 mb-1 block text-lg text-[var(--t)]">
                    <span className="plaque">{LOOK[id].icon}</span>
                    {t.targets[id].name}
                  </span>
                  <span className="mb-2 block text-sm">{t.targets[id].text}</span>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-[0.7rem] font-semibold ${tg.tested ? 'bg-success/15 text-success' : 'bg-warning/25'}`}>{tg.tested ? t.tested : t.untested}</span>
                  <span className="mt-1 block font-mono text-[0.72rem] break-all text-muted">{tg.sha1}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-2">
            {hasFx1 && (
              <>
                <h3 className="m-0 text-base font-semibold">{t.fixesTitle}</h3>
                <p className="m-0 mb-1 text-sm text-muted">{t.fixesIntro}</p>
                {t.fixes.map((f, i) => (
                  <details key={f.id} className={`fix ${FIX_LOOK[f.id][0]}`} open={i === 0}>
                    <summary className="flex items-center px-3 py-2">
                      <span className="plaque" aria-hidden="true">
                        {FIX_LOOK[f.id][1]}
                      </span>
                      <b>{f.title}</b>
                      {f.topper && <span className="ml-2 rounded-full bg-surface-secondary px-2 text-[0.68rem] font-semibold text-muted">{t.topperOnly}</span>}
                    </summary>
                    <dl className="m-0 grid grid-cols-[10rem_1fr] gap-x-4 gap-y-1.5 px-4 pt-0.5 pb-3 pl-12 text-sm">
                      {f.rows.map(([k, v]) => (
                        <div key={k} className="contents">
                          <dt>{k}</dt>
                          <dd className="m-0">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                ))}
                <p className="m-0 mt-1 rounded-md bg-success/12 px-3 py-2 text-sm">
                  <b>{t.sameTitle}</b> {t.same}
                </p>
              </>
            )}
            {(target === 'rescue' || target === 'fx1-rescue') && <p className="m-0 rounded-md bg-surface-secondary px-3 py-2 text-sm">{t.rescueText}</p>}
            {changes.length === 0 ? <p className="m-0 text-sm text-muted">{t.noChanges}</p> : <Bytes changes={changes} />}
          </div>
        </section>
      )}

      {step === 3 && (
        <section className="flex flex-col gap-3">
          <p className="m-0 text-sm">
            <b>{t.targets[target].name}</b> · {t.targets[target].text}
          </p>
          <div className="grid grid-cols-[7rem_1fr] items-center gap-x-3 gap-y-2 text-sm">
            <span>{t.save.folder}</span>
            <div className="flex flex-wrap items-center gap-2">
              {state.dialogs ? (
                <code className="min-w-0 flex-1 break-all">{dir}</code>
              ) : (
                <Input aria-label={t.save.folder} value={dir} onChange={(e) => setFolder(e.target.value)} className="min-w-80 flex-1 font-mono text-sm" />
              )}
              {state.dialogs && (
                <Button variant="outline" isDisabled={busy} onPress={pickFolder}>
                  {t.save.choose}
                </Button>
              )}
            </div>
            <span>{t.save.name}</span>
            <Input aria-label={t.save.name} value={file} onChange={(e) => setName(e.target.value)} className="min-w-80 font-mono text-sm" />
          </div>
          <div>
            <Button variant={result ? 'outline' : 'primary'} isDisabled={busy || !out} onPress={() => call(post('/api/make', { target, output: out }))}>
              {t.save.make}
            </Button>
          </div>
          <p className="m-0 text-xs text-muted">{t.save.note}</p>
          {(job?.kind === 'make' || result) && (
            <ol className="m-0 flex list-none flex-col gap-1 p-0 text-sm">
              {t.save.steps.map((s, i) => {
                const now = job?.kind === 'make' ? ['write', 'verify'].indexOf(job.phase) : 2;
                return (
                  <li key={s} aria-current={i === now ? 'step' : undefined} className={i < now ? 'text-success' : i === now ? 'font-semibold' : 'text-muted'}>
                    {i < now ? '✓' : i === now ? '▸' : '·'} {i + 1}. {s}
                  </li>
                );
              })}
            </ol>
          )}
          {job?.kind === 'make' && <Progress job={job} />}
          {shownError && <Problem e={shownError} />}
          {result && (
            <Alert status="success">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{t.save.doneTitle}</Alert.Title>
                <Alert.Description>
                  {t.save.done(t.targets[result.target].name)}
                  <br />
                  <code className="text-xs break-all">{result.path}</code>
                  <Sums expected={CARDS.targets[result.target].sha1} actual={result.sha1} info={t.sums.card} />
                  {t.save.next}
                </Alert.Description>
              </Alert.Content>
            </Alert>
          )}
        </section>
      )}

      {step === 4 && <SdCard state={state} />}

      {step === 5 && (
        <section className="flex flex-col gap-4">
          <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-sm">
            {t.install.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <Machine />
          <p className="m-0 text-sm">{t.install.noS2}</p>
          <p className="m-0 text-sm text-muted">{t.install.way}</p>
        </section>
      )}

      {/* at the bottom like the action bar of a dialog: pushed down when the step is short, sticky when it is long */}
      <div className="page-bar sticky bottom-0 mt-auto flex items-center gap-3 bg-[var(--scene-ground)] py-3">
        {step > 0 && (
          <Button variant="outline" isDisabled={busy} onPress={() => go(step - 1)}>
            {t.back}
          </Button>
        )}
        {step < 5 && (accepted || step > 0) && (
          <Button className="ml-auto" variant={gates[step] ? 'primary' : 'outline'} isDisabled={!canGo(step + 1)} onPress={() => go(step + 1)}>
            {t.next}
          </Button>
        )}
      </div>
    </div>
  );
}

function Steps({ current, done: isDone, canGo, onGo }: { current: number; done: (n: number) => boolean; canGo: (n: number) => boolean; onGo: (n: number) => void }) {
  const { t } = usePrefs();
  return (
    <ol aria-label={t.stepsLabel} className="m-0 flex list-none flex-wrap items-center gap-1.5 p-0 text-sm">
      {t.steps.map((title, n) => {
        const done = isDone(n);
        return (
          <li key={title} aria-current={n === current ? 'step' : undefined} className={`step flex items-center ${done ? 'step-done' : n === current ? 'step-now font-semibold' : 'text-muted'}`}>
            <button type="button" disabled={n === current || !canGo(n)} onClick={() => onGo(n)} className="flex items-center gap-1.5 disabled:cursor-default">
              <span className="star">{done ? '✓' : n + 1}</span>
              {title}
              {done && <span className="sr-only"> ({t.stepDone})</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Progress({ job }: { job: JobView }) {
  const { t } = usePrefs();
  const part = job.total ? job.done / job.total : 0;
  return (
    <div className="bezel" aria-live="polite">
      <div className="screen amber">
        <div className="txt dots">
          {(job.kind === 'sd' ? t.sdPhase : t.phase)[job.phase]} {Math.floor(part * 100)}%
        </div>
        <div className="sub dots">{t.bytes(job.total)}</div>
        <div className="fuse">
          <i style={{ width: `${part * 100}%` }} />
        </div>
      </div>
    </div>
  );
}


function SdCard({ state }: { state: StateView }) {
  const { t } = usePrefs();
  const [pick, setPick] = useState<number>();
  const [sure, setSure] = useState(false);
  const { result, disks, job, written, sdError } = state;
  const chosen = disks?.find((d) => d.number === pick && !d.readOnly);
  const call = useCall();
  const shownError = sdError;

  return (
    <section className="flex flex-col gap-3">
      {!state.sd ? (
        <p className="m-0 text-sm text-muted">{t.sd.unsupported}</p>
      ) : !result ? (
        <p className="m-0 text-sm text-muted">{t.sd.first}</p>
      ) : (
        <>
          <p className="m-0 text-sm text-muted">{t.sd.text}</p>
          <div>
            <Button
              variant={disks?.length ? 'outline' : 'primary'}
              isDisabled={!!job}
              onPress={() => {
                setSure(false);
                call(post('/api/disks'));
              }}
            >
              {disks ? t.sd.again : t.sd.search}
            </Button>
          </div>
          {disks?.length === 0 && <p className="m-0 text-sm text-muted">{t.sd.none}</p>}
          {!!disks?.length && (
            <div role="radiogroup" aria-label={t.sd.title} className="flex flex-col gap-1.5">
              {disks.map((d) => (
                <label key={d.number} className={`flex items-center gap-2.5 text-sm ${d.readOnly ? 'text-muted' : ''}`}>
                  <input
                    type="radio"
                    name="disk"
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
          {chosen && (
            <div className="gate flex flex-col gap-3 px-4 py-3">
              <label className="flex items-start gap-2.5 text-sm font-semibold">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5 size-4 flex-none accent-[var(--danger)]" />
                {t.sd.confirm(diskName(chosen, t.locale))}
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="danger" isDisabled={!sure || !!job} onPress={() => {
                    setSure(false); // a second write needs a new tick
                    call(post('/api/write', { disk: chosen.number }));
                  }}>
                  {t.sd.write}
                </Button>
                <span className="text-xs text-muted">{t.sd.admin}</span>
              </div>
            </div>
          )}
        </>
      )}
      {job?.kind === 'sd' && <Progress job={job} />}
      {shownError && <Problem e={shownError} />}
      {written && (
        <Alert status="success">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t.sd.doneTitle}</Alert.Title>
            <Alert.Description>
              {t.sd.done(t.targets[written.target].name, written.model)}
              <br />
              <Sums expected={CARDS.targets[written.target].sha1} actual={written.sha1} info={t.sums.sd} />
              <b>{written.ejected ? t.sd.ejected : t.sd.warn}</b>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}
    </section>
  );
}

function Gate({ onAccept }: { onAccept: () => void }) {
  const { t } = usePrefs();
  const [ticked, setTicked] = useState(false);
  return (
    <section className="gate flex flex-col gap-3 px-5 py-4" aria-labelledby="gate-title">
      <h2 id="gate-title" className="m-0 text-base font-semibold text-danger">
        {t.gate.title}
      </h2>
      <div className="terms px-4 py-1 text-sm" tabIndex={0}>
        <h3 className="mt-3 mb-1 text-xs font-bold tracking-wider text-danger uppercase">{t.gate.riskTitle}</h3>
        <p className="m-0 mb-2">{t.gate.risk}</p>
        <h3 className="mt-3 mb-1 text-xs font-bold tracking-wider text-danger uppercase">{t.gate.legalTitle}</h3>
        <p className="m-0 mb-2">{t.gate.legal}</p>
      </div>
      <label className="flex items-start gap-2.5 text-sm font-semibold">
        <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 size-4 flex-none accent-[var(--danger)]" />
        {t.gate.agree}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="danger" isDisabled={!ticked} onPress={onAccept}>
          {t.gate.accept}
        </Button>
        <span className="text-xs text-muted">{t.gate.locked}</span>
      </div>
    </section>
  );
}

// Expected and computed SHA1 side by side, shown also when they match; how it is computed behind the info button.
function Sums({ expected, actual, info }: { expected: string; actual: string; info: string }) {
  const { t } = usePrefs();
  const same = expected === actual;
  return (
    <div className="my-1.5 flex flex-col gap-0.5 text-xs">
      <div className="flex items-center gap-2 font-semibold">
        <span className={same ? 'text-success' : 'text-danger'}>
          {same ? '✓' : '✗'} SHA1 {same ? t.sums.match : t.sums.differ}
        </span>
        <Tooltip delay={200}>
          <Button variant="ghost" size="sm" isIconOnly aria-label={t.sums.info} className="h-5 min-w-5">
            ⓘ
          </Button>
          <Tooltip.Content className="max-w-80 text-xs">{info}</Tooltip.Content>
        </Tooltip>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3">
        <span className="text-muted">{t.sums.expected}</span>
        <code className="break-all">{expected}</code>
        <span className="text-muted">{t.sums.actual}</span>
        <code className={`break-all ${same ? '' : 'text-danger'}`}>{actual}</code>
      </div>
    </div>
  );
}

// a refused action (file exists, card gone ...) is shown briefly; errors of a running job stay on the page
export function Problem({ e }: { e: ErrorView }) {
  const { t } = usePrefs();
  return (
    <Alert status="danger">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t.errorTitle}</Alert.Title>
        <Alert.Description>
          {t.errors[e.code]}
          {e.detail && <code className="mt-1 block text-xs break-all opacity-75">{e.detail}</code>}
        </Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

function Bytes({ changes }: { changes: Change[] }) {
  const { t } = usePrefs();
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer font-semibold">{t.bytesTitle(changedBytes(changes))}</summary>
      <p className="my-2 text-muted">{t.bytesText}</p>
      <table className="w-full border-collapse overflow-hidden rounded-md border border-border bg-surface text-xs">
        <thead>
          <tr className="bg-surface-secondary text-left">
            {t.bytesHead.map((h) => (
              <th key={h} className="px-3 py-1.5">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => (
            <tr key={c.offset} className="border-t border-border">
              <td className="px-3 py-1.5 font-mono">{hex(c.offset)}</td>
              <td className="px-3 py-1.5 font-mono" title={c.old}>
                {short(c.old)}
                {ascii(c.old)}
              </td>
              <td className="px-3 py-1.5 font-mono" title={c.new}>
                {short(c.new)}
                {ascii(c.new)}
              </td>
              <td className="px-3 py-1.5">
                {t.byteNames[c.fix]}
                {c.old.length > 2 && ` · ${c.old.length / 2} B`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function Machine() {
  const { t } = usePrefs();
  const [tab, setTab] = useState(2);
  const s = t.machine[tab]!;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-base font-semibold">{t.machineTitle}</h2>
      <ToggleButtonGroup
        aria-label={t.machineTitle}
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={new Set([String(tab)])}
        onSelectionChange={(k) => setTab(Number([...k][0] ?? 2))}
      >
        {t.machineTabs.map((label, i) => (
          <ToggleButton key={i} id={String(i)} size="sm">
            {label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <div className="bezel">
        <div className="screen lcd text-lg">
          {s.lines.map((l) => (
            <div key={l} className={l.startsWith('INSTALL COMPLETED') ? 'text-[var(--lcd-green)]' : ''}>
              {l}
            </div>
          ))}
          {s.bar && <div className="bar" />}
        </div>
      </div>
      <p className="m-0 text-xs text-muted">
        {s.when} {t.machineNote}
      </p>
    </section>
  );
}
