import { Card, ListBox, Select } from '@heroui/react';
import { usePrefs } from '../prefsContext.ts';
import { LANGUAGES, type Lang } from '../texts.ts';

// The language of the interface; settings, right before "About".
export function LanguageCard() {
  const { t, lang, setLang } = usePrefs();
  return (
    <Card>
      <Card.Header>
        <Card.Title>{t.languageTitle}</Card.Title>
        <Card.Description>{t.languageText}</Card.Description>
      </Card.Header>
      <Card.Footer>
        <Select variant="secondary" aria-label={t.languageTitle} className="w-80 max-w-full" selectedKey={lang} onSelectionChange={(k) => k !== null && setLang(String(k) as Lang)}>
          <Select.Trigger>
            <Select.Value />
            <Select.Indicator />
          </Select.Trigger>
          <Select.Popover>
            <ListBox>
              {LANGUAGES.map((l) => (
                <ListBox.Item key={l.id} id={l.id} textValue={l.name}>
                  {l.name}
                  <ListBox.ItemIndicator />
                </ListBox.Item>
              ))}
            </ListBox>
          </Select.Popover>
        </Select>
      </Card.Footer>
    </Card>
  );
}
