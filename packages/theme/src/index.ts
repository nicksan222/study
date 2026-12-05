import { color as parseColor } from '@csstools/css-color-parser';
import { parseComponentValue } from '@csstools/css-parser-algorithms';
import { tokenize } from '@csstools/css-tokenizer';
import { StudyError, themeFileSchema as themeFileShape } from '@study/contracts';
import type { ThemeColorKey, ThemeFailure } from '@study/contracts';
import type { z } from 'zod';

function isCssColor(color: string | undefined): boolean {
  const node = color !== undefined && parseComponentValue(tokenize({ css: color }));

  return Boolean(node && parseColor(node));
}

/** Theme file whose colors are each one context-free CSS color, so a value cannot inject other declarations. */
export const themeFileSchema = themeFileShape
  .strict()
  .refine((file) =>
    [file.colors, file.light, file.dark].every((colors) =>
      Object.values(colors ?? {}).every(isCssColor)
    )
  );

/** Portable, versioned theme file. Omitted roles use the application palette. */
export type ThemeFile = z.infer<typeof themeFileSchema>;

export type ThemeColors = NonNullable<ThemeFile['colors']>;

export type ResolvedAppearance = 'light' | 'dark';

export type Appearance = ResolvedAppearance | 'system';

export type ThemeDefinition = Pick<ThemeFile, 'colors' | 'light' | 'dark'>;

export interface ThemeSnapshot {
  readonly appearance: ResolvedAppearance;
  readonly colors: ThemeColors;
}

export function resolveTheme(
  theme: ThemeDefinition,
  appearance: Appearance,
  systemAppearance: ResolvedAppearance = 'light'
): ThemeSnapshot {
  const resolved = appearance === 'system' ? systemAppearance : appearance;

  return Object.freeze({
    appearance: resolved,
    colors: Object.freeze({ ...definedColors(theme.colors), ...definedColors(theme[resolved]) })
  });
}

export interface ThemeStore {
  getSnapshot(): ThemeSnapshot;
  subscribe(listener: () => void): () => void;
  setTheme(theme: ThemeDefinition): void;
  setAppearance(appearance: Appearance): void;
  setSystemAppearance(appearance: ResolvedAppearance): void;
}

export function createThemeStore(
  options: {
    theme?: ThemeDefinition;
    appearance?: Appearance;
    systemAppearance?: ResolvedAppearance;
  } = {}
): ThemeStore {
  let theme = copyTheme(options.theme ?? {});
  let appearance = options.appearance ?? 'system';
  let systemAppearance = options.systemAppearance ?? 'light';
  let snapshot = resolveTheme(theme, appearance, systemAppearance);
  const listeners = new Set<() => void>();

  function update() {
    const next = resolveTheme(theme, appearance, systemAppearance);
    const keys = Object.keys(next.colors) as ThemeColorKey[];

    if (
      snapshot.appearance === next.appearance &&
      keys.length === Object.keys(snapshot.colors).length &&
      keys.every((key) => snapshot.colors[key] === next.colors[key])
    )
      return;

    snapshot = next;

    for (const listener of Array.from(listeners)) listener();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    setTheme(value) {
      theme = copyTheme(value);
      update();
    },
    setAppearance(value) {
      appearance = value;
      update();
    },
    setSystemAppearance(value) {
      systemAppearance = value;
      update();
    }
  };
}

function definedColors(colors: ThemeColors = {}): ThemeColors {
  return Object.fromEntries(Object.entries(colors).filter(([, value]) => value !== undefined));
}

function copyTheme(theme: ThemeDefinition): ThemeDefinition {
  return { colors: { ...theme.colors }, light: { ...theme.light }, dark: { ...theme.dark } };
}

export function parseTheme(json: string): ThemeFile {
  try {
    if (json.length > 65536) throw new RangeError('Theme file is too large');

    return themeFileSchema.parse(
      JSON.parse(json, (key: string, value: unknown) => {
        if (key === '__proto__') throw new TypeError('Theme file contains a prototype key');

        return value;
      })
    );
  } catch (cause) {
    throw new StudyError('invalid_input', 'Invalid theme file', {
      cause,
      reason: 'themes.invalid_file' satisfies ThemeFailure['reason']
    });
  }
}

export function serializeTheme(theme: ThemeFile): string {
  const { version, id, name, colors, light, dark } = theme;

  return JSON.stringify(
    parseTheme(JSON.stringify({ version, id, name, colors, light, dark })),
    null,
    2
  );
}

export const defaultThemeId = 't3-code';

export function renderThemeCss(theme: ThemeFile): string {
  const block = (selector: string, values: ThemeColors) =>
    `${selector} {\n${Object.entries(values)
      .map(([key, value]) => `  --${key}: ${value};`)
      .join('\n')}\n}`;

  return `/* Generated from the T3 Code database theme. */\n${block(':root', resolveTheme(theme, 'light').colors)}\n\n${block(':root.dark', resolveTheme(theme, 'dark').colors)}\n`;
}
