import { Button, Card, Modal, Switch } from '@heroui/react';
import { useEffect, useState } from 'react';
import type { LicensesView } from '../../server/api.ts';
import { get } from '../api.ts';
import { initialPrefs, savePrefs } from '../appearance.ts';
import { usePrefs } from '../prefsContext.ts';
import { LanguageCard } from '../components/LanguageCard.tsx';
import { reflow } from '../licenseText.ts';

const REPO = 'https://github.com/druckgott/cactus-canyon-fix-patcher';
const KOFI = 'https://ko-fi.com/druckgott';
const link = 'text-sm font-medium text-accent underline-offset-2 hover:underline';

export function SettingsPage({ updates }: { updates: boolean }) {
  const { t } = usePrefs();
  const [licenses, setLicenses] = useState(false);
  const [updateCheck, setUpdateCheck] = useState(initialPrefs.updateCheck !== false);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="western m-0 text-3xl">{t.settings}</h1>
      {updates && (
        <Card>
          <Card.Header>
            <Card.Title>{t.updateTitle}</Card.Title>
            <Card.Description>{t.updateText}</Card.Description>
          </Card.Header>
          <Card.Footer>
            <Switch
              isSelected={updateCheck}
              onChange={(v) => {
                setUpdateCheck(v);
                initialPrefs.updateCheck = v;
                savePrefs({ updateCheck: v });
              }}
            >
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                {t.updateLabel}
              </Switch.Content>
            </Switch>
          </Card.Footer>
        </Card>
      )}
      <LanguageCard />
      <Card>
        <Card.Header>
          <Card.Title>{t.aboutTitle}</Card.Title>
          <Card.Description>
            Cactus Canyon Fix Patcher · {t.version(__APP_VERSION__)}
            <br />
            {t.license}
          </Card.Description>
        </Card.Header>
        <Card.Footer className="flex flex-wrap items-center gap-4">
          <Button variant="outline" onPress={() => setLicenses(true)}>
            {t.showLicenses}
          </Button>
          <a className={link} href={REPO} target="_blank" rel="noreferrer">
            {t.sourceCode}
          </a>
          <a className={link} href={KOFI} target="_blank" rel="noreferrer">
            {t.kofi}
          </a>
        </Card.Footer>
      </Card>
      {licenses && <Licenses onClose={() => setLicenses(false)} />}
    </div>
  );
}

function Licenses({ onClose }: { onClose: () => void }) {
  const { t } = usePrefs();
  const [text, setText] = useState<string>();
  useEffect(() => {
    get<LicensesView>('/api/licenses').then(
      (v) => setText(reflow(v.text)),
      () => setText(t.errors.licensesMissing),
    );
  }, [t]);
  return (
    <Modal.Backdrop isOpen onOpenChange={(o) => !o && onClose()}>
      <Modal.Container size="lg" scroll="inside">
        <Modal.Dialog>
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t.licensesTitle}</Modal.Heading>
          </Modal.Header>
          <Modal.Body>
            <pre className="m-0 text-xs whitespace-pre-wrap">{text ?? t.licensesLoading}</pre>
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
