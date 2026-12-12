import { createThemeStore } from '@study/theme';
import { assert, test } from 'vite-plus/test';

import { applyThemeToDocument, observeSystemAppearance } from './theme-document';

test('DOM adapter removes stale variables when themes change and cleans up', () => {
  const element = document.documentElement;
  const store = createThemeStore({
    theme: { light: { background: 'red', foreground: 'white' }, dark: { background: 'black' } },
    appearance: 'light'
  });
  const cleanup = applyThemeToDocument(store, document);

  assert.strictEqual(element.style.getPropertyValue('--foreground'), 'white');
  store.setAppearance('dark');
  assert.strictEqual(element.style.getPropertyValue('--foreground'), '');
  assert.strictEqual(element.style.getPropertyValue('--background'), 'black');
  assert.strictEqual(element.style.colorScheme, 'dark');
  assert.ok(element.classList.contains('dark'));
  cleanup();
  store.setAppearance('light');
  assert.strictEqual(element.style.getPropertyValue('--background'), '');
});

test('system appearance observer updates store and removes listener', () => {
  let listener: ((event: { matches: boolean }) => void) | undefined;
  const media = {
    matches: true,
    addEventListener(_type: string, fn: typeof listener) {
      listener = fn;
    },
    removeEventListener(_type: string, fn: typeof listener) {
      if (listener === fn) listener = undefined;
    }
  };
  const store = createThemeStore();
  const cleanup = observeSystemAppearance(store, media as unknown as MediaQueryList);

  assert.strictEqual(store.getSnapshot().appearance, 'dark');
  listener?.({ matches: false });
  assert.strictEqual(store.getSnapshot().appearance, 'light');
  cleanup();
  assert.strictEqual(listener, undefined);
});

test('document adapter removes a color when its override becomes undefined', () => {
  const element = document.documentElement;
  const store = createThemeStore({ theme: { colors: { background: 'red' } } });
  const cleanup = applyThemeToDocument(store, document);

  store.setTheme({ colors: { background: undefined } });
  assert.strictEqual(element.style.getPropertyValue('--background'), '');
  cleanup();
});

test('document adapter restores existing inline declarations and priorities', () => {
  const element = document.documentElement;

  element.style.setProperty('--background', 'blue', 'important');
  element.style.setProperty('color-scheme', 'light dark', 'important');
  element.classList.add('dark');
  const store = createThemeStore({
    appearance: 'light',
    theme: { colors: { background: 'red' } }
  });
  const cleanup = applyThemeToDocument(store, document);

  assert.strictEqual(element.style.getPropertyValue('--background'), 'red');
  cleanup();
  assert.strictEqual(element.style.getPropertyValue('--background'), 'blue');
  assert.strictEqual(element.style.getPropertyPriority('--background'), 'important');
  assert.strictEqual(element.style.getPropertyValue('color-scheme'), 'light dark');
  assert.strictEqual(element.style.getPropertyPriority('color-scheme'), 'important');
  assert.ok(element.classList.contains('dark'));
  element.style.removeProperty('--background');
  element.style.removeProperty('color-scheme');
  element.classList.remove('dark');
});
