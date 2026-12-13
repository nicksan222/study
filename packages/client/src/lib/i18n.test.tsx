import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';

import { test } from '#client/test/scenarios.tsx';

import {
  deviceLocaleHint,
  LanguageProvider,
  startingLocale,
  useI18n,
  useLanguage
} from './i18n.tsx';

function Copy({ name }: { name: string }) {
  const { t, number, locale } = useI18n();

  return (
    <span data-testid={name}>
      {locale}:{t('Home')}:{number(1234)}
    </span>
  );
}

test.describe('desktop language provider', () => {
  test('switches independently and preserves the server locale', ({ expect }) => {
    const view = (locale: 'english' | 'italian') => (
      <>
        <LanguageProvider locale={locale}>
          <Copy name="first" />
        </LanguageProvider>
        <LanguageProvider locale="english">
          <Copy name="second" />
        </LanguageProvider>
      </>
    );
    const rendered = render(view('english'));

    expect(screen.getByTestId('first').textContent).toBe('english:Overview:1,234');
    rendered.rerender(view('italian'));
    expect(screen.getByTestId('first').textContent).toBe(
      `italian:Panoramica:${new Intl.NumberFormat('it-IT').format(1234)}`
    );
    expect(screen.getByTestId('second').textContent).toBe('english:Overview:1,234');
    rendered.rerender(view('english'));
    expect(screen.getByTestId('first').textContent).toBe('english:Overview:1,234');
    cleanup();
  });

  test('starts in the language last saved here, else a supported browser language, else English', ({
    expect
  }) => {
    expect(startingLocale(remembered('italian'), ['en-US'])).toBe('italian');
    expect(startingLocale(remembered('english'), ['it-IT'])).toBe('english');
    expect(startingLocale(remembered('klingon'), ['de-DE', 'it-CH', 'en'])).toBe('italian');
    expect(startingLocale(remembered(), ['IT'])).toBe('italian');
    expect(startingLocale(remembered(), ['en-GB', 'it'])).toBe('english');
    expect(startingLocale(remembered(), ['de-DE', 'fr'])).toBe('english');
    expect(startingLocale(undefined, [])).toBe('english');
  });

  test('remembers the saved language, not the starting guess', ({ expect }) => {
    const hint = remembered();

    const view = (locale?: 'english' | 'italian') => (
      <LanguageProvider locale="italian" hint={hint}>
        <Saved locale={locale} />
      </LanguageProvider>
    );
    const rendered = render(view());

    expect(hint.getItem('study.locale')).toBeNull();
    rendered.rerender(view('english'));
    expect(screen.getByTestId('saved').textContent).toBe('english:Overview:1,234');
    expect(hint.getItem('study.locale')).toBe('english');
    rendered.rerender(view('italian'));
    expect(hint.getItem('study.locale')).toBe('italian');
    cleanup();
  });

  test('falls back to the browser language when this device cannot read its storage', ({
    expect
  }) => {
    const denied = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };

    expect(deviceLocaleHint(denied)).toBeUndefined();
    expect(startingLocale(deviceLocaleHint(denied), ['it-IT'])).toBe('italian');
    expect(
      startingLocale(
        deviceLocaleHint(() => ({ ...remembered('english'), getItem: denied })),
        ['it-IT']
      )
    ).toBe('italian');
    expect(
      startingLocale(
        deviceLocaleHint(() => remembered('italian')),
        ['en']
      )
    ).toBe('italian');
  });

  test('keeps the saved language when this device cannot store it', ({ expect }) => {
    const full = deviceLocaleHint(() => ({
      ...remembered(),
      setItem: () => {
        throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      }
    }));

    render(
      <LanguageProvider locale="english" hint={full}>
        <Saved locale="italian" />
      </LanguageProvider>
    );
    expect(screen.getByTestId('saved').textContent).toBe(
      `italian:Panoramica:${new Intl.NumberFormat('it-IT').format(1234)}`
    );
    expect(full?.getItem('study.locale')).toBeNull();
    cleanup();
  });

  test('defaults to English outside a provider', ({ expect }) => {
    render(<Copy name="default" />);
    expect(screen.getByTestId('default').textContent).toBe('english:Overview:1,234');
    cleanup();
  });
});

/** Applies the language the database returns, as the app does once its settings arrive. */
function Saved({ locale }: { locale?: 'english' | 'italian' }) {
  const { setLocale } = useLanguage();

  React.useEffect(() => {
    if (locale) setLocale(locale);
  }, [locale, setLocale]);

  return <Copy name="saved" />;
}

/** An in-memory stand-in for this device's storage. */
function remembered(locale?: string) {
  const values = new Map(locale ? [['study.locale', locale]] : []);

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value)
  };
}
